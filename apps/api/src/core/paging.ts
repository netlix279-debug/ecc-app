import { z } from 'zod';

export const PAGE_SIZE = 8;

/** Query standar untuk semua daftar: ?q=&page=&pageSize= (default 8 per halaman; dropdown boleh minta sampai 500). */
export const pageQuery = z.object({
  q: z.string().trim().max(100).default(''),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(PAGE_SIZE),
});
export type PageQuery = z.infer<typeof pageQuery>;

/** Baris paling banyak dalam satu unduhan. */
export const MAKS_UNDUH = 5000;

/** Pola ILIKE aman: karakter khusus % _ \ dianggap huruf biasa. */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;
export const offsetOf = (p: PageQuery) => (p.page - 1) * p.pageSize;

export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number }
export const paged = <T>(items: T[], total: number, p: PageQuery): Paged<T> => ({ items, total, page: p.page, pageSize: p.pageSize });
