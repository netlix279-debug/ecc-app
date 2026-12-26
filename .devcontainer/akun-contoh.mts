import { createPool, pgDb } from '../apps/api/src/core/db';
import { hashPassword, verifyPassword } from '../apps/api/src/core/security';

/** Akun contoh untuk peran yang tidak dibuat oleh seed-dummy. */
const AKUN = [
  ['Admin Contoh', 'admin@contoh.ecc.id', 'Admin'],
  ['Staff Contoh', 'staff@contoh.ecc.id', 'Staff'],
  ['Principal Contoh', 'principal@contoh.ecc.id', 'Principal'],
] as const;

/** Password contoh yang lama, terlalu pendek untuk aturan password portal sekarang. */
const PASSWORD_LAMA = 'Contoh#2026';

const pool = createPool(process.env.DATABASE_URL!);
const hash = await hashPassword(process.env.PREVIEW_PASSWORD!);
await pgDb(pool).transaction(async (tx) => {
  for (const [nama, email, role] of AKUN) {
    const [u] = await tx.query<{ id: string }>(
      `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id`, [nama, email, hash]);
    if (u) await tx.query('INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = $2', [u.id, role]);
  }
  // Codespace lama: akun yang masih memakai password contoh lama ikut pindah. Yang sudah diganti sendiri tidak disentuh.
  for (const { password_hash } of await tx.query<{ password_hash: string }>(`SELECT DISTINCT password_hash FROM users WHERE email LIKE '%@contoh.ecc.id' OR email LIKE '%@dummy.ecc.id'`))
    if (await verifyPassword(PASSWORD_LAMA, password_hash)) await tx.query('UPDATE users SET password_hash = $1 WHERE password_hash = $2', [hash, password_hash]);
});
await pool.end();
