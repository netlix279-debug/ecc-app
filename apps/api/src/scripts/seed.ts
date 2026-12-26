import 'dotenv/config';
import { checkPassword, PASSWORD_MIN_PORTAL } from '@ecc/shared';
import { env } from '../config';
import { createPool, pgDb } from '../core/db';
import { seedSuperAdmin } from '../modules/access/service';

if (!env.DATABASE_URL) throw new Error('Isi DATABASE_URL di apps/api/.env');
if (!env.SEED_SA_EMAIL || !env.SEED_SA_PASSWORD || checkPassword(env.SEED_SA_PASSWORD, PASSWORD_MIN_PORTAL))
  throw new Error('Isi SEED_SA_EMAIL dan SEED_SA_PASSWORD (minimal 12 karakter, tidak mudah ditebak) di apps/api/.env');
const pool = createPool(env.DATABASE_URL);
const id = await seedSuperAdmin(pgDb(pool), env.SEED_SA_EMAIL, env.SEED_SA_PASSWORD);
console.log(id ? `Super Admin dibuat: ${env.SEED_SA_EMAIL}` : 'Sudah ada Super Admin; tidak ada yang diubah.');
await pool.end();
