import 'dotenv/config';
import { checkPassword, PASSWORD_MIN_PORTAL } from '@ecc/shared';
import { env } from '../config';
import { createPool, pgDb } from '../core/db';
import { resetDummy, seedDummy, DUMMY_DOMAIN } from './dummy';
import { rahasiakanDatabase } from './galat';

if (!env.DATABASE_URL) throw new Error('Isi DATABASE_URL di apps/api/.env');
rahasiakanDatabase(env.DATABASE_URL);
if (env.NODE_ENV === 'production') throw new Error('seed-dummy dilarang di production.');
const password = process.env.DUMMY_PASSWORD ?? '';
const salah = checkPassword(password, PASSWORD_MIN_PORTAL);
if (salah) throw new Error(`DUMMY_PASSWORD: ${salah}`);
const pool = createPool(env.DATABASE_URL);
const db = pgDb(pool);
if (process.argv.includes('--reset')) {
  await resetDummy(db);
  console.log('Data dummy lama dihapus (akun Admin/SA tidak disentuh).');
}
const masterOnly = process.argv.includes('--master');
const out = await seedDummy(db, { password, masterOnly });
if (out.skipped) console.log('Data dummy sudah ada. Jalankan dengan --reset untuk membuat ulang.');
else {
  console.log('Data dummy dibuat:', out.counts);
  console.log(`Login guru dummy: guru1${DUMMY_DOMAIN} sampai guru12${DUMMY_DOMAIN}`);
  if (!masterOnly) console.log(`Login siswa dummy: siswa01${DUMMY_DOMAIN} sampai siswa12${DUMMY_DOMAIN}`);
}
await pool.end();
