import { audit } from '../../core/audit';
import type { Db } from '../../core/db';

/**
 * Dasar honor yang diubah setelah slipnya diajukan atau terbit. Slipnya tidak berubah; yang mengubah diberi peringatan dulu,
 * perubahannya dicatat di riwayat, lalu tampil sekali di payroll bulan berikutnya supaya HR & Keuangan menambah baris koreksi.
 */
const AKSI = 'honor_berubah';
type Dasar = { jadwal_id: string; tanggal: string } | { petugas_id: string; siswa_id: string };

/** Honor pertemuan ini sudah ada di slip guru lain daripada `guruId`. */
export const jamTerkunci = async (db: Db, jadwalId: string, tanggal: string, guruId: string) => (await db.query(
  `SELECT 1 FROM payroll_jam pj JOIN payroll_slip s ON s.id = pj.slip_id JOIN payroll p ON p.id = s.payroll_id AND p.status <> 'disiapkan' JOIN payroll_pegawai pg ON pg.id = s.pegawai_id
    WHERE pj.jadwal_id = $1 AND pj.tanggal = $2::date AND pg.guru_id IS DISTINCT FROM $3::uuid`, [jadwalId, tanggal, guruId])).length > 0;
export const insentifTerkunci = (db: Db, ujianId: string, siswaIds: string[]) => db.query<{ petugas_id: string; siswa_id: string }>(
  `SELECT pi.petugas_id, pi.siswa_id FROM payroll_insentif pi JOIN ujian_petugas up ON up.id = pi.petugas_id AND up.ujian_id = $1 JOIN payroll_slip s ON s.id = pi.slip_id JOIN payroll p ON p.id = s.payroll_id AND p.status <> 'disiapkan'
    WHERE pi.siswa_id = ANY($2::uuid[])`, [ujianId, siswaIds]);
export const catatHonorBerubah = (tx: Db, d: Dasar, actorId: string, ip?: string) => audit(tx, { actorId, action: AKSI, entity: 'payroll', entityId: 'jadwal_id' in d ? d.jadwal_id : d.petugas_id, meta: { ...d }, ip });

/** Yang berubah sejak payroll sebelum bulan `bulan` diajukan, dan sampai sekarang memang masih berbeda dari slipnya. */
export async function honorBerubah(db: Db, bulan: string): Promise<{ nama: string; untuk: string; jumlah: number; sekarang: string }[]> {
  return db.query(
    `WITH a AS (SELECT DISTINCT meta FROM audit_logs WHERE action = $2 AND created_at > (SELECT max(diajukan_at) FROM payroll WHERE bulan < $1::date))
     SELECT s.nama, 'mengajar ' || pj.kelas || ' tanggal ' || to_char(pj.tanggal, 'DD/MM/YYYY') AS untuk, pj.jumlah::float8 AS jumlah, 'diajar ' || g.nama AS sekarang
       FROM a JOIN payroll_jam pj ON pj.jadwal_id = (a.meta->>'jadwal_id')::uuid AND pj.tanggal = (a.meta->>'tanggal')::date JOIN payroll_slip s ON s.id = pj.slip_id JOIN payroll p ON p.id = s.payroll_id AND p.bulan < $1::date
       JOIN payroll_pegawai pg ON pg.id = s.pegawai_id JOIN jadwal j ON j.id = pj.jadwal_id LEFT JOIN pertemuan pt ON pt.jadwal_id = pj.jadwal_id AND pt.tanggal = pj.tanggal JOIN guru g ON g.id = coalesce(pt.guru_pengganti_id, j.guru_id)
      WHERE g.id IS DISTINCT FROM pg.guru_id
     UNION ALL
     SELECT s.nama, 'menguji ' || sw.nama || ' di ' || u.nama, pi.jumlah::float8, 'nilainya dikosongkan'
       FROM a JOIN payroll_insentif pi ON pi.petugas_id = (a.meta->>'petugas_id')::uuid AND pi.siswa_id = (a.meta->>'siswa_id')::uuid JOIN payroll_slip s ON s.id = pi.slip_id JOIN payroll p ON p.id = s.payroll_id AND p.bulan < $1::date
       JOIN ujian_petugas up ON up.id = pi.petugas_id JOIN ujian u ON u.id = up.ujian_id JOIN siswa sw ON sw.id = pi.siswa_id LEFT JOIN ujian_peserta x ON x.ujian_id = up.ujian_id AND x.siswa_id = pi.siswa_id
      WHERE x.nilai IS NULL
      ORDER BY 1, 2`, [bulan, AKSI]);
}
