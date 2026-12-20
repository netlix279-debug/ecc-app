import 'dotenv/config';
import { env } from '../config';
import { createPool } from '../core/db';

// DESTRUKTIF: menghapus SEMUA tabel di schema public (dipakai sekali untuk membuang tabel prototipe).
if (!env.DATABASE_URL) throw new Error('Isi DATABASE_URL di apps/api/.env');
if (env.NODE_ENV === 'production') throw new Error('db:reset dilarang di production.');
if (!process.argv.includes('--yes')) {
  console.error('Perintah ini menghapus semua tabel. Jalankan dengan: npm run db:reset -w @ecc/api -- --yes');
  process.exit(1);
}
const host = new URL(env.DATABASE_URL).host;
console.log(`Menghapus semua tabel di ${host} ...`);
const pool = createPool(env.DATABASE_URL);
await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
console.log('Selesai. Jalankan db:migrate lalu db:seed.');
await pool.end();
