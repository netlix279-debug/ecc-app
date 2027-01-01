import { scopesOf, type Role } from '@ecc/shared';
import type { Db } from '../../core/db';
import type { AuthContext } from '../../core/rbac';
import { batasJadwal, batasTagihan } from '../../core/scope';
import { TAGIHAN_SQL } from '../keuangan/service';
import { hariIniWib, pertemuanAntara } from '../pertemuan/service';
import { pesertaJadwal } from '../siswa/jadwal';

/** Peran yang melihat daftar ini (keputusan pemilik). */
const PERAN: Role[] = ['FrontOffice', 'Staff', 'Guru', 'KoorLevel', 'KoorProgram'];

export interface SiswaBertagihan { siswa_id: string; nama: string; no_induk: string; program: string; level: string; jam_mulai: string; tagihan: number; sisa: number | null }

/**
 * Siswa yang punya kelas hari ini dan masih punya tagihan belum lunas, sebatas kelas yang boleh dilihat perannya.
 * Nominal hanya untuk peran yang boleh membaca tagihan; yang lain cukup tahu bahwa ada tagihan. null = bukan peran ini.
 */
export async function siswaBertagihanHariIni(db: Db, auth: AuthContext): Promise<SiswaBertagihan[] | null> {
  if (!auth.roles.some((x) => PERAN.includes(x as Role))) return null;
  const jadwal = scopesOf(auth.roles, 'jadwal', 'read');
  if (!jadwal.length) return [];
  const hari = hariIniWib();
  const kelas = (await pertemuanAntara(db, batasJadwal(auth, jadwal), hari, hari)).filter((x) => !x.libur && !x.ditiadakan);
  if (!kelas.length) return [];
  const args: unknown[] = [kelas.map((k) => k.jadwal_id), hari];
  const lihat = scopesOf(auth.roles, 'tagihan', 'read').filter((s) => s !== 'own');
  const batas = lihat.length ? batasTagihan(auth, lihat, args) : null;
  const rows = await db.query<SiswaBertagihan>(
    `WITH masuk AS (
       SELECT DISTINCT ON (s.id, p.id) s.id AS siswa_id, s.nama, s.no_induk, p.name AS program, l.nama AS level, left(j.jam_mulai::text, 5) AS jam_mulai
         FROM jadwal j JOIN enrollment e ON e.program_id = j.program_id AND e.level_id = j.level_id AND e.status = 'active' AND e.mulai <= $2::date
         JOIN siswa s ON s.id = e.siswa_id AND s.status = 'active' JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id
        WHERE j.id = ANY($1::uuid[]) AND ${pesertaJadwal('j.id', '$2::date')}
        ORDER BY s.id, p.id, j.jam_mulai
     )
     SELECT m.*, count(*)::int AS tagihan, sum(t.sisa)::float8 AS sisa
       FROM masuk m JOIN (${TAGIHAN_SQL}) t ON t.siswa_id = m.siswa_id AND NOT t.batal AND t.sisa > 0 ${batas ? `AND ${batas}` : ''}
      GROUP BY m.siswa_id, m.nama, m.no_induk, m.program, m.level, m.jam_mulai ORDER BY m.jam_mulai, m.nama`, args);
  return lihat.length ? rows : rows.map((r) => ({ ...r, sisa: null }));
}
