import type { Request } from 'express';
import { terdaftarDiJadwal } from '../modules/siswa/jadwal';

/**
 * Potongan SQL: enrollment `e` ada di kelas milik guru (user = $n), yaitu jadwal approved guru itu yang diikuti siswanya.
 * Dua guru di level yang sama hanya melihat siswa jadwalnya masing-masing. Siswa yang belum memilih jadwal terlihat oleh semua guru levelnya, seperti di absensi.
 */
export const enrollmentGuru = (p: string) => `EXISTS (
  SELECT 1 FROM jadwal jg JOIN guru gg ON gg.id = jg.guru_id
   WHERE jg.program_id = e.program_id AND jg.level_id = e.level_id AND jg.status = 'approved' AND gg.user_id = ${p}
     AND ${terdaftarDiJadwal('jg.id', `(now() AT TIME ZONE 'Asia/Jakarta')`)})`;

/** Potongan SQL: siswa `alias` punya program aktif di kelas guru. `syarat` mempersempit ke program/level tertentu lewat enrollment `e`. */
export const guruKelasSiswa = (alias: string, p: string, syarat = 'true') => `EXISTS (
  SELECT 1 FROM enrollment e WHERE e.siswa_id = ${alias}.id AND e.status = 'active' AND ${syarat} AND ${enrollmentGuru(p)})`;

export const siswaOwn = (alias: string, p: string) => `${alias}.user_id = ${p}`;

/** Batasan baris siswa menurut scope dari authorize(): all = tanpa batas, kelas = siswa kelas guru, own = dirinya sendiri. */
export function siswaScopeSql(req: Request, alias: string, args: unknown[]): string | null {
  const scope = req.scope;
  if (scope === 'all') return null;
  args.push(req.auth!.userId);
  const p = `$${args.length}`;
  return scope === 'kelas' ? guruKelasSiswa(alias, p) : siswaOwn(alias, p);
}
