import { canManageAccount, type Role } from '@ecc/shared';
import type { Db } from '../../core/db';
import { conflict, forbidden } from '../../core/errors';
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

/** Email akun yang sudah aktif ikut master guru, jadi email barunya tidak boleh milik akun lain. */
export async function cekEmailAkun(db: Db, guruId: string, email: string) {
  const [g] = await db.query<{ user_id: string | null; email: string }>('SELECT user_id, email FROM guru WHERE id = $1', [guruId]);
  const other = g?.user_id && g.email.toLowerCase() !== email.toLowerCase() ? await findUser(db, email) : undefined;
  if (other && other.id !== g!.user_id) throw conflict(EMAIL_DIPAKAI, 'email');
}

/** Perubahan nama atau email guru yang disetujui berlaku juga di akunnya. Akun yang dikelola SA hanya ikut berubah bila SA yang menyetujui, dan akun Admin bila Admin atau SA. */
export async function syncGuruAccount(tx: Db, guruId: string, kolom: string[], penyetuju: readonly Role[]) {
  if (!kolom.includes('nama') && !kolom.includes('email')) return;
  const [g] = await tx.query<{ nama: string; email: string; user_id: string; roles: Role[]; email_beda: boolean }>(
    `SELECT g.nama, g.email, g.user_id, lower(g.email) <> lower(u.email) AS email_beda, ARRAY(SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id)::text[] AS roles
       FROM guru g JOIN users u ON u.id = g.user_id WHERE g.id = $1`, [guruId]);
  if (!g) return;
  if (!canManageAccount(['Admin'], g.roles) && !penyetuju.includes('SA')) throw forbidden('Akun guru ini juga dipakai sebagai SA, Principal, atau HR & Keuangan, jadi perubahan nama dan emailnya hanya bisa disetujui SA.');
  if (g.roles.includes('Admin') && !canManageAccount(penyetuju, g.roles)) throw forbidden('Akun guru ini juga dipakai sebagai Admin, jadi perubahan nama dan emailnya hanya bisa disetujui Admin atau SA.');
  await tx.query(`UPDATE users SET name = CASE WHEN $4 THEN $2 ELSE name END, email = CASE WHEN $5 THEN lower($3) ELSE email END, updated_at = now() WHERE id = $1`,
    [g.user_id, g.nama, g.email, kolom.includes('nama'), kolom.includes('email')]);
  if (kolom.includes('email') && g.email_beda) await clearReset(tx, g.user_id);
}

/** Akun yang diberi peran Guru lewat Akun pengguna langsung punya data guru, supaya bisa dipilih di jadwal. Program dan nomor HP dilengkapi di menu Guru. */
export async function pastikanDataGuru(tx: Db, userId: string, actorId: string) {
  if ((await tx.query('SELECT 1 FROM guru WHERE user_id = $1', [userId])).length) return;
  const [ada] = await tx.query<{ id: string; user_id: string | null; status: string }>('SELECT g.id, g.user_id, g.status FROM guru g JOIN users u ON lower(u.email) = lower(g.email) WHERE u.id = $1', [userId]);
  if (ada && (ada.user_id || ada.status !== 'approved')) throw conflict('Email ini sudah dipakai data guru yang belum aktif atau milik akun lain. Periksa dulu di menu Guru.', 'roles');
  if (ada) await tx.query('UPDATE guru SET user_id = $2 WHERE id = $1', [ada.id, userId]);
  else await tx.query(`INSERT INTO guru (nama, email, user_id, status, created_by) SELECT name, email, id, 'approved', $2 FROM users WHERE id = $1`, [userId, actorId]);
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
