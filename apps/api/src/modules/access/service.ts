import { canManageAccount, type Role } from '@ecc/shared';
import { audit } from '../../core/audit';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { likePattern, offsetOf, paged, type PageQuery } from '../../core/paging';
import { hashPassword } from '../../core/security';
import { periksaPassword } from '../../core/validators';
import { pastikanDataGuru } from '../approval/guru-account';
import { clearReset } from '../auth/service';

export interface Actor { userId: string; roles: Role[] }
export interface UserRow { id: string; name: string; email: string; status: string; roles: Role[]; program_ids: number[]; level_ids: string[]; last_login_at: Date | null; created_at: Date; siswa: boolean }
/** Program dan level yang dipegang koordinator. */
export interface Pegangan { program_ids?: number[]; level_ids?: string[] }

/** Dipakai untuk peran akun yang dituju dan peran yang akan diberikan, supaya Admin tidak bisa mengambil alih akun yang dikelola SA atau memberi perannya kepada siapa pun. */
export function assertManageable(actor: Actor, roles: readonly Role[]) {
  if (!canManageAccount(actor.roles, roles)) throw forbidden('Akun dan peran Super Admin, Principal, serta HR & Keuangan hanya bisa dikelola oleh SA.');
}

const USER_SELECT = `
  SELECT u.id, u.name, u.email, u.status, u.last_login_at, u.created_at,
         EXISTS (SELECT 1 FROM siswa s WHERE s.user_id = u.id) AS siswa,
         ARRAY(SELECT up.program_id::int FROM user_program up WHERE up.user_id = u.id ORDER BY 1) AS program_ids,
         ARRAY(SELECT ul.level_id::text FROM user_level ul WHERE ul.user_id = u.id ORDER BY 1) AS level_ids,
         COALESCE(array_agg(r.code ORDER BY r.id) FILTER (WHERE r.code IS NOT NULL), '{}')::text[] AS roles
    FROM users u
    LEFT JOIN user_roles ur ON ur.user_id = u.id
    LEFT JOIN roles r ON r.id = ur.role_id`;

export async function listUsers(db: Db, pq: PageQuery) {
  const args: unknown[] = pq.q ? [likePattern(pq.q)] : [];
  const w = `WHERE u.deleted_at IS NULL${pq.q ? ' AND (u.name ILIKE $1 OR u.email ILIKE $1)' : ''}`;
  const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM users u ${w}`, args);
  const rows = await db.query<UserRow>(`${USER_SELECT} ${w} GROUP BY u.id ORDER BY lower(u.name), u.email LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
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

export async function insertUser(db: Db, u: { name: string; email: string; password: string; roles: Role[]; status?: 'active' | 'pending'; /** password ditentukan orang lain, jadi wajib diganti saat pertama masuk */ gantiPassword?: boolean }): Promise<string> {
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

/** Koordinator wajib punya program atau level, supaya tidak masuk ke halaman kosong. Peran lain tidak menyimpannya. */
async function periksaPegangan(db: Db, roles: readonly Role[], p: Pegangan) {
  const program_ids = roles.includes('KoorProgram') ? [...new Set(p.program_ids ?? [])] : [];
  const level_ids = roles.includes('KoorLevel') ? [...new Set(p.level_ids ?? [])] : [];
  if (roles.includes('KoorProgram') && !program_ids.length) throw invalid('Pilih minimal satu program untuk Koordinator Program.', 'program_ids');
  if (roles.includes('KoorLevel') && !level_ids.length) throw invalid('Pilih minimal satu level untuk Koordinator Level.', 'level_ids');
  if ((await db.query('SELECT 1 FROM programs WHERE id = ANY($1::int[])', [program_ids])).length !== program_ids.length) throw invalid('Program tidak ditemukan.', 'program_ids');
  if ((await db.query('SELECT 1 FROM levels WHERE id = ANY($1::uuid[])', [level_ids])).length !== level_ids.length) throw invalid('Level tidak ditemukan.', 'level_ids');
  return { program_ids, level_ids };
}
async function simpanPegangan(tx: Db, id: string, p: Required<Pegangan>) {
  await tx.query('DELETE FROM user_program WHERE user_id = $1', [id]);
  await tx.query('DELETE FROM user_level WHERE user_id = $1', [id]);
  for (const x of p.program_ids) await tx.query('INSERT INTO user_program (user_id, program_id) VALUES ($1, $2)', [id, x]);
  for (const x of p.level_ids) await tx.query('INSERT INTO user_level (user_id, level_id) VALUES ($1, $2)', [id, x]);
}

export async function createUser(db: Db, actor: Actor, input: { name: string; email: string; password: string; roles: Role[] } & Pegangan, ip?: string) {
  assertManageable(actor, input.roles);
  if (input.roles.includes('Siswa') && input.roles.length > 1) throw invalid('Peran Siswa tidak bisa digabung dengan peran lain.', 'roles');
  periksaPassword(input.password, input.roles, 'password');
  const pegangan = await periksaPegangan(db, input.roles, input);
  return db.transaction(async (tx) => {
    const id = await insertUser(tx, { ...input, gantiPassword: true });
    await simpanPegangan(tx, id, pegangan);
    if (input.roles.includes('Guru')) await pastikanDataGuru(tx, id, actor.userId);
    await audit(tx, { actorId: actor.userId, action: 'user_create', entity: 'user', entityId: id, meta: { roles: input.roles, ...pegangan }, ip });
    return id;
  });
}

export async function updateUser(
  db: Db, actor: Actor, id: string,
  patch: { name?: string; status?: 'active' | 'inactive'; password?: string }, ip?: string,
) {
  const t = await getTarget(db, id);
  assertManageable(actor, t.roles);
  // akun 'pending' dibuat bersama master guru dan hanya aktif lewat persetujuan data gurunya
  if (patch.status && t.status === 'pending') throw conflict('Akun ini aktif otomatis setelah data gurunya disetujui.');
  if (patch.name && (await db.query('SELECT 1 FROM guru WHERE user_id = $1', [id])).length) throw conflict('Nama guru diubah lewat menu Guru, dan akunnya ikut berubah.', 'name');
  if (patch.status === 'active' && t.siswa) {
    const [s] = await db.query<{ status: string }>('SELECT status FROM siswa WHERE user_id = $1', [id]);
    if (s?.status === 'inactive') throw conflict('Data siswanya juga nonaktif. Aktifkan dari menu Siswa, dan akunnya ikut aktif.');
  }
  if (patch.status === 'inactive') {
    if (id === actor.userId) throw conflict('Tidak bisa menonaktifkan akun sendiri.');
    if (t.roles.includes('SA') && (await otherActiveSA(db, id)) === 0) throw conflict('Tidak bisa menonaktifkan SA aktif terakhir.');
  }
  if (patch.password) periksaPassword(patch.password, t.roles, 'password');
  const hash = patch.password ? await hashPassword(patch.password) : null;
  await db.transaction(async (tx) => {
    await tx.query(
      `UPDATE users SET name = COALESCE($2, name), status = COALESCE($3, status),
              password_hash = COALESCE($4, password_hash), ganti_password = CASE WHEN $4::text IS NULL THEN ganti_password ELSE $5::boolean END,
              slip_dibuka_at = CASE WHEN $4::text IS NOT NULL AND $5::boolean THEN NULL ELSE slip_dibuka_at END, updated_at = now() WHERE id = $1`,
      [id, patch.name?.trim() ?? null, patch.status ?? null, hash, id !== actor.userId],
    );
    if (patch.status === 'inactive' || hash) { await revokeSessions(tx, id); await clearReset(tx, id); }
    await audit(tx, { actorId: actor.userId, action: 'user_update', entity: 'user', entityId: id, meta: { fields: Object.keys(patch) }, ip });
  });
}

export async function setRoles(db: Db, actor: Actor, id: string, roles: Role[], pilihan: Pegangan, ip?: string) {
  const t = await getTarget(db, id);
  assertManageable(actor, [...t.roles, ...roles]);
  // Peran akun siswa tetap Siswa. Akun siswa yang terlanjur punya peran lain hanya bisa dikembalikan ke Siswa.
  if (t.siswa || t.roles.includes('Siswa')) {
    if (roles.length !== 1 || roles[0] !== 'Siswa') throw conflict('Peran akun siswa tidak bisa diubah. Buat akun baru bila orang ini juga bekerja sebagai staf atau guru.');
  } else if (roles.includes('Siswa')) throw conflict('Peran Siswa hanya untuk akun siswa, yang dibuat lewat pendaftaran.');
  if (t.roles.includes('SA') && !roles.includes('SA') && (await otherActiveSA(db, id)) === 0)
    throw conflict('Tidak bisa mencabut role SA dari SA aktif terakhir.');
  const pegangan = await periksaPegangan(db, roles, pilihan);
  await db.transaction(async (tx) => {
    await tx.query('DELETE FROM user_roles WHERE user_id = $1', [id]);
    await tx.query('INSERT INTO user_roles (user_id, role_id) SELECT $1::uuid, id FROM roles WHERE code = ANY($2::text[])', [id, roles]);
    await simpanPegangan(tx, id, pegangan);
    if (roles.includes('Guru')) await pastikanDataGuru(tx, id, actor.userId);
    await clearReset(tx, id); // tautan lama tidak boleh tetap berlaku bila akun naik menjadi Admin/SA
    await audit(tx, { actorId: actor.userId, action: 'user_roles_set', entity: 'user', entityId: id, meta: { from: t.roles, to: roles, ...pegangan }, ip });
  });
}

export async function deleteUser(db: Db, actor: Actor, id: string, ip?: string) {
  if (id === actor.userId) throw conflict('Tidak bisa menghapus akun sendiri.');
  const t = await getTarget(db, id);
  assertManageable(actor, t.roles);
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
