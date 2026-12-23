import { createPool, pgDb } from '../apps/api/src/core/db';
import { hashPassword } from '../apps/api/src/core/security';

/** Akun contoh untuk peran yang tidak dibuat oleh seed-dummy. */
const AKUN = [
  ['Admin Contoh', 'admin@contoh.ecc.id', 'Admin'],
  ['Staff Contoh', 'staff@contoh.ecc.id', 'Staff'],
  ['Principal Contoh', 'principal@contoh.ecc.id', 'Principal'],
] as const;

const pool = createPool(process.env.DATABASE_URL!);
const hash = await hashPassword(process.env.PREVIEW_PASSWORD!);
await pgDb(pool).transaction(async (tx) => {
  for (const [nama, email, role] of AKUN) {
    const [u] = await tx.query<{ id: string }>(
      `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id`, [nama, email, hash]);
    if (u) await tx.query('INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = $2', [u.id, role]);
  }
});
await pool.end();
