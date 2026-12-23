import 'dotenv/config';
import { checkPassword, PASSWORD_MIN_PORTAL } from '@ecc/shared';
import { env } from '../config';
import { createPool, pgDb } from '../core/db';
import { hashPassword } from '../core/security';

/**
 * Mengganti password akun Super Admin yang sudah ada (hanya role SA).
 *   RESET_EMAIL='sa@domain.com' RESET_PASSWORD='PasswordBaruKuat' npm run db:reset-sa-password -w @ecc/api
 * Tanpa RESET_EMAIL/RESET_PASSWORD, skrip hanya menampilkan email akun SA yang ada.
 */
if (!env.DATABASE_URL) throw new Error('Isi DATABASE_URL');
const pool = createPool(env.DATABASE_URL);
const db = pgDb(pool);
const sas = await db.query<{ id: string; email: string; status: string }>(
  `SELECT u.id, u.email, u.status FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
    WHERE r.code = 'SA' AND u.deleted_at IS NULL ORDER BY u.created_at`);
const email = process.env.RESET_EMAIL?.trim();
const password = process.env.RESET_PASSWORD;
if (!email || !password) {
  console.log('Akun Super Admin yang ada:');
  for (const s of sas) console.log(`- ${s.email} (${s.status})`);
  console.log('Untuk reset, isi RESET_EMAIL dan RESET_PASSWORD (minimal 12 karakter).');
} else {
  const salah = checkPassword(password, PASSWORD_MIN_PORTAL);
  if (salah) throw new Error(`RESET_PASSWORD: ${salah}`);
  const t = sas.find((s) => s.email.toLowerCase() === email.toLowerCase());
  if (!t) throw new Error('Email itu bukan akun Super Admin. Jalankan tanpa RESET_EMAIL untuk melihat daftarnya.');
  await db.query(`UPDATE users SET password_hash = $2, ganti_password = false, status = 'active', updated_at = now() WHERE id = $1::uuid`, [t.id, await hashPassword(password)]);
  await db.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1::uuid AND revoked_at IS NULL`, [t.id]);
  await db.query(`INSERT INTO audit_logs (actor_id, action, entity, entity_id, meta) VALUES (NULL, 'sa_password_reset_cli', 'user', $1, '{}'::jsonb)`, [t.id]);
  console.log(`Password Super Admin diganti: ${t.email}`);
}
await pool.end();
