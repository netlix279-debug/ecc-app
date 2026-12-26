import { can, scopesOf, type Action, type Module, type Scope } from '@ecc/shared';
import { terdaftarDiJadwal } from '../modules/siswa/jadwal';
import type { AuthContext } from './rbac';

/**
 * Batas data per peran. Satu akun bisa punya beberapa cakupan (mis. Koordinator Level yang juga Guru), dan yang boleh diakses adalah gabungannya.
 * Semua fungsi di sini menghasilkan potongan SQL dan menambah parameternya ke `args`. null = tanpa batas, 'false' = tidak ada yang boleh.
 */

/**
 * Potongan SQL: enrollment `e` ada di kelas milik guru (user = $n), yaitu jadwal approved guru itu yang diikuti siswanya.
 * Dua guru di level yang sama hanya melihat siswa jadwalnya masing-masing. Siswa yang belum memilih jadwal terlihat oleh semua guru levelnya, seperti di absensi.
 */
export const enrollmentGuru = (p: string) => `EXISTS (
  SELECT 1 FROM jadwal jg JOIN guru gg ON gg.id = jg.guru_id
   WHERE jg.program_id = e.program_id AND jg.level_id = e.level_id AND jg.status = 'approved' AND gg.user_id = ${p}
     AND ${terdaftarDiJadwal('jg.id', `(now() AT TIME ZONE 'Asia/Jakarta')`)})`;

/** Kolom atau potongan SQL untuk tiap cakupan. Cakupan yang tidak disebut tidak memberi akses. */
type Isi = string | ((p: string) => string);
export interface Kolom { program?: Isi; level?: Isi; kelas?: (p: string) => string; own?: (p: string) => string }

export function batas(auth: AuthContext, scopes: readonly Scope[], args: unknown[], k: Kolom): string | null {
  if (scopes.includes('all')) return null;
  const param = (v: unknown) => { args.push(v); return `$${args.length}`; };
  const cocok = (x: Isi, p: string) => (typeof x === 'string' ? `${x} = ANY(${p})` : x(p));
  const boleh: string[] = [];
  if (k.program && scopes.includes('program')) boleh.push(cocok(k.program, `${param(auth.program_ids)}::int[]`));
  if (k.level && scopes.includes('level')) boleh.push(cocok(k.level, `${param(auth.level_ids)}::uuid[]`));
  if (k.kelas && scopes.includes('kelas')) boleh.push(k.kelas(param(auth.userId)));
  if (k.own && scopes.includes('own')) boleh.push(k.own(param(auth.userId)));
  return boleh.length ? `(${boleh.join(' OR ')})` : 'false';
}

/** Batas untuk enrollment `e`: program, level, atau kelas guru. */
export const batasEnrollment = (auth: AuthContext, scopes: readonly Scope[], args: unknown[]) =>
  batas(auth, scopes, args, { program: 'e.program_id', level: 'e.level_id', kelas: enrollmentGuru });

/** Batas untuk siswa `alias`. Siswa di dua program terlihat oleh kedua koordinatornya, juga setelah berhenti dari programnya. `syarat` mempersempit enrollment `e`. */
export function batasSiswa(auth: AuthContext, scopes: readonly Scope[], alias: string, args: unknown[], syarat = 'true'): string | null {
  const ikut = (isi: string, aktif = true) => `EXISTS (SELECT 1 FROM enrollment e WHERE e.siswa_id = ${alias}.id AND ${aktif ? `e.status = 'active' AND ` : ''}${syarat} AND ${isi})`;
  const satu = (scope: Scope) => batasEnrollment(auth, [scope], args)!;
  if (scopes.includes('all')) return null;
  const boleh: string[] = [];
  if (scopes.includes('program')) boleh.push(ikut(satu('program'), false));
  if (scopes.includes('level')) boleh.push(ikut(satu('level')));
  if (scopes.includes('kelas')) boleh.push(ikut(satu('kelas')));
  if (scopes.includes('own')) { args.push(auth.userId); boleh.push(`${alias}.user_id = $${args.length}`); }
  return boleh.length ? `(${boleh.join(' OR ')})` : 'false';
}

/** Batasan baris siswa menurut cakupan dari authorize(). */
export const siswaScopeSql = (req: { auth?: AuthContext; scopes?: Scope[] }, alias: string, args: unknown[]) => batasSiswa(req.auth!, req.scopes ?? [], alias, args);

/**
 * Syarat SQL: pembaca boleh melihat biodata lengkap siswa `alias` ini, bukan hanya yang diperlukan untuk mengajar.
 * Diperiksa per siswa, karena satu akun bisa menjadi Koordinator Program di satu program dan Guru di program lain.
 */
export const siswaLengkap = (auth: AuthContext, scopes: readonly Scope[], alias: string, args: unknown[]): string =>
  batasSiswa(auth, scopes.filter((s) => s !== 'kelas' && s !== 'level'), alias, args) ?? 'true';

/** Jumlah siswa dan penunggak adalah info strategis. Front Office dan Staff bekerja per siswa, jadi tidak menerimanya. */
export const tahuJumlahSiswa = (auth: AuthContext): boolean => can(auth.roles, 'dashboard_siswa', 'read') !== null || auth.roles.every((r) => r === 'Siswa');

/** Batas untuk baris TAGIHAN_SQL `t`. Tagihan registrasi milik semua program siswanya; tagihan lain yang tidak menyebut program hanya bila semua program siswa itu dipegang. */
export function batasTagihan(auth: AuthContext, scopes: readonly Scope[], args: unknown[]): string | null {
  if (scopes.includes('all')) return null;
  const boleh: string[] = [];
  if (scopes.includes('program')) {
    args.push(auth.program_ids);
    const p = `$${args.length}::int[]`;
    // IN, bukan EXISTS: daftar siswanya dihitung sekali, bukan sekali per tagihan
    const ikut = (cocok: string) => `t.siswa_id IN (SELECT et.siswa_id FROM enrollment et WHERE ${cocok})`;
    boleh.push(`(t.program_id = ANY(${p}) OR (t.program_id IS NULL AND ${ikut(`et.program_id = ANY(${p})`)} AND (t.jenis = 'registrasi' OR NOT ${ikut(`et.program_id <> ALL(${p})`)})))`);
  }
  if (scopes.includes('own')) { args.push(auth.userId); boleh.push(`t.siswa_user_id = $${args.length}`); }
  return boleh.length ? `(${boleh.join(' OR ')})` : 'false';
}

/** Program itu termasuk cakupan akun untuk modul dan aksi ini. */
export function bolehProgram(auth: AuthContext, module: Module, action: Action, programId: number | null | undefined): boolean {
  const s = scopesOf(auth.roles, module, action);
  return s.includes('all') || (s.includes('program') && programId != null && auth.program_ids.includes(programId));
}

/** Batas untuk pertemuan kelas (jadwal `j`). null = semua kelas. */
export interface BatasJadwal { program_ids: number[]; level_ids: string[]; userId: string | null }
export function batasJadwal(auth: AuthContext, scopes: readonly Scope[]): BatasJadwal | null {
  if (scopes.includes('all')) return null;
  return {
    program_ids: scopes.includes('program') ? auth.program_ids : [], level_ids: scopes.includes('level') ? auth.level_ids : [],
    userId: scopes.includes('kelas') || scopes.includes('own') ? auth.userId : null,
  };
}

/** `program_ids` yang dipegang bila akun hanya mencakup programnya untuk modul ini, atau null bila semua program. */
export const programSaja = (auth: AuthContext, module: Module, action: Action): number[] | null =>
  (can(auth.roles, module, action) === 'all' ? null : auth.program_ids);
