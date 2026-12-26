import 'dotenv/config';
import { checkPassword, PASSWORD_MIN_PORTAL, ROLE_LABEL } from '@ecc/shared';
import { env } from '../config';
import { createPool, pgDb } from '../core/db';
import { lengkapiDummy, rapikanDummy, resetDummy, seedAkunPeran, seedDummy, DUMMY_DOMAIN } from './dummy';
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
// --peran: hanya akun contoh per peran dan penyesuaian data dummy lama
const peranSaja = process.argv.includes('--peran');
const out = peranSaja ? null : await seedDummy(db, { password, masterOnly });
if (out?.skipped) console.log('Data dummy sudah ada. Jalankan dengan --reset untuk membuat ulang.');
else if (out) {
  console.log('Data dummy dibuat:', out.counts);
  console.log(`Login guru dummy: guru1${DUMMY_DOMAIN} sampai guru12${DUMMY_DOMAIN}`);
  if (!masterOnly) console.log(`Login siswa dummy: siswa01${DUMMY_DOMAIN} sampai siswa12${DUMMY_DOMAIN}`);
}
console.log('Data dummy lama disesuaikan:', await rapikanDummy(db), 'dan dilengkapi:', await lengkapiDummy(db));
const akun = await seedAkunPeran(db, { password, denganAdmin: !masterOnly && !peranSaja });
console.log(akun.length ? `Akun contoh dibuat:\n${akun.map((a) => `- ${a.email} (${ROLE_LABEL[a.peran]})`).join('\n')}` : 'Akun contoh per peran sudah ada.');
console.log('Password semua akun contoh sama dengan nilai DUMMY_PASSWORD saat akunnya dibuat.');
await pool.end();
