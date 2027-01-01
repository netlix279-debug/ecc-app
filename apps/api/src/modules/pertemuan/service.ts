import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import type { BatasJadwal } from '../../core/scope';
import { pesertaJadwal, sedangCuti } from '../siswa/jadwal';

const WIB = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;

/** Potongan SQL: tanggal `t` jatuh pada libur yang aktif. */
export const libur = (t: string) => `EXISTS (SELECT 1 FROM kegiatan k WHERE k.jenis = 'libur' AND k.aktif AND ${t} BETWEEN k.tanggal_mulai AND k.tanggal_selesai)`;

/**
 * Guru yang sudah mengajar pada tanggal dan jam tertentu: lewat jadwalnya sendiri (kecuali pertemuan itu sedang digantikan atau ditiadakan)
 * atau sebagai guru pengganti di kelas lain. `kecuali` = jadwal yang sedang diatur.
 * `denganCuti` = guru yang cuti, atau yang menguji atau mengawas ujian lain pada jam itu, ikut dianggap tidak bisa.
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
       WHERE $6::boolean AND ($5::uuid IS NULL OR gc.id = $5::uuid)
      UNION SELECT gu.id FROM ujian_petugas up JOIN ujian u ON u.id = up.ujian_id AND u.aktif AND u.tanggal = $1::date AND u.jam_mulai < $3::time AND u.jam_selesai > $2::time JOIN guru gu ON gu.user_id = up.user_id
       WHERE $6::boolean AND up.tugas <> 'soal' AND ($5::uuid IS NULL OR gu.id = $5::uuid)
         AND NOT EXISTS (SELECT 1 FROM jadwal jk WHERE jk.id = $4::uuid AND jk.program_id = u.program_id AND (u.level_id IS NULL OR jk.level_id = u.level_id)
           AND (NOT EXISTS (SELECT 1 FROM ujian_jadwal uk WHERE uk.ujian_id = u.id) OR EXISTS (SELECT 1 FROM ujian_jadwal uk WHERE uk.ujian_id = u.id AND uk.jadwal_id = jk.id)))`,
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

/**
 * Mengunci satu pertemuan sampai transaksinya selesai. Dipakai saat menyimpan absensi dan saat pertemuannya diubah, supaya pertemuan tidak bisa ditiadakan sekaligus terisi absensi.
 * Panggil sebelum mengunci baris jadwal atau guru.
 */
export const kunciPertemuan = (tx: Db, jadwalId: string, tanggal: string) => tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`pertemuan:${jadwalId}:${tanggal}`]);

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
    `SELECT ${COLS} FROM jadwal x JOIN jadwal j ON j.program_id = x.program_id AND j.level_id = x.level_id AND j.guru_id = x.guru_id AND j.privat = x.privat AND j.status = 'approved'
       CROSS JOIN LATERAL generate_series(greatest(j.tanggal_mulai, $2::date)::timestamp, least(j.tanggal_selesai, $2::date + $3::int * 7 - 1)::timestamp, interval '1 day') AS d(tgl) ${JOINS}
      WHERE x.id = $1 AND extract(isodow FROM d.tgl) = j.hari ORDER BY d.tgl, j.jam_mulai`, [jadwalId, dari, minggu]);
}

const tglId = (iso: string) => iso.split('-').reverse().join('/');
const TANPA = '00000000-0000-0000-0000-000000000000';

export interface JadwalUlang { jadwal_id: string; tanggal: string; tanggal_baru: string; jam_mulai: string; jam_selesai: string; guru_id: string; ruang_id: string; alasan: string }
/**
 * Memindah satu pertemuan privat ke tanggal lain, karena pertemuan yang tidak dihadiri tidak hangus (keputusan pemilik).
 * Pertemuan penggantinya adalah baris jadwal untuk satu tanggal, jadi absensi, kalender, cek bentrok, dan honor berjalan seperti kelas lain.
 * Absensi belum diisi: pertemuan lama ditiadakan dan semua siswanya pindah. Absensi sudah diisi: hanya siswa yang tidak hadir yang mendapat pengganti.
 * Panggil di dalam transaksi, setelah hak pengguna atas jadwal dan gurunya diperiksa.
 */
export async function jadwalUlang(tx: Db, o: JadwalUlang, actor: string): Promise<string> {
  await kunciPertemuan(tx, o.jadwal_id, o.tanggal);
  const [j] = await tx.query<{ program_id: number; level_id: string; privat: boolean }>('SELECT program_id, level_id, privat FROM jadwal WHERE id = $1 FOR UPDATE', [o.jadwal_id]);
  const m = await pertemuanDi(tx, o.jadwal_id, o.tanggal);
  if (!j || !m) throw invalid(`Tidak ada pertemuan kelas ini pada ${tglId(o.tanggal)}.`, 'tanggal');
  if (!j.privat) throw conflict('Hanya pertemuan kelas privat yang bisa dijadwal ulang.');
  if (o.jam_selesai <= o.jam_mulai) throw invalid('Jam selesai harus setelah jam mulai.', 'jam_selesai');
  const kini = hariIniWib();
  if (o.tanggal_baru < geserHari(kini, -14)) throw invalid('Tanggal pengganti paling lama 14 hari yang lalu.', 'tanggal_baru');
  if (o.tanggal_baru > geserHari(kini, 180)) throw invalid('Tanggal pengganti paling jauh 6 bulan dari sekarang.', 'tanggal_baru');
  if (o.tanggal_baru === o.tanggal && o.jam_mulai === m.jam_mulai && o.jam_selesai === m.jam_selesai) throw invalid('Pilih tanggal atau jam yang berbeda.', 'tanggal_baru');
  const [ada] = await tx.query<{ tanggal: string }>(`SELECT tanggal_mulai::text AS tanggal FROM jadwal WHERE pengganti_jadwal = $1 AND pengganti_tanggal = $2 AND status = 'approved'`, [o.jadwal_id, o.tanggal]);
  if (ada) throw conflict(`Pertemuan ini sudah dijadwal ulang ke ${tglId(ada.tanggal)}. Batalkan dulu bila ingin memindahkannya lagi.`);
  const [lb] = await tx.query<{ judul: string }>(`SELECT judul FROM kegiatan k WHERE k.jenis = 'libur' AND k.aktif AND $1::date BETWEEN k.tanggal_mulai AND k.tanggal_selesai LIMIT 1`, [o.tanggal_baru]);
  if (lb) throw conflict(`Tanggal ${tglId(o.tanggal_baru)} libur (${lb.judul}).`, 'tanggal_baru');

  const peserta = await tx.query<{ id: string; siswa_id: string; nama: string }>(
    `SELECT e.id, s.id AS siswa_id, s.nama FROM enrollment e JOIN siswa s ON s.id = e.siswa_id LEFT JOIN absensi a ON a.siswa_id = s.id AND a.jadwal_id = $1 AND a.tanggal = $2::date
      WHERE e.program_id = $3 AND e.level_id = $4 AND e.status = 'active' AND s.status = 'active' AND ${pesertaJadwal('$1', '$2')} AND a.status IS DISTINCT FROM 'hadir'`, [o.jadwal_id, o.tanggal, j.program_id, j.level_id]);
  if (!peserta.length) throw conflict(m.ada_absensi ? 'Semua siswa hadir di pertemuan ini, jadi tidak ada yang perlu dijadwal ulang.' : 'Belum ada siswa di pertemuan ini.');

  // bentrok diperiksa untuk tanggal penggantinya saja. Pertemuan lama tidak dihitung bila pindahnya hanya berganti jam di hari yang sama
  const kecuali = o.tanggal_baru === o.tanggal && !m.ada_absensi ? o.jadwal_id : TANPA;
  await tx.query('SELECT 1 FROM guru WHERE id = $1 FOR UPDATE', [o.guru_id]);
  const [ruang] = await tx.query<{ aktif: boolean }>('SELECT aktif FROM ruang WHERE id = $1 FOR UPDATE', [o.ruang_id]);
  if (!ruang?.aktif) throw invalid('Ruang tidak ditemukan atau tidak aktif.', 'ruang_id');
  if ((await guruSibuk(tx, { tanggal: o.tanggal_baru, mulai: o.jam_mulai, selesai: o.jam_selesai, kecuali, denganCuti: true, guruId: o.guru_id })).size)
    throw conflict(`Bentrok: guru ini cuti, mengajar, atau bertugas di ujian pada ${tglId(o.tanggal_baru)} jam ${o.jam_mulai}-${o.jam_selesai}.`, 'guru_id');
  const berjalan = `j.status = 'approved' AND j.id <> $1::uuid AND j.hari = extract(isodow FROM $2::date) AND $2::date BETWEEN j.tanggal_mulai AND j.tanggal_selesai AND j.jam_mulai < $4::time AND j.jam_selesai > $3::time
        AND NOT EXISTS (SELECT 1 FROM pertemuan p WHERE p.jadwal_id = j.id AND p.tanggal = $2::date AND p.guru_pengganti_id IS NULL)`;
  const waktu = [kecuali, o.tanggal_baru, o.jam_mulai, o.jam_selesai];
  const [pakai] = await tx.query(
    `SELECT 1 FROM jadwal j WHERE j.ruang_id = $5 AND ${berjalan} UNION ALL SELECT 1 FROM ujian u WHERE u.ruang_id = $5 AND u.aktif AND u.tanggal = $2::date AND u.jam_mulai < $4::time AND u.jam_selesai > $3::time LIMIT 1`, [...waktu, o.ruang_id]);
  if (pakai) throw conflict(`Bentrok: ruang ini sudah dipakai pada ${tglId(o.tanggal_baru)} jam ${o.jam_mulai}-${o.jam_selesai}.`, 'ruang_id');
  const [siswa] = await tx.query<{ nama: string }>(
    `SELECT s.nama FROM enrollment_jadwal ej JOIN enrollment e ON e.id = ej.enrollment_id AND e.status = 'active' JOIN siswa s ON s.id = e.siswa_id JOIN jadwal j ON j.id = ej.jadwal_id
      WHERE e.siswa_id = ANY($5::uuid[]) AND ${berjalan} LIMIT 1`, [...waktu, peserta.map((p) => p.siswa_id)]);
  if (siswa) throw conflict(`Bentrok: ${siswa.nama} punya kelas lain pada ${tglId(o.tanggal_baru)} jam ${o.jam_mulai}-${o.jam_selesai}.`, 'jam_mulai');

  const [baru] = await tx.query<{ id: string }>(
    `INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status, privat, pengganti_jadwal, pengganti_tanggal, created_by)
     VALUES ($1,$2,$3,$4,extract(isodow FROM $5::date),$6,$7,$5::date,$5::date,'approved',true,$8,$9,$10) RETURNING id`,
    [j.program_id, j.level_id, o.guru_id, o.ruang_id, o.tanggal_baru, o.jam_mulai, o.jam_selesai, o.jadwal_id, o.tanggal, actor]);
  await tx.query('INSERT INTO enrollment_jadwal (enrollment_id, jadwal_id) SELECT x, $2 FROM unnest($1::uuid[]) AS x', [peserta.map((p) => p.id), baru!.id]);
  if (!m.ada_absensi) await tx.query(
    `INSERT INTO pertemuan (jadwal_id, tanggal, guru_pengganti_id, alasan, created_by) VALUES ($1,$2,NULL,$3,$4)
     ON CONFLICT (jadwal_id, tanggal) DO UPDATE SET guru_pengganti_id = NULL, alasan = $3, created_by = $4, updated_at = now()`, [o.jadwal_id, o.tanggal, o.alasan, actor]);
  return baru!.id;
}

/** Membatalkan pertemuan pengganti dari satu pertemuan. false = pertemuan itu tidak sedang dijadwal ulang. */
export async function batalJadwalUlang(tx: Db, jadwalId: string, tanggal: string): Promise<boolean> {
  const [baru] = await tx.query<{ id: string; tanggal: string }>(`SELECT id, tanggal_mulai::text AS tanggal FROM jadwal WHERE pengganti_jadwal = $1 AND pengganti_tanggal = $2 AND status = 'approved'`, [jadwalId, tanggal]);
  if (!baru) return false;
  await kunciPertemuan(tx, baru.id, baru.tanggal);
  const [g] = await tx.query<{ id: string; tanggal: string; terpakai: boolean; pindah: boolean }>(
    `SELECT j.id, j.tanggal_mulai::text AS tanggal, EXISTS (SELECT 1 FROM absensi a WHERE a.jadwal_id = j.id) AS terpakai,
            EXISTS (SELECT 1 FROM jadwal x WHERE x.pengganti_jadwal = j.id AND x.status = 'approved') AS pindah
       FROM jadwal j WHERE j.pengganti_jadwal = $1 AND j.pengganti_tanggal = $2 AND j.status = 'approved' FOR UPDATE`, [jadwalId, tanggal]);
  if (!g) return false;
  if (g.terpakai) throw conflict(`Absensi pertemuan pengganti ${tglId(g.tanggal)} sudah diisi, jadi tidak bisa dibatalkan.`);
  if (g.pindah) throw conflict(`Pertemuan pengganti ${tglId(g.tanggal)} sudah dijadwal ulang lagi. Batalkan yang terakhir dulu.`);
  await tx.query('DELETE FROM enrollment_jadwal WHERE jadwal_id = $1', [g.id]);
  await tx.query(`UPDATE jadwal SET status = 'inactive', updated_at = now() WHERE id = $1`, [g.id]);
  return true;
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
  guru: string; menggantikan: string | null; terisi: boolean; libur: boolean; ditiadakan: boolean;
  /** `siswa` = peserta yang sudah terdaftar pada tanggal itu; `peserta` = termasuk yang datanya baru dimasukkan sesudahnya */
  siswa: number; peserta: number; hadir: number; izin: number; sakit: number; alpa: number;
}
/**
 * Pertemuan antara dua tanggal (tidak melewati hari ini) beserta rekap absensinya, terbaru dulu.
 * `b` = batas kelasnya (lihat batasJadwal): program, level, dan/atau yang diajar guru itu termasuk sebagai pengganti; null = semua kelas.
 * `belumTerisi` = hanya yang absensinya belum disimpan, tanpa libur dan yang ditiadakan. Disaring di database supaya tetap cepat untuk semua kelas dan rentang bertahun-tahun; untuk satu guru lebih cepat tanpa ini.
 */
export async function pertemuanAntara(db: Db, b: BatasJadwal | null, dari: string, sampai: string, belumTerisi = false): Promise<PertemuanAbsensi[]> {
  // Peserta di sini sama dengan pesertaJadwal() di siswa/jadwal.ts, ditulis lain supaya tetap cepat saat datanya banyak. Ubah keduanya bersamaan.
  // aktif.sampai = akhir jadwal terakhir yang dipilih siswa; tanpa_jadwal = belum memilih atau jadwalnya sudah habis, jadi ikut semua jadwal biasa levelnya. Kelas privat hanya diikuti yang memilihnya.
  const absensi = `FROM absensi b WHERE b.jadwal_id = j.id AND b.tanggal = d.tgl::date AND NOT ${sedangCuti('b.siswa_id', 'b.tanggal')}`;
  return db.query<PertemuanAbsensi>(
    `WITH anggota AS MATERIALIZED (
       SELECT e.id, e.siswa_id, e.program_id, e.level_id, e.mulai, e.privat
         FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE e.status = 'active' AND s.status = 'active'
          AND ($4::boolean OR e.level_id IN (SELECT jd.level_id FROM jadwal jd JOIN guru gd ON gd.id = jd.guru_id WHERE jd.program_id = ANY($5::int[]) OR jd.level_id = ANY($6::uuid[]) OR gd.user_id = $1::uuid
              OR EXISTS (SELECT 1 FROM pertemuan px JOIN guru gx ON gx.id = px.guru_pengganti_id WHERE px.jadwal_id = jd.id AND gx.user_id = $1::uuid)))
     ), pilihan AS MATERIALIZED (
       SELECT a.id, a.siswa_id, a.mulai, ej.jadwal_id, jp.status, jp.tanggal_selesai, a.level_id = jp.level_id AS selevel, a.program_id = jp.program_id AS seprogram
         FROM anggota a JOIN enrollment_jadwal ej ON ej.enrollment_id = a.id JOIN jadwal jp ON jp.id = ej.jadwal_id
     ), aktif AS MATERIALIZED (
       SELECT a.*, x.sampai FROM anggota a LEFT JOIN (SELECT id, max(tanggal_selesai) AS sampai FROM pilihan WHERE selevel AND status = 'approved' GROUP BY id) x ON x.id = a.id
     ), pemilih AS MATERIALIZED (
       SELECT jadwal_id, array_agg(siswa_id) AS siswa, array_agg(mulai) AS mulai FROM pilihan WHERE selevel AND seprogram GROUP BY jadwal_id
     ), tanpa_jadwal AS MATERIALIZED (SELECT * FROM aktif WHERE NOT privat AND (sampai IS NULL OR sampai < $3::date))
     SELECT j.id AS jadwal_id, d.tgl::date::text AS tanggal, d.tgl::date = ${WIB} AS hari_ini, left(j.jam_mulai::text, 5) AS jam_mulai, left(j.jam_selesai::text, 5) AS jam_selesai,
            p.name AS program, l.nama || CASE WHEN j.privat AND NOT l.privat THEN ' privat' ELSE '' END AS level, r.kode AS ruang, coalesce(gp.nama, g.nama) AS guru, CASE WHEN gp.id IS NOT NULL THEN g.nama END AS menggantikan,
            ${libur('d.tgl::date')} AS libur, (pt.id IS NOT NULL AND gp.id IS NULL) AS ditiadakan,
            ps.siswa, ps.peserta, a.n > 0 AS terisi, a.hadir, a.izin, a.sakit, a.alpa
       FROM jadwal j JOIN guru g ON g.id = j.guru_id JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id JOIN ruang r ON r.id = j.ruang_id
       CROSS JOIN LATERAL (SELECT d.tgl FROM generate_series(greatest(j.tanggal_mulai, $2::date)::timestamp, least(j.tanggal_selesai, $3::date, ${WIB})::timestamp, interval '1 day') AS d(tgl)
                            WHERE extract(isodow FROM d.tgl) = j.hari ${belumTerisi ? `AND NOT EXISTS (SELECT 1 ${absensi}) AND NOT ${libur('d.tgl::date')}` : ''} OFFSET 0) d -- OFFSET 0: tanggalnya disaring dulu, baru pesertanya dihitung
       LEFT JOIN pertemuan pt ON pt.jadwal_id = j.id AND pt.tanggal = d.tgl::date LEFT JOIN guru gp ON gp.id = pt.guru_pengganti_id
       CROSS JOIN LATERAL (SELECT count(*)::int AS n, count(*) FILTER (WHERE status = 'hadir')::int AS hadir, count(*) FILTER (WHERE status = 'izin')::int AS izin,
                                  count(*) FILTER (WHERE status = 'sakit')::int AS sakit, count(*) FILTER (WHERE status = 'alpa')::int AS alpa
                             ${absensi}) a
       LEFT JOIN pemilih pj ON pj.jadwal_id = j.id
       CROSS JOIN LATERAL (SELECT count(DISTINCT x.siswa_id) FILTER (WHERE d.tgl::date >= x.mulai)::int AS siswa, count(DISTINCT x.siswa_id)::int AS peserta
                             FROM (SELECT * FROM unnest(pj.siswa, pj.mulai) AS u(siswa_id, mulai)
                                   UNION ALL SELECT tj.siswa_id, tj.mulai FROM tanpa_jadwal tj
                                    WHERE NOT j.privat AND tj.program_id = j.program_id AND tj.level_id = j.level_id AND (tj.sampai IS NULL OR tj.sampai < d.tgl::date)) x
                            WHERE NOT ${sedangCuti('x.siswa_id', 'd.tgl')}) ps
      WHERE j.status = 'approved'
        AND ($4::boolean OR j.program_id = ANY($5::int[]) OR j.level_id = ANY($6::uuid[]) OR CASE WHEN gp.id IS NULL THEN g.user_id = $1::uuid ELSE coalesce(gp.user_id = $1::uuid, false) END)
        ${belumTerisi ? `AND (pt.id IS NULL OR gp.id IS NOT NULL)` : ''}
      ORDER BY d.tgl DESC, j.jam_mulai, l.nama, j.id`, [b?.userId ?? null, dari, sampai, !b, b?.program_ids ?? [], b?.level_ids ?? []]);
}

/** Hari ini dan 14 hari terakhir, tanpa libur dan pertemuan yang ditiadakan: daftar kelas yang absensinya perlu diisi. */
export async function pertemuanTerakhir(db: Db, b: BatasJadwal | null): Promise<PertemuanAbsensi[]> {
  const hariIni = hariIniWib();
  return (await pertemuanAntara(db, b, geserHari(hariIni, -14), hariIni)).filter((x) => !x.libur && !x.ditiadakan);
}
/** Pertemuan yang sudah selesai dalam 14 hari terakhir tetapi absensinya belum disimpan. Kelas hari ini baru dihitung setelah jam selesainya. */
export async function absensiBelumDisimpan(db: Db, b: BatasJadwal | null): Promise<number> {
  const jam = new Date(Date.now() + 7 * 36e5).toISOString().slice(11, 16);
  return (await pertemuanTerakhir(db, b)).filter((x) => !x.terisi && x.siswa > 0 && (!x.hari_ini || x.jam_selesai <= jam)).length;
}
export const hariIniWib = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
export const geserHari = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);

export interface TidakMasuk {
  siswa_id: string; nama: string; no_induk: string; program: string; level: string; guru: string; jam_mulai: string; status: string; catatan: string | null;
  /** jumlah pertemuan terakhir berturut-turut tanpa hadir, termasuk yang ini */
  berturut: number;
  /** tanggal tidak masuk dalam 30 hari terakhir, termasuk hari ini */
  tanggal_absen: string[];
}
/** Siswa yang izin, sakit, atau alpa pada satu tanggal. Hitungan berturut-turut dan 30 hari dipisah per program dan hanya memakai absensi yang tercatat. */
export async function siswaTidakMasuk(db: Db, b: BatasJadwal | null, tanggal: string): Promise<TidakMasuk[]> {
  type Baris = Omit<TidakMasuk, 'berturut' | 'tanggal_absen'> & { program_id: number };
  const rows = await db.query<Baris>(
    `SELECT s.id AS siswa_id, s.nama, s.no_induk, p.name AS program, l.nama AS level, coalesce(gp.nama, g.nama) AS guru, left(j.jam_mulai::text, 5) AS jam_mulai, a.status, a.catatan, j.program_id
       FROM absensi a JOIN siswa s ON s.id = a.siswa_id JOIN jadwal j ON j.id = a.jadwal_id JOIN guru g ON g.id = j.guru_id JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id
       LEFT JOIN pertemuan pt ON pt.jadwal_id = j.id AND pt.tanggal = a.tanggal LEFT JOIN guru gp ON gp.id = pt.guru_pengganti_id
      WHERE a.tanggal = $1 AND a.status <> 'hadir' AND NOT ${sedangCuti('a.siswa_id', 'a.tanggal')} AND ($3::boolean OR j.program_id = ANY($4::int[]) OR j.level_id = ANY($5::uuid[]) OR g.user_id = $2::uuid OR gp.user_id = $2::uuid)
      ORDER BY s.nama, j.jam_mulai`, [tanggal, b?.userId ?? null, !b, b?.program_ids ?? [], b?.level_ids ?? []]);
  if (!rows.length) return [];
  const riwayat = await db.query<{ siswa_id: string; program_id: number; tanggal: string; jam_mulai: string; status: string }>(
    `SELECT a.siswa_id, j.program_id, a.tanggal::text AS tanggal, left(j.jam_mulai::text, 5) AS jam_mulai, a.status FROM absensi a JOIN jadwal j ON j.id = a.jadwal_id
      WHERE a.siswa_id = ANY($1::uuid[]) AND a.tanggal BETWEEN $2::date - 365 AND $2::date ORDER BY a.tanggal DESC, j.jam_mulai DESC`, [[...new Set(rows.map((x) => x.siswa_id))], tanggal]);
  const batas = geserHari(tanggal, -29);
  return rows.map(({ program_id, ...x }) => {
    const r = riwayat.filter((y) => y.siswa_id === x.siswa_id && y.program_id === program_id && (y.tanggal < tanggal || y.jam_mulai <= x.jam_mulai));
    const hadir = r.findIndex((y) => y.status === 'hadir');
    return { ...x, berturut: hadir < 0 ? r.length : hadir, tanggal_absen: r.filter((y) => y.status !== 'hadir' && y.tanggal >= batas).map((y) => y.tanggal) };
  });
}

export interface SeringAbsen { siswa_id: string; nama: string; no_induk: string; program: string; level: string; berturut: number; kali: number; terakhir: string }
/**
 * Siswa yang belum masuk lagi setelah `berturut` pertemuan atau lebih, atau yang tidak masuk `kali` tanggal atau lebih dalam 30 hari terakhir.
 * Dihitung per program dari absensi yang tercatat; masa cuti dilewati, dan siswa yang sedang cuti tidak ikut. `syarat` membatasi enrollment `e`.
 */
export async function siswaSeringAbsen(db: Db, o: { berturut: number; kali: number | null }, syarat: (args: unknown[]) => string | null): Promise<SeringAbsen[]> {
  const args: unknown[] = [o.berturut, o.kali];
  const b = syarat(args);
  return db.query<SeringAbsen>(
    `WITH ab AS (
       SELECT a.siswa_id, j.program_id, a.tanggal, a.status, row_number() OVER (PARTITION BY a.siswa_id, j.program_id ORDER BY a.tanggal DESC, j.jam_mulai DESC) AS urut
         FROM absensi a JOIN jadwal j ON j.id = a.jadwal_id WHERE a.tanggal > ${WIB} - 180 AND NOT ${sedangCuti('a.siswa_id', 'a.tanggal')}
     ), hit AS (
       SELECT siswa_id, program_id, coalesce(min(urut) FILTER (WHERE status = 'hadir') - 1, count(*))::int AS berturut,
              count(DISTINCT tanggal) FILTER (WHERE status <> 'hadir' AND tanggal > ${WIB} - 30)::int AS kali, max(tanggal) FILTER (WHERE status <> 'hadir')::text AS terakhir
         FROM ab GROUP BY siswa_id, program_id
     )
     SELECT s.id AS siswa_id, s.nama, s.no_induk, p.name AS program, l.nama AS level, h.berturut, h.kali, h.terakhir
       FROM hit h JOIN enrollment e ON e.siswa_id = h.siswa_id AND e.program_id = h.program_id AND e.status = 'active'
       JOIN siswa s ON s.id = h.siswa_id AND s.status = 'active' JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
      WHERE (h.berturut >= $1::int OR h.kali >= $2::int) AND NOT ${sedangCuti('s.id', WIB)} ${b ? `AND ${b}` : ''}
      ORDER BY h.berturut DESC, h.kali DESC, s.nama LIMIT 200`, args);
}
