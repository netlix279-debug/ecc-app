import 'dotenv/config';
import { env } from '../config';
import { createPool, pgDb } from '../core/db';
import { resetDummy, seedDummy, DUMMY_DOMAIN } from './dummy';

if (!env.DATABASE_URL) throw new Error('Isi DATABASE_URL di apps/api/.env');
if (env.NODE_ENV === 'production') throw new Error('seed-dummy dilarang di production.');
const password = process.env.DUMMY_PASSWORD ?? 'Dummy#12345';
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
  console.log(`Login guru dummy: guru1${DUMMY_DOMAIN} sampai guru12${DUMMY_DOMAIN}, password: ${password}`);
  if (!masterOnly) console.log(`Login siswa dummy: siswa01${DUMMY_DOMAIN} sampai siswa12${DUMMY_DOMAIN}, password: ${password}`);
}
await pool.end();
