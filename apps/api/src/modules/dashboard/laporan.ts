import type { Db } from '../../core/db';
import type { AngkaDashboard } from '../alert/angka';
import { PENGELUARAN_BULANAN } from '../kas/service';
import { TAGIHAN_SQL } from '../keuangan/service';
import { pertemuanAntara } from '../pertemuan/service';
import { sedangCuti, terdaftarDiJadwal } from '../siswa/jadwal';
import { AKRUAL_BARIS } from './akrual';

const WIB = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;
const awal = (bulan: string, geser = 0) => { const [y, m] = bulan.split('-').map(Number) as [number, number]; return new Date(Date.UTC(y, m - 1 + geser, 1)).toISOString().slice(0, 10); };
const akhir = (bulan: string) => new Date(Date.parse(awal(bulan, 1)) - 864e5).toISOString().slice(0, 10);
const persen = (x: number, dari: number) => (dari ? Math.round((x / dari) * 1000) / 10 : null);

/** Uang diterima bulan itu menurut cara bayar dan program, umur tunggakan, dan siswa dengan tunggakan terbesar. Tanpa program = biaya registrasi atau tagihan untuk semua program. */
export async function rincianUang(db: Db, bulan: string) {
  const args = [awal(bulan), akhir(bulan)];
  const [per_metode, per_program, umur, tunggakan_teratas] = await Promise.all([
    db.query<{ metode: string; total: number; n: number }>('SELECT metode, sum(jumlah)::float8 AS total, count(*) FILTER (WHERE jumlah > 0)::int AS n FROM pembayaran WHERE tanggal_buku BETWEEN $1::date AND $2::date GROUP BY metode ORDER BY total DESC', args),
    db.query<{ program: string | null; total: number }>(
      `SELECT p.name AS program, sum(b.jumlah)::float8 AS total FROM pembayaran b JOIN (${TAGIHAN_SQL}) t ON t.id = b.tagihan_id LEFT JOIN programs p ON p.id = t.program_id
        WHERE b.tanggal_buku BETWEEN $1::date AND $2::date GROUP BY p.id, p.name ORDER BY p.id NULLS LAST`, args),
    db.query<{ umur: number; total: number; tagihan: number }>(
      `SELECT CASE WHEN h <= 30 THEN 1 WHEN h <= 60 THEN 2 WHEN h <= 90 THEN 3 ELSE 4 END AS umur, sum(sisa)::float8 AS total, count(*)::int AS tagihan
         FROM (SELECT t.sisa, ${WIB} - t.jatuh_tempo::date AS h FROM (${TAGIHAN_SQL}) t WHERE NOT t.batal AND t.sisa > 0 AND t.jatuh_tempo::date < ${WIB}) x GROUP BY 1`),
    db.query<{ nama: string; no_induk: string; total: number; sejak: string }>(
      `SELECT t.siswa_nama AS nama, t.no_induk, sum(t.sisa)::float8 AS total, min(t.jatuh_tempo) AS sejak FROM (${TAGIHAN_SQL}) t
        WHERE NOT t.batal AND t.sisa > 0 AND t.jatuh_tempo::date < ${WIB} GROUP BY t.siswa_id, t.siswa_nama, t.no_induk ORDER BY total DESC, nama LIMIT 8`),
  ]);
  const LABEL = ['1-30 hari', '31-60 hari', '61-90 hari', 'Lebih dari 90 hari'];
  return { per_metode, per_program, umur_tunggakan: LABEL.map((label, i) => ({ label, total: umur.find((x) => x.umur === i + 1)?.total ?? 0, tagihan: umur.find((x) => x.umur === i + 1)?.tagihan ?? 0 })), tunggakan_teratas };
}

/** Siswa berhenti tidak punya kolom tanggal, jadi dibaca dari riwayat perubahan: dinonaktifkan, masa cutinya habis, atau berhenti dari programnya. */
const BERHENTI = `SELECT DISTINCT date_trunc('month', a.created_at AT TIME ZONE 'Asia/Jakarta')::date AS bln, coalesce(e.siswa_id::text, a.entity_id) AS siswa
    FROM audit_logs a LEFT JOIN enrollment e ON a.entity = 'enrollment' AND e.id::text = a.entity_id
   WHERE (a.entity = 'siswa' AND a.action IN ('siswa_inactive', 'cuti_siswa_nonaktif')) OR (a.action = 'enrollment_update' AND a.meta->>'status' = 'berhenti')`;

/** Laporan bulanan untuk keputusan Principal. Keadaan kelas (keterisian) selalu keadaan sekarang; sisanya menurut bulan yang dipilih. */
export async function laporanPrincipal(db: Db, bulan: string, angka: AngkaDashboard) {
  const ini = awal(bulan), lalu = awal(bulan, -1), selesai = akhir(bulan);
  const seriBulan = Array.from({ length: 6 }, (_, i) => awal(bulan, i - 5));
  const [baru, berhenti, [aktif], siswaProgram, uangProgram, kasProgram, tunggakan, hadir, nilai, [tagih], daftar, kelas, [diskon], pertemuan, keluar] = await Promise.all([
    db.query<{ bln: string; n: number }>(`SELECT date_trunc('month', m)::date::text AS bln, count(*)::int AS n FROM (SELECT min(mulai) AS m FROM enrollment GROUP BY siswa_id) x WHERE m BETWEEN $1::date AND $2::date GROUP BY 1`, [seriBulan[0], selesai]),
    db.query<{ bln: string; n: number }>(`SELECT bln::text AS bln, count(*)::int AS n FROM (${BERHENTI}) x WHERE bln BETWEEN $1::date AND $2::date GROUP BY bln`, [seriBulan[0], selesai]),
    db.query<{ aktif: number; cuti: number }>(`SELECT count(*)::int AS aktif, count(*) FILTER (WHERE ${sedangCuti('s.id', WIB)})::int AS cuti FROM siswa s WHERE s.status = 'active'`),
    db.query<{ id: number; program: string; siswa: number; baru: number }>(
      `SELECT p.id, p.name AS program, count(DISTINCT s.id) FILTER (WHERE e.status = 'active' AND s.status = 'active')::int AS siswa, count(DISTINCT e.siswa_id) FILTER (WHERE e.mulai BETWEEN $1::date AND $2::date)::int AS baru
         FROM programs p LEFT JOIN enrollment e ON e.program_id = p.id LEFT JOIN siswa s ON s.id = e.siswa_id GROUP BY p.id, p.name ORDER BY p.id`, [ini, selesai]),
    db.query<{ id: number | null; bln: string; total: number }>(
      `SELECT t.program_id AS id, x.bln::text AS bln, sum(x.amt)::float8 AS total FROM (${AKRUAL_BARIS}) x LEFT JOIN (${TAGIHAN_SQL}) t ON t.id = x.tagihan_id WHERE x.bln IN ($1::date, $2::date) GROUP BY 1, 2`, [ini, lalu]),
    db.query<{ id: number | null; total: number }>(`SELECT t.program_id AS id, sum(b.jumlah)::float8 AS total FROM pembayaran b JOIN (${TAGIHAN_SQL}) t ON t.id = b.tagihan_id WHERE b.tanggal_buku BETWEEN $1::date AND $2::date GROUP BY 1`, [ini, selesai]),
    db.query<{ id: number | null; total: number }>(`SELECT t.program_id AS id, sum(t.sisa)::float8 AS total FROM (${TAGIHAN_SQL}) t WHERE NOT t.batal AND t.sisa > 0 AND t.jatuh_tempo::date < ${WIB} GROUP BY 1`),
    db.query<{ id: number; hadir: number; n: number }>(`SELECT j.program_id AS id, count(*) FILTER (WHERE a.status = 'hadir')::int AS hadir, count(*)::int AS n FROM absensi a JOIN jadwal j ON j.id = a.jadwal_id WHERE a.tanggal BETWEEN $1::date AND $2::date GROUP BY 1`, [ini, selesai]),
    db.query<{ id: number; rata: number }>(`SELECT l.program_id AS id, round(avg(n.nilai), 1)::float8 AS rata FROM nilai n JOIN komponen_nilai k ON k.id = n.komponen_id JOIN levels l ON l.id = k.level_id GROUP BY 1`),
    db.query<{ ditagih: number; dibayar: number }>(`SELECT coalesce(sum(t.jumlah), 0)::float8 AS ditagih, coalesce(sum(t.dibayar), 0)::float8 AS dibayar FROM (${TAGIHAN_SQL}) t WHERE NOT t.batal AND t.jatuh_tempo::date BETWEEN $1::date AND $2::date`, [ini, selesai]),
    db.query<{ bln: string; masuk: number; disetujui: number; ditolak: number; menunggu: number }>(
      `SELECT date_trunc('month', created_at AT TIME ZONE 'Asia/Jakarta')::date::text AS bln, count(*)::int AS masuk, count(*) FILTER (WHERE status = 'approved')::int AS disetujui,
              count(*) FILTER (WHERE status IN ('rejected','cancelled'))::int AS ditolak, count(*) FILTER (WHERE status IN ('pending','needs_revision'))::int AS menunggu
         FROM registrasi WHERE (created_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1::date AND $2::date GROUP BY 1`, [lalu, selesai]),
    db.query<{ jadwal_id: string; program: string; level: string; guru: string; hari: number; jam: string; menit: number; kapasitas: number | null; siswa: number }>(
      `SELECT j.id AS jadwal_id, p.name AS program, l.nama AS level, g.nama AS guru, j.hari, left(j.jam_mulai::text, 5) || '-' || left(j.jam_selesai::text, 5) AS jam, (extract(epoch FROM j.jam_selesai - j.jam_mulai) / 60)::int AS menit,
              -- kelas privat memang berisi 1-2 siswa, jadi tidak dinilai sepi atau penuh
              CASE WHEN NOT j.privat THEN r.kapasitas END AS kapasitas,
              (SELECT count(DISTINCT s.id)::int FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE e.program_id = j.program_id AND e.level_id = j.level_id AND e.status = 'active' AND s.status = 'active' AND ${terdaftarDiJadwal('j.id', WIB)}) AS siswa
         FROM jadwal j JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id JOIN guru g ON g.id = j.guru_id JOIN ruang r ON r.id = j.ruang_id
        WHERE j.status = 'approved' AND j.pengganti_jadwal IS NULL AND ${WIB} BETWEEN j.tanggal_mulai AND j.tanggal_selesai ORDER BY j.hari, j.jam_mulai`),
    db.query<{ total: number; tagihan: number }>(`SELECT coalesce(sum(diskon), 0)::float8 AS total, count(*)::int AS tagihan FROM tagihan WHERE NOT batal AND diskon > 0 AND (created_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1::date AND $2::date`, [ini, selesai]),
    pertemuanAntara(db, null, ini, selesai),
    db.query<{ bln: string; kategori: string; total: number }>(PENGELUARAN_BULANAN, [lalu, selesai]),
  ]);
  const diBulan = <T extends { bln: string }>(rows: T[], b: string) => rows.find((x) => x.bln === b);
  const punya = <T extends { id: number | null }>(rows: T[], id: number | null) => rows.find((x) => x.id === id);
  const baris = (id: number | null) => ({
    pendapatan: Math.round(uangProgram.find((x) => x.id === id && x.bln === ini)?.total ?? 0), pendapatan_lalu: Math.round(uangProgram.find((x) => x.id === id && x.bln === lalu)?.total ?? 0),
    kas: punya(kasProgram, id)?.total ?? 0, tunggakan: punya(tunggakan, id)?.total ?? 0,
  });
  const umum = baris(null);
  const program = [
    ...siswaProgram.map((p) => { const h = punya(hadir, p.id); return { program: p.program as string | null, siswa: p.siswa as number | null, baru: p.baru as number | null, ...baris(p.id), persen_hadir: h ? persen(h.hadir, h.n) : null, rata_nilai: punya(nilai, p.id)?.rata ?? null }; }),
    ...(Object.values(umum).some(Boolean) ? [{ program: null, siswa: null, baru: null, ...umum, persen_hadir: null, rata_nilai: null }] : []),
  ];

  const berkapasitas = kelas.filter((k) => k.kapasitas);
  const tempat = berkapasitas.reduce((n, k) => n + k.kapasitas!, 0), terisi = berkapasitas.reduce((n, k) => n + Math.min(k.siswa, k.kapasitas!), 0);
  const isi = berkapasitas.map((k) => ({ ...k, persen: persen(k.siswa, k.kapasitas!)! })).sort((a, b) => a.persen - b.persen);

  const guru = new Map<string, { guru: string; kelas: number; jam: number; siswa: number; pertemuan: number; digantikan: number; belum_absen: number }>();
  const g = (nama: string) => { if (!guru.has(nama)) guru.set(nama, { guru: nama, kelas: 0, jam: 0, siswa: 0, pertemuan: 0, digantikan: 0, belum_absen: 0 }); return guru.get(nama)!; };
  for (const k of kelas) { const x = g(k.guru); x.kelas++; x.jam += k.menit / 60; x.siswa += k.siswa; }
  for (const p of pertemuan) {
    if (p.menggantikan) g(p.menggantikan).digantikan++;
    if (p.libur || p.ditiadakan) continue;
    const x = g(p.guru); x.pertemuan++;
    if (!p.terisi && p.siswa > 0 && !p.hari_ini) x.belum_absen++;
  }
  const totalKeluar = (bln: string) => keluar.filter((x) => x.bln === bln).reduce((n, x) => n + x.total, 0);
  const kosong = { masuk: 0, disetujui: 0, ditolak: 0, menunggu: 0 };
  const reg = diBulan(daftar, ini);
  const { hadir_min, tagih_min, pendapatan_turun, kelas_sepi, kelas_penuh } = angka;
  return {
    bulan,
    /** batas yang menentukan apa yang menonjol, diatur di Pengaturan */
    batas: { hadir_min, tagih_min, pendapatan_turun, kelas_sepi, kelas_penuh },
    siswa: {
      aktif: aktif!.aktif, cuti: aktif!.cuti, baru: diBulan(baru, ini)?.n ?? 0, baru_lalu: diBulan(baru, lalu)?.n ?? 0, berhenti: diBulan(berhenti, ini)?.n ?? 0, berhenti_lalu: diBulan(berhenti, lalu)?.n ?? 0,
      seri: seriBulan.map((b) => ({ bulan: b.slice(0, 7), baru: diBulan(baru, b)?.n ?? 0, berhenti: diBulan(berhenti, b)?.n ?? 0 })),
    },
    program,
    penagihan: { ditagih: tagih!.ditagih, dibayar: tagih!.dibayar, persen: persen(tagih!.dibayar, tagih!.ditagih) },
    pendaftaran: { ...kosong, ...(reg && { masuk: reg.masuk, disetujui: reg.disetujui, ditolak: reg.ditolak, menunggu: reg.menunggu }), masuk_lalu: diBulan(daftar, lalu)?.masuk ?? 0 },
    kelas: { jumlah: kelas.length, tempat, terisi, persen: persen(terisi, tempat), sepi: isi.filter((k) => k.persen < angka.kelas_sepi).slice(0, 5), penuh: isi.filter((k) => k.persen >= angka.kelas_penuh).reverse().slice(0, 5) },
    keringanan: diskon!,
    pengeluaran: {
      total: totalKeluar(ini), total_lalu: totalKeluar(lalu),
      per_kategori: keluar.filter((x) => x.bln === ini && x.total !== 0).map(({ kategori, total }) => ({ kategori, total })).sort((a, b) => b.total - a.total),
    },
    pertemuan: { terjadwal: pertemuan.filter((p) => !p.libur).length, ditiadakan: pertemuan.filter((p) => !p.libur && p.ditiadakan).length, diganti: pertemuan.filter((p) => p.menggantikan).length },
    guru: [...guru.values()].map((x) => ({ ...x, jam: Math.round(x.jam * 10) / 10 })).sort((a, b) => b.jam - a.jam || a.guru.localeCompare(b.guru)),
  };
}
