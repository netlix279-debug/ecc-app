import type { Role } from '@ecc/shared';
import type { Db } from '../../core/db';
import { conflict } from '../../core/errors';
import { insertUser } from '../access/service';
import { clearReset } from '../auth/service';

const EMAIL_DIPAKAI = 'Email sudah dipakai akun lain. Gunakan email lain, atau minta Admin/SA menambahkan peran Guru pada akun itu di menu Akun pengguna.';

const findUser = async (db: Db, email: string) => (await db.query<{ id: string; roles: Role[] }>(
  `SELECT u.id, COALESCE((SELECT array_agg(r.code) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id), '{}')::text[] AS roles
     FROM users u WHERE lower(u.email) = lower($1) AND u.deleted_at IS NULL`, [email]))[0];

/**
 * Akun login dibuat bersama master guru, berstatus 'pending' (belum bisa masuk) sampai data gurunya disetujui.
 * Akun Guru yang sudah lebih dulu ada dengan email sama cukup dihubungkan; password dan statusnya tidak diubah.
 */
export async function attachGuruAccount(tx: Db, guruId: string, g: { nama: string; email: string; password: string }) {
  const existing = await findUser(tx, g.email);
  if (existing) {
    const [linked] = await tx.query('SELECT 1 FROM guru WHERE user_id = $1', [existing.id]);
    if (linked || !existing.roles.includes('Guru')) throw conflict(EMAIL_DIPAKAI, 'email');
  }
  const userId = existing?.id ?? (await insertUser(tx, { name: g.nama, email: g.email, password: g.password, roles: ['Guru'], status: 'pending', gantiPassword: true }));
  await tx.query('UPDATE guru SET user_id = $2 WHERE id = $1', [guruId, userId]);
}

/** Nama/email draft guru yang diperbaiki ikut ke akunnya selama akun itu belum aktif. */
export async function syncPendingGuruAccount(tx: Db, guruId: string) {
  const [g] = await tx.query<{ nama: string; email: string; user_id: string }>(
    `SELECT g.nama, g.email, g.user_id FROM guru g JOIN users u ON u.id = g.user_id WHERE g.id = $1 AND u.status = 'pending'`, [guruId]);
  if (!g) return;
  const other = await findUser(tx, g.email);
  if (other && other.id !== g.user_id) throw conflict(EMAIL_DIPAKAI, 'email');
  await tx.query('UPDATE users SET name = $2, email = lower($3), updated_at = now() WHERE id = $1', [g.user_id, g.nama, g.email]);
}

export async function activateGuruAccount(tx: Db, guruId: string) {
  await tx.query(`UPDATE users SET status = 'active', updated_at = now() WHERE status = 'pending' AND id = (SELECT user_id FROM guru WHERE id = $1)`, [guruId]);
}

/**
 * Status akun mengikuti status master guru, dan sesi berjalan dicabut saat dinonaktifkan.
 * Akun yang juga punya role lain (mis. Admin) tidak disentuh karena masih dipakai untuk tugas lain.
 */
export async function setGuruAccountActive(tx: Db, guruId: string, active: boolean) {
  const [u] = await tx.query<{ id: string }>(
    `UPDATE users SET status = $2, updated_at = now()
      WHERE id = (SELECT user_id FROM guru WHERE id = $1) AND status = $3 AND deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = users.id AND r.code <> 'Guru')
      RETURNING id`, [guruId, active ? 'active' : 'inactive', active ? 'inactive' : 'active']);
  if (!u || active) return;
  await tx.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [u.id]);
  await clearReset(tx, u.id);
}
