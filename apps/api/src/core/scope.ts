import type { Request } from 'express';

/** Potongan SQL: siswa `alias` termasuk kelas milik guru (user = $n), yaitu punya enrollment aktif di program+level jadwal approved guru itu. */
export const guruKelasSiswa = (alias: string, p: string) => `EXISTS (
  SELECT 1 FROM enrollment e JOIN jadwal j ON j.program_id = e.program_id AND j.level_id = e.level_id AND j.status = 'approved'
    JOIN guru g ON g.id = j.guru_id WHERE e.siswa_id = ${alias}.id AND e.status = 'active' AND g.user_id = ${p})`;

export const siswaOwn = (alias: string, p: string) => `${alias}.user_id = ${p}`;

/** Batasan baris siswa menurut scope dari authorize(): all = tanpa batas, kelas = siswa kelas guru, own = dirinya sendiri. */
export function siswaScopeSql(req: Request, alias: string, args: unknown[]): string | null {
  const scope = req.scope;
  if (scope === 'all') return null;
  args.push(req.auth!.userId);
  const p = `$${args.length}`;
  return scope === 'kelas' ? guruKelasSiswa(alias, p) : siswaOwn(alias, p);
}
