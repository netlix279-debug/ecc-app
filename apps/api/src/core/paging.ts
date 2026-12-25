import { z } from 'zod';

export const PAGE_SIZE = 8;

/** Baris paling banyak per halaman untuk daftar berisi data orang atau uang. Permintaan yang lebih besar dipotong. */
export const MAKS_BARIS = 50;

/** Untuk isi dropdown dan daftar satu kelas (level, jadwal, ruang, ujian, daftar hadir): sampai 500 baris. Jangan dipakai untuk data pribadi atau uang. */
export const pageQueryPanjang = z.object({
  q: z.string().trim().max(100).default(''),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(PAGE_SIZE),
});
/** Query standar untuk semua daftar: ?q=&page=&pageSize= (default 8 per halaman). */
export const pageQuery = pageQueryPanjang.transform((p) => ({ ...p, pageSize: Math.min(p.pageSize, MAKS_BARIS) }));
export type PageQuery = z.infer<typeof pageQuery>;

/** Baris paling banyak dalam satu unduhan. */
export const MAKS_UNDUH = 5000;

/** Pola ILIKE aman: karakter khusus % _ \ dianggap huruf biasa. */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;
export const offsetOf = (p: PageQuery) => (p.page - 1) * p.pageSize;

export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number }
/** Untuk peran yang tidak boleh tahu jumlah seluruhnya: hanya diberi tahu apakah masih ada halaman berikutnya. */
export const tanpaJumlah = <X extends Paged<unknown>>(p: X) => ({ ...p, total: null, ada_lagi: p.page * p.pageSize < p.total });
export const paged = <T>(items: T[], total: number, p: PageQuery): Paged<T> => ({ items, total, page: p.page, pageSize: p.pageSize });
