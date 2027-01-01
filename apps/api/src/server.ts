import 'dotenv/config';
import { createApp } from './app';
import { env } from './config';
import { createPool, pgDb } from './core/db';
import { prosesCutiLewat } from './modules/cuti/service';
import { hapusDataPendaftar } from './modules/siswa/retensi';
import { prosesCodingBerbayar } from './modules/keuangan/coding';
import { prosesTagihanBulanan } from './modules/keuangan/bulanan';

if (!env.DATABASE_URL) {
  console.error('Isi DATABASE_URL di apps/api/.env');
  process.exit(1);
}
const db = pgDb(createPool(env.DATABASE_URL));
const app = createApp({ db });
// cuti siswa yang lewat batas: diperiksa saat API menyala (termasuk setelah server tertidur) dan tiap jam
const cekCuti = () => prosesCutiLewat(db).catch((e) => console.error('Pemeriksaan cuti gagal:', e.message));
void cekCuti();
setInterval(cekCuti, 3_600_000).unref();
const cekRetensi = () => hapusDataPendaftar(db).catch((e) => console.error('Penghapusan data pendaftar gagal:', e.message));
void cekRetensi();
setInterval(cekRetensi, 3_600_000).unref();
// Coding: setelah jatah pertemuan gratis habis, tagihannya dibuat otomatis
const cekCoding = () => prosesCodingBerbayar(db).catch((e) => console.error('Tagihan Coding gagal:', e.message));
void cekCoding();
setInterval(cekCoding, 3_600_000).unref();
// tagihan bulanan otomatis mulai tanggal 14 (semua program); idempotent, diperiksa tiap jam
const cekTagihanBulanan = () => prosesTagihanBulanan(db).catch((e) => console.error('Tagihan bulanan gagal:', e.message));
void cekTagihanBulanan();
setInterval(cekTagihanBulanan, 3_600_000).unref();

app.listen(env.PORT, () => console.log(`API berjalan di port ${env.PORT}`));
