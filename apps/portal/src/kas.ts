import { KATEGORI_PENGELUARAN, type KategoriPengeluaran } from '@ecc/shared';
import { tgl } from '@ecc/ui';

export const labelKategori = (k: string) => KATEGORI_PENGELUARAN[k as KategoriPengeluaran] ?? k;
/** Uang yang dicatat setelah harinya ditutup masuk hari buku berikutnya. */
export const ketBuku = (x: { tanggal: string; tanggal_buku: string }) => (x.tanggal_buku !== x.tanggal ? ` Hari itu sudah ditutup, jadi masuk buku ${tgl(x.tanggal_buku)}.` : '');
