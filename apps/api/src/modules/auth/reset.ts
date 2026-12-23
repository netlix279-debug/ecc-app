import type { Role } from '@ecc/shared';
import { audit } from '../../core/audit';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden } from '../../core/errors';
import { periksaPassword } from '../../core/validators';
import { hashPassword, newRefreshToken, sha256 } from '../../core/security';
import { ADMIN_MANAGEABLE } from '@ecc/shared';
import { getTarget, type Actor } from '../access/service';
import { clearReset } from './service';

/** Tautan dikirim manual oleh Admin/SA (belum ada penyedia email), jadi masa berlakunya lebih longgar daripada tautan otomatis. */
const LINK_TTL_HOURS = 24;
const PORTAL_ROLES: readonly Role[] = ['SA', 'Admin', 'Guru', 'Staff', 'Principal'];

/** Mencatat permintaan reset. Hasilnya sengaja tidak dikembalikan: pemanggil selalu memberi jawaban yang sama agar email terdaftar tidak bisa ditebak. */
export async function requestReset(db: Db, email: string, ip?: string) {
  await db.query(
    `INSERT INTO password_reset (user_id, requested_at)
     SELECT u.id, now() FROM users u
      WHERE lower(u.email) = lower($1) AND u.status = 'active' AND u.deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.code = ANY($2::text[]))
     ON CONFLICT (user_id) DO UPDATE SET requested_at = now()`,
    [email, PORTAL_ROLES],
  );
  await audit(db, { action: 'password_reset_request', entity: 'user', meta: { email }, ip });
}

export interface ResetRequest { id: string; name: string; email: string; roles: Role[]; requested_at: Date }

/** Permintaan yang boleh ditangani pelaku: SA semua, Admin hanya akun Guru, Staff, dan Siswa. */
export async function listResetRequests(db: Db, actor: Actor): Promise<ResetRequest[]> {
  const rows = await db.query<ResetRequest>(
    `SELECT u.id, u.name, u.email, p.requested_at, array_agg(r.code ORDER BY r.id)::text[] AS roles
       FROM password_reset p
       JOIN users u ON u.id = p.user_id AND u.status = 'active' AND u.deleted_at IS NULL
       JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
      WHERE p.requested_at IS NOT NULL
      GROUP BY u.id, p.requested_at ORDER BY p.requested_at`);
  return rows.filter((r) => manageable(actor, r.roles));
}

const manageable = (actor: Actor, roles: readonly Role[]) =>
  actor.roles.includes('SA') || (actor.roles.includes('Admin') && roles.every((r) => ADMIN_MANAGEABLE.includes(r)));

async function assertManageable(db: Db, actor: Actor, id: string) {
  const target = await getTarget(db, id);
  if (!manageable(actor, target.roles)) throw forbidden('Admin hanya dapat mengelola akun Guru, Staff, dan Siswa.');
  return target;
}

/** Membuat token sekali pakai. Tautan sebelumnya untuk akun yang sama langsung tidak berlaku. Hanya hash token yang disimpan. */
export async function createResetToken(db: Db, actor: Actor, id: string, ip?: string) {
  const target = await assertManageable(db, actor, id);
  if (target.status !== 'active') throw conflict('Akun nonaktif. Aktifkan dulu sebelum membuat tautan reset.');
  const token = newRefreshToken();
  const expiresAt = await db.transaction(async (tx) => {
    const [row] = await tx.query<{ expires_at: Date }>(
      `INSERT INTO password_reset (user_id, token_hash, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3::int))
       ON CONFLICT (user_id) DO UPDATE SET requested_at = NULL, token_hash = EXCLUDED.token_hash, expires_at = EXCLUDED.expires_at
       RETURNING expires_at`,
      [id, sha256(token), LINK_TTL_HOURS],
    );
    await audit(tx, { actorId: actor.userId, action: 'password_reset_link', entity: 'user', entityId: id, ip });
    return row!.expires_at;
  });
  return { token, expiresAt };
}

export async function dismissResetRequest(db: Db, actor: Actor, id: string, ip?: string) {
  await assertManageable(db, actor, id);
  await db.query('UPDATE password_reset SET requested_at = NULL WHERE user_id = $1', [id]);
  await audit(db, { actorId: actor.userId, action: 'password_reset_dismiss', entity: 'user', entityId: id, ip });
}

/** Memakai token: mengganti password dan mencabut semua sesi. `portal` = akun ini masuk lewat portal (bukan halaman siswa). */
export async function completeReset(db: Db, token: string, password: string, ip?: string): Promise<{ portal: boolean; email: string }> {
  return db.transaction(async (tx) => {
    const [row] = await tx.query<{ user_id: string; email: string; roles: Role[] }>(
      `SELECT p.user_id, u.email, ARRAY(SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id)::text[] AS roles
         FROM password_reset p JOIN users u ON u.id = p.user_id
        WHERE p.token_hash = $1 AND p.expires_at > now() AND u.status = 'active' AND u.deleted_at IS NULL
        FOR UPDATE OF p`,
      [sha256(token)],
    );
    if (!row) throw new AppError(400, 'RESET_INVALID', 'Tautan ini tidak berlaku, sudah dipakai, atau kedaluwarsa. Minta tautan baru.');
    periksaPassword(password, row.roles, 'password');
    await tx.query('UPDATE users SET password_hash = $2, ganti_password = false, updated_at = now() WHERE id = $1', [row.user_id, await hashPassword(password)]);
    await tx.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [row.user_id]);
    await clearReset(tx, row.user_id);
    await audit(tx, { actorId: row.user_id, action: 'password_reset', entity: 'user', entityId: row.user_id, ip });
    return { portal: row.roles.some((r) => PORTAL_ROLES.includes(r)), email: row.email };
  });
}
