import type { Scope } from '@ecc/shared';
import type { Db } from '../../core/db';
import type { AuthContext } from '../../core/rbac';
import { batas, batasEnrollment } from '../../core/scope';
import { siswaSeringAbsen } from '../pertemuan/service';
import type { AngkaDashboard } from '../alert/routes';

const WIB = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;
/** Periode nilai: 3 bulan termasuk bulan ini, dibandingkan dengan 3 bulan yang sama tahun lalu, atau 3 bulan sebelumnya. */
const AWAL = `(date_trunc('month', ${WIB}) - interval '2 months')::date`;
const PERIODE = (t: string) => `CASE WHEN ${t} >= ${AWAL} THEN 'ini' WHEN ${t} >= ${AWAL} - interval '1 year' AND ${t} < ${AWAL} - interval '9 months' THEN 'tahun_lalu'
  WHEN ${t} >= ${AWAL} - interval '3 months' THEN 'sebelumnya' END`;

export interface BelumBayar { program: string; level: string; course_fee: Hitung; buku: Hitung; ujian: Hitung }
interface Hitung { belum: number; dari: number }
export interface BandingNilai { program: string; level: string; nama: string; ini: number; siswa: number; banding: number; dasar: 'tahun_lalu' | 'sebelumnya'; selisih: number; turun: boolean }

/** Ringkasan untuk Koordinator Program dan Koordinator Level, sebatas program atau level yang dipegang. Tidak memuat nominal uang. */
export async function dashboardKoordinator(db: Db, auth: AuthContext, scopes: Scope[], angka: AngkaDashboard) {
  const a1: unknown[] = [], a2: unknown[] = [], a3: unknown[] = [];
  const b1 = batasEnrollment(auth, scopes, a1);
  const b2 = batas(auth, scopes, a2, { program: 'l.program_id', level: 'l.id' });
  const b3 = batas(auth, scopes, a3, { program: 'l.program_id', level: 'l.id' });

  // `dari` = siswa yang punya tagihannya, bukan semua siswa: yang tidak membeli buku tidak dihitung belum bayar
  const hitung = (jenis: string) => `count(DISTINCT t.siswa_id) FILTER (WHERE t.jenis = '${jenis}')::int AS ${jenis}_dari, count(DISTINCT t.siswa_id) FILTER (WHERE t.jenis = '${jenis}' AND t.jumlah > t.dibayar)::int AS ${jenis}_belum`;
  const bayar = db.query<Record<string, number> & { program: string; level: string }>(
    `SELECT p.name AS program, l.nama AS level, ${['course_fee', 'buku', 'ujian'].map(hitung).join(', ')}
       FROM enrollment e JOIN siswa s ON s.id = e.siswa_id AND s.status = 'active' JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
       LEFT JOIN (SELECT t.siswa_id, t.jenis, t.jumlah, t.jatuh_tempo, coalesce((SELECT sum(b.jumlah) FROM pembayaran b WHERE b.tagihan_id = t.id), 0) AS dibayar,
                         coalesce(t.program_id, (SELECT x.program_id FROM enrollment x WHERE x.id = t.enrollment_id), (SELECT x.program_id FROM buku x WHERE x.id = t.buku_id), (SELECT x.program_id FROM ujian x WHERE x.id = t.ujian_id)) AS program_id
                    FROM tagihan t WHERE NOT t.batal AND t.jumlah > 0 AND t.jenis IN ('course_fee', 'buku', 'ujian')) t
         ON t.siswa_id = s.id AND t.program_id = e.program_id AND (t.jenis <> 'course_fee' OR t.jatuh_tempo < (date_trunc('month', ${WIB}) + interval '1 month')::date)
      WHERE e.status = 'active' ${b1 ? `AND ${b1}` : ''} GROUP BY p.id, p.name, l.id, l.nama, l.urutan ORDER BY p.id, l.urutan, l.nama`, a1);

  const banding = (dari: string) => `SELECT program, level, nama, count(DISTINCT siswa_id) FILTER (WHERE per = 'ini')::int AS siswa, round(avg(nilai) FILTER (WHERE per = 'ini'), 1)::float8 AS ini,
      round(avg(nilai) FILTER (WHERE per = 'tahun_lalu'), 1)::float8 AS tahun_lalu, round(avg(nilai) FILTER (WHERE per = 'sebelumnya'), 1)::float8 AS sebelumnya
    FROM (${dari}) x WHERE per IS NOT NULL GROUP BY pid, program, urutan, level, nama HAVING count(*) FILTER (WHERE per = 'ini') > 0 ORDER BY pid, urutan, level, nama`;
  type Rata = { program: string; level: string; nama: string; siswa: number; ini: number; tahun_lalu: number | null; sebelumnya: number | null };
  const nilai = db.query<Rata>(banding(
    `SELECT p.id AS pid, p.name AS program, l.urutan, l.nama AS level, k.nama, n.siswa_id, n.nilai, ${PERIODE('n.bulan')} AS per
       FROM nilai_bulanan n JOIN komponen_nilai k ON k.id = n.komponen_id JOIN levels l ON l.id = k.level_id JOIN programs p ON p.id = l.program_id
      WHERE n.bulan >= ${AWAL} - interval '1 year' ${b2 ? `AND ${b2}` : ''}`), a2);
  // ujian untuk semua level dihitung ke level siswanya
  const ujian = db.query<Rata>(banding(
    `SELECT p.id AS pid, p.name AS program, l.urutan, l.nama AS level, CASE u.jenis WHEN 'tryout' THEN 'Try out' ELSE 'Ujian' END AS nama, x.siswa_id, x.nilai, ${PERIODE('u.tanggal')} AS per
       FROM ujian_peserta x JOIN ujian u ON u.id = x.ujian_id JOIN programs p ON p.id = u.program_id
       JOIN levels l ON l.id = coalesce(u.level_id, (SELECT e.level_id FROM enrollment e WHERE e.siswa_id = x.siswa_id AND e.program_id = u.program_id ORDER BY (e.status = 'active') DESC, e.mulai DESC LIMIT 1))
      WHERE x.nilai IS NOT NULL AND u.tanggal >= ${AWAL} - interval '1 year' AND u.tanggal <= ${WIB} ${b3 ? `AND ${b3}` : ''}`), a3);

  const [rows, absen, rNilai, rUjian] = await Promise.all([bayar, siswaSeringAbsen(db, { berturut: angka.absen_beruntun, kali: null }, (args) => batasEnrollment(auth, scopes, args)), nilai, ujian]);
  const jumlah = (x: Record<string, number>, k: string): Hitung => ({ belum: x[`${k}_belum`]!, dari: x[`${k}_dari`]! });
  const semua = [...rNilai, ...rUjian];
  const rata: BandingNilai[] = semua.flatMap((x) => {
    const dasar = x.tahun_lalu !== null ? 'tahun_lalu' as const : x.sebelumnya !== null ? 'sebelumnya' as const : null;
    if (!dasar) return [];
    const selisih = Math.round((x.ini - x[dasar]!) * 10) / 10;
    return [{ program: x.program, level: x.level, nama: x.nama, ini: x.ini, siswa: x.siswa, banding: x[dasar]!, dasar, selisih, turun: selisih <= -angka.nilai_turun }];
  });
  return {
    belum_bayar: rows.map((x): BelumBayar => ({ program: x.program, level: x.level, course_fee: jumlah(x, 'course_fee'), buku: jumlah(x, 'buku'), ujian: jumlah(x, 'ujian') })),
    absen: { batas: angka.absen_beruntun, items: absen.map(({ nama, no_induk, program, level, berturut, terakhir }) => ({ nama, no_induk, program, level, berturut, terakhir })) },
    nilai: { batas: angka.nilai_turun, turun: rata.filter((x) => x.turun).sort((x, y) => x.selisih - y.selisih), dibandingkan: rata.length, tanpa_pembanding: semua.length - rata.length },
  };
}
