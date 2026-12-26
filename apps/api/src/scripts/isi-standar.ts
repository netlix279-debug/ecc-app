import 'dotenv/config';
import { env } from '../config';
import { createPool, pgDb } from '../core/db';
import { rahasiakanDatabase } from './galat';
import { isiStandar } from './standar-2026';

if (!env.DATABASE_URL) throw new Error('Isi DATABASE_URL di apps/api/.env');
rahasiakanDatabase(env.DATABASE_URL);
const pool = createPool(env.DATABASE_URL);
const BATAL = new Error('percobaan');
// --coba: dijalankan penuh lalu dibatalkan, jadi hanya melaporkan apa yang akan berubah
const coba = process.argv.includes('--coba');
try {
  await pgDb(pool).transaction(async (tx) => {
    const h = await isiStandar(tx);
    if (!h) { console.log('Dokumen harga 2026-2027 sudah pernah diisi. Tidak ada yang diubah.'); return; }
    console.log(coba ? 'PERCOBAAN, tidak ada yang disimpan. Yang akan berubah:' : 'Level, tarif, dan buku diganti sesuai dokumen harga 2026-2027:', h);
    if (coba) throw BATAL;
  });
} catch (e) { if (e !== BATAL) throw e; }
await pool.end();
