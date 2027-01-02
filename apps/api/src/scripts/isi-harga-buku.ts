import 'dotenv/config';
import { env } from '../config';
import { createPool, pgDb } from '../core/db';
import { rahasiakanDatabase } from './galat';
import { isiHargaBuku } from './harga-buku-contoh';

if (!env.DATABASE_URL) throw new Error('Isi DATABASE_URL di apps/api/.env');
rahasiakanDatabase(env.DATABASE_URL);
const pool = createPool(env.DATABASE_URL);
const BATAL = new Error('percobaan');
// --coba: dijalankan penuh lalu dibatalkan, jadi hanya melaporkan apa yang akan berubah
const coba = process.argv.includes('--coba');
try {
  await pgDb(pool).transaction(async (tx) => {
    const { diisi, ...h } = await isiHargaBuku(tx);
    console.log(coba ? 'PERCOBAAN, tidak ada yang disimpan.' : 'Harga jual contoh diisi.', h);
    for (const b of diisi) console.log(`${b.level ?? '-'} | ${b.judul} | ${b.harga}`);
    if (coba) throw BATAL;
  });
} catch (e) { if (e !== BATAL) throw e; }
await pool.end();
