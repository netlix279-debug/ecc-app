import { canManageAccount, type Role } from '@ecc/shared';
import { audit } from '../../core/audit';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { likePattern, offsetOf, paged, type PageQuery } from '../../core/paging';
import { hashPassword } from '../../core/security';
import { periksaPassword } from '../../core/validators';
import { clearReset } from '../auth/service';

export interface Actor { userId: string; roles: Role[] }
export interface UserRow { id: string; name: string; email: string; status: string; roles: Role[]; last_login_at: Date | null; created_at: Date; siswa: boolean }

const isSA = (a: Actor) => a.roles.includes('SA');

const USER_SELECT = `
  SELECT u.id, u.name, u.email, u.status, u.last_login_at, u.created_at,
         EXISTS (SELECT 1 FROM siswa s WHERE s.user_id = u.id) AS siswa,
         COALESCE(array_agg(r.code ORDER BY r.id) FILTER (WHERE r.code IS NOT NULL), '{}')::text[] AS roles
    FROM users u
    LEFT JOIN user_roles ur ON ur.user_id = u.id
    LEFT JOIN roles r ON r.id = ur.role_id`;

export async function listUsers(db: Db, pq: PageQuery) {
  const args: unknown[] = pq.q ? [likePattern(pq.q)] : [];
  const w = `WHERE u.deleted_at IS NULL${pq.q ? ' AND (u.name ILIKE $1 OR u.email ILIKE $1)' : ''}`;
  const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM users u ${w}`, args);
  const rows = await db.query<UserRow>(`${USER_SELECT} ${w} GROUP BY u.id ORDER BY u.created_at, u.email LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
  return paged(rows, n!, pq);
}

export async function getTarget(db: Db, id: string): Promise<UserRow> {
  const [u] = await db.query<UserRow>(`${USER_SELECT} WHERE u.id = $1 AND u.deleted_at IS NULL GROUP BY u.id`, [id]);
  if (!u) throw new AppError(404, 'NOT_FOUND', 'User tidak ditemukan.');
  return u;
}

async function otherActiveSA(db: Db, excludeId: string): Promise<number> {
  const [row] = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM users u
       JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
      WHERE r.code = 'SA' AND u.status = 'active' AND u.deleted_at IS NULL AND u.id <> $1`,
    [excludeId],
  );
  return row!.n;
}

const revokeSessions = (db: Db, userId: string) =>
  db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);

export async function insertUser(db: Db, u: { name: string; email: string; password: string; roles: Role[]; status?: 'active' | 'pending'; gantiPassword?: boolean }): Promise<string> {
  const hash = await hashPassword(u.password);
  return db.transaction(async (tx) => {
    const [row] = await tx.query<{ id: string }>(
      'INSERT INTO users (name, email, password_hash, status, ganti_password) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [u.name.trim(), u.email.trim().toLowerCase(), hash, u.status ?? 'active', u.gantiPassword ?? false],
    );
    await tx.query('INSERT INTO user_roles (user_id, role_id) SELECT $1::uuid, id FROM roles WHERE code = ANY($2::text[])', [row!.id, u.roles]);
    return row!.id;
  });
}

export async function createUser(db: Db, actor: Actor, input: { name: string; email: string; password: string; roles: Role[] }, ip?: string) {
  if (!isSA(actor)) throw forbidden('Hanya SA yang dapat membuat akun.');
  if (input.roles.includes('Siswa') && input.roles.length > 1) throw invalid('Peran Siswa tidak bisa digabung dengan peran lain.', 'roles');
  periksaPassword(input.password, input.roles, 'password');
  const id = await insertUser(db, { ...input, gantiPassword: true });
  await audit(db, { actorId: actor.userId, action: 'user_create', entity: 'user', entityId: id, meta: { roles: input.roles }, ip });
  return id;
}

export async function updateUser(
  db: Db, actor: Actor, id: string,
  patch: { name?: string; status?: 'active' | 'inactive'; password?: string }, ip?: string,
) {
  const t = await getTarget(db, id);
  if (!isSA(actor)) {
    if (!canManageAccount(actor.roles, t.roles)) throw forbidden('Admin hanya dapat mengelola akun Guru, Staff, dan Siswa.');
    if (patch.name !== undefined) throw forbidden('Admin hanya dapat mengubah status dan password.');
  }
  // akun 'pending' dibuat bersama master guru dan hanya aktif lewat persetujuan data gurunya
  if (patch.status && t.status === 'pending') throw conflict('Akun ini aktif otomatis setelah data gurunya disetujui.');
  if (patch.status === 'inactive') {
    if (id === actor.userId) throw conflict('Tidak bisa menonaktifkan akun sendiri.');
    if (t.roles.includes('SA') && (await otherActiveSA(db, id)) === 0) throw conflict('Tidak bisa menonaktifkan SA aktif terakhir.');
  }
  if (patch.password) periksaPassword(patch.password, t.roles, 'password');
  const hash = patch.password ? await hashPassword(patch.password) : null;
  await db.transaction(async (tx) => {
    await tx.query(
      `UPDATE users SET name = COALESCE($2, name), status = COALESCE($3, status),
              password_hash = COALESCE($4, password_hash), ganti_password = CASE WHEN $4::text IS NULL THEN ganti_password ELSE $5::boolean END, updated_at = now() WHERE id = $1`,
      [id, patch.name?.trim() ?? null, patch.status ?? null, hash, id !== actor.userId],
    );
    if (patch.status === 'inactive' || hash) { await revokeSessions(tx, id); await clearReset(tx, id); }
    await audit(tx, { actorId: actor.userId, action: 'user_update', entity: 'user', entityId: id, meta: { fields: Object.keys(patch) }, ip });
  });
}

export async function setRoles(db: Db, actor: Actor, id: string, roles: Role[], ip?: string) {
  if (!isSA(actor)) throw forbidden('Hanya SA yang dapat mengubah role.');
  const t = await getTarget(db, id);
  // Peran akun siswa tetap Siswa. Akun siswa yang terlanjur punya peran lain hanya bisa dikembalikan ke Siswa.
  if (t.siswa || t.roles.includes('Siswa')) {
    if (roles.length !== 1 || roles[0] !== 'Siswa') throw conflict('Peran akun siswa tidak bisa diubah. Buat akun baru bila orang ini juga bekerja sebagai staf atau guru.');
  } else if (roles.includes('Siswa')) throw conflict('Peran Siswa hanya untuk akun siswa, yang dibuat lewat pendaftaran.');
  if (t.roles.includes('SA') && !roles.includes('SA') && (await otherActiveSA(db, id)) === 0)
    throw conflict('Tidak bisa mencabut role SA dari SA aktif terakhir.');
  await db.transaction(async (tx) => {
    await tx.query('DELETE FROM user_roles WHERE user_id = $1', [id]);
    await tx.query('INSERT INTO user_roles (user_id, role_id) SELECT $1::uuid, id FROM roles WHERE code = ANY($2::text[])', [id, roles]);
    await clearReset(tx, id); // tautan buatan Admin tidak boleh tetap berlaku bila akun naik menjadi Admin/SA
    await audit(tx, { actorId: actor.userId, action: 'user_roles_set', entity: 'user', entityId: id, meta: { from: t.roles, to: roles }, ip });
  });
}

export async function deleteUser(db: Db, actor: Actor, id: string, ip?: string) {
  if (!isSA(actor)) throw forbidden('Hanya SA yang dapat menghapus akun.');
  if (id === actor.userId) throw conflict('Tidak bisa menghapus akun sendiri.');
  const t = await getTarget(db, id);
  if (t.roles.includes('SA') && (await otherActiveSA(db, id)) === 0) throw conflict('Tidak bisa menghapus SA aktif terakhir.');
  await db.transaction(async (tx) => {
    await tx.query(`UPDATE users SET deleted_at = now(), status = 'inactive', updated_at = now() WHERE id = $1`, [id]);
    await tx.query('UPDATE guru SET user_id = NULL WHERE user_id = $1', [id]); // agar akun guru bisa dibuat lagi
    await revokeSessions(tx, id);
    await audit(tx, { actorId: actor.userId, action: 'user_delete', entity: 'user', entityId: id, ip });
  });
}

/** Membuat SA pertama bila belum ada SA sama sekali. Mengembalikan null jika sudah ada. */
export async function seedSuperAdmin(db: Db, email: string, password: string): Promise<string | null> {
  const [row] = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
      WHERE r.code = 'SA' AND u.deleted_at IS NULL`);
  if (row!.n > 0) return null;
  const id = await insertUser(db, { name: 'Super Admin', email, password, roles: ['SA'] });
  await audit(db, { action: 'seed_super_admin', entity: 'user', entityId: id });
  return id;
}
