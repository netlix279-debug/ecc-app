import type { Db } from '../../core/db';
import { AppError, forbidden } from '../../core/errors';
import { pesertaJadwal } from '../siswa/jadwal';

const WIB = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;

/** Potongan SQL: tanggal `t` jatuh pada libur yang aktif. */
const libur = (t: string) => `EXISTS (SELECT 1 FROM kegiatan k WHERE k.jenis = 'libur' AND k.aktif AND ${t} BETWEEN k.tanggal_mulai AND k.tanggal_selesai)`;

/**
 * Guru yang sudah mengajar pada tanggal dan jam tertentu: lewat jadwalnya sendiri (kecuali pertemuan itu sedang digantikan atau ditiadakan)
 * atau sebagai guru pengganti di kelas lain. `kecuali` = jadwal yang sedang diatur.
 * `denganCuti` = guru yang cuti pada tanggal itu ikut dianggap tidak bisa.
 */
export async function guruSibuk(db: Db, o: { tanggal: string; mulai: string; selesai: string; kecuali: string; guruId?: string; denganCuti?: boolean }): Promise<Set<string>> {
  const rows = await db.query<{ guru_id: string }>(
    `SELECT coalesce(p.guru_pengganti_id, j.guru_id) AS guru_id
       FROM jadwal j LEFT JOIN pertemuan p ON p.jadwal_id = j.id AND p.tanggal = $1::date
      WHERE j.status = 'approved' AND j.id <> $4::uuid AND j.hari = extract(isodow FROM $1::date) AND $1::date BETWEEN j.tanggal_mulai AND j.tanggal_selesai
        AND j.jam_mulai < $3::time AND j.jam_selesai > $2::time
        AND (p.id IS NULL OR p.guru_pengganti_id IS NOT NULL) AND NOT ${libur('$1::date')}
        AND ($5::uuid IS NULL OR coalesce(p.guru_pengganti_id, j.guru_id) = $5::uuid)
      UNION SELECT gc.id FROM guru gc JOIN cuti_pegawai c ON c.user_id = gc.user_id AND c.status = 'approved' AND $1::date BETWEEN c.tanggal_mulai AND c.tanggal_selesai
       WHERE $6::boolean AND ($5::uuid IS NULL OR gc.id = $5::uuid)`,
    [o.tanggal, o.mulai, o.selesai, o.kecuali, o.guruId ?? null, !!o.denganCuti]);
  return new Set(rows.map((r) => r.guru_id));
}

export interface Pertemuan {
  jadwal_id: string; tanggal: string; jam_mulai: string; jam_selesai: string; guru_id: string; guru: string;
  /** null = belum diatur (berjalan biasa) */
  status: 'diganti' | 'ditiadakan' | null; pengganti_id: string | null; pengganti: string | null; alasan: string | null;
  libur: boolean; ada_absensi: boolean;
}
const COLS = `j.id AS jadwal_id, d.tgl::date::text AS tanggal, left(j.jam_mulai::text, 5) AS jam_mulai, left(j.jam_selesai::text, 5) AS jam_selesai, j.guru_id, g.nama AS guru,
  CASE WHEN p.id IS NULL THEN NULL WHEN p.guru_pengganti_id IS NULL THEN 'ditiadakan' ELSE 'diganti' END AS status,
  p.guru_pengganti_id AS pengganti_id, gp.nama AS pengganti, p.alasan, ${libur('d.tgl::date')} AS libur,
  EXISTS (SELECT 1 FROM absensi a WHERE a.jadwal_id = j.id AND a.tanggal = d.tgl::date) AS ada_absensi`;
const JOINS = `JOIN guru g ON g.id = j.guru_id LEFT JOIN pertemuan p ON p.jadwal_id = j.id AND p.tanggal = d.tgl::date LEFT JOIN guru gp ON gp.id = p.guru_pengganti_id`;

/** Satu pertemuan, atau undefined bila tanggalnya bukan pertemuan jadwal yang disetujui. */
export async function pertemuanDi(db: Db, jadwalId: string, tanggal: string): Promise<Pertemuan | undefined> {
  const [row] = await db.query<Pertemuan>(
    `SELECT ${COLS} FROM jadwal j CROSS JOIN (SELECT $2::date AS tgl) d ${JOINS}
      WHERE j.id = $1 AND j.status = 'approved' AND j.hari = extract(isodow FROM d.tgl) AND d.tgl BETWEEN j.tanggal_mulai AND j.tanggal_selesai`, [jadwalId, tanggal]);
  return row;
}

/** Pertemuan ini dan yang berikutnya (`minggu` minggu) di kelas yang sama: program, level, dan guru yang sama, mis. Senin dan Kamis. */
export async function pertemuanSekelas(db: Db, jadwalId: string, dari: string, minggu = 5): Promise<Pertemuan[]> {
  return db.query<Pertemuan>(
    `SELECT ${COLS} FROM jadwal x JOIN jadwal j ON j.program_id = x.program_id AND j.level_id = x.level_id AND j.guru_id = x.guru_id AND j.status = 'approved'
       CROSS JOIN LATERAL generate_series(greatest(j.tanggal_mulai, $2::date)::timestamp, least(j.tanggal_selesai, $2::date + $3::int * 7 - 1)::timestamp, interval '1 day') AS d(tgl) ${JOINS}
      WHERE x.id = $1 AND extract(isodow FROM d.tgl) = j.hari ORDER BY d.tgl, j.jam_mulai`, [jadwalId, dari, minggu]);
}

/** Guru yang boleh mengisi absensi suatu pertemuan: pengganti bila ada, selain itu guru jadwalnya. */
export async function cekGuruPertemuan(db: Db, userId: string, jadwalId: string, tanggal: string) {
  const [x] = await db.query<{ asli: boolean; pengganti_id: string | null; pengganti: string | null; saya: boolean }>(
    `SELECT coalesce(g.user_id = $1, false) AS asli, p.guru_pengganti_id AS pengganti_id, gp.nama AS pengganti, coalesce(gp.user_id = $1, false) AS saya
       FROM jadwal j JOIN guru g ON g.id = j.guru_id LEFT JOIN pertemuan p ON p.jadwal_id = j.id AND p.tanggal = $3::date LEFT JOIN guru gp ON gp.id = p.guru_pengganti_id
      WHERE j.id = $2`, [userId, jadwalId, tanggal]);
  if (x?.saya || (x?.asli && !x.pengganti_id)) return;
  if (x?.asli) throw forbidden(`Pertemuan ini digantikan ${x.pengganti}. Absensinya diisi guru pengganti.`);
  throw new AppError(404, 'NOT_FOUND', 'Jadwal tidak ditemukan.');
}

export interface PertemuanAbsensi {
  jadwal_id: string; tanggal: string; hari_ini: boolean; jam_mulai: string; jam_selesai: string; program: string; level: string; ruang: string;
  guru: string; menggantikan: string | null; terisi: boolean; siswa: number;
}
/**
 * Pertemuan hari ini dan 14 hari terakhir beserta status absensinya, terbaru dulu. Libur dan pertemuan yang ditiadakan tidak ikut.
 * `userId` = hanya yang diajar guru itu (termasuk sebagai pengganti); null = semua kelas, untuk staf.
 */
export async function pertemuanTerakhir(db: Db, userId: string | null): Promise<PertemuanAbsensi[]> {
  return db.query<PertemuanAbsensi>(
    `SELECT j.id AS jadwal_id, d.tgl::date::text AS tanggal, d.tgl::date = ${WIB} AS hari_ini, left(j.jam_mulai::text, 5) AS jam_mulai, left(j.jam_selesai::text, 5) AS jam_selesai,
            p.name AS program, l.nama AS level, r.kode AS ruang, coalesce(gp.nama, g.nama) AS guru, CASE WHEN gp.id IS NOT NULL THEN g.nama END AS menggantikan,
            EXISTS (SELECT 1 FROM absensi a WHERE a.jadwal_id = j.id AND a.tanggal = d.tgl::date) AS terisi,
            (SELECT count(DISTINCT s.id)::int FROM enrollment e JOIN siswa s ON s.id = e.siswa_id
              WHERE e.program_id = j.program_id AND e.level_id = j.level_id AND e.status = 'active' AND s.status = 'active' AND d.tgl::date >= e.mulai AND ${pesertaJadwal('j.id', 'd.tgl')}) AS siswa
       FROM jadwal j JOIN guru g ON g.id = j.guru_id JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id JOIN ruang r ON r.id = j.ruang_id
       CROSS JOIN LATERAL generate_series(greatest(j.tanggal_mulai, ${WIB} - 14)::timestamp, least(j.tanggal_selesai, ${WIB})::timestamp, interval '1 day') AS d(tgl)
       LEFT JOIN pertemuan pt ON pt.jadwal_id = j.id AND pt.tanggal = d.tgl::date LEFT JOIN guru gp ON gp.id = pt.guru_pengganti_id
      WHERE j.status = 'approved' AND extract(isodow FROM d.tgl) = j.hari
        AND (pt.id IS NULL OR gp.id IS NOT NULL)
        AND ($1::uuid IS NULL OR CASE WHEN pt.id IS NULL THEN g.user_id = $1 ELSE coalesce(gp.user_id = $1, false) END)
        AND NOT ${libur('d.tgl::date')}
      ORDER BY d.tgl DESC, j.jam_mulai, l.nama`, [userId]);
}
