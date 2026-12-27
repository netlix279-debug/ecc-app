import { BULAN_TIPE, jenisTarifUntuk, PRIVAT, PRIVAT_PERTEMUAN, PRIVAT_SISA_INGAT, TIPE_LABEL, type MetodeBayar, type TipeBayar, type TipeDaftar } from '@ecc/shared';
import { z } from 'zod';
import { audit } from '../../core/audit';
import type { Db } from '../../core/db';
import { AppError, conflict, invalid } from '../../core/errors';
import { bulanCuti, hitungLewat, tambahBulan } from '../cuti/tagihan';

/** Cara bayar yang bisa dipilih saat mendaftar, termasuk paket privat. */
export type TarifTipe = TipeDaftar;
export { BULAN_TIPE as BULAN, TIPE_LABEL };
const BULAN_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const bulanLabel = (iso: string) => `${BULAN_ID[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

/** Status turunan: batal > lunas > sebagian > belum_bayar. Dipakai sebagai subquery `t`. */
/** Tagihan lama tersimpan dengan awalan "Course fee"; dibaca sebagai "Biaya kursus" supaya istilahnya sama di semua halaman. */
const tagihanSql = (dibayar: string) => `SELECT t.id, t.nomor, t.siswa_id, t.jenis, t.enrollment_id, t.buku_id, t.ujian_id, t.qty, t.periode_mulai::text AS periode_mulai, t.periode_bulan, t.pertemuan,
    regexp_replace(t.deskripsi, '^Course fee', 'Biaya kursus') AS deskripsi, t.jumlah_kotor::float8 AS jumlah_kotor, t.diskon::float8 AS diskon, t.diskon_alasan, t.jumlah::float8 AS jumlah, t.jatuh_tempo::text AS jatuh_tempo,
    t.batal, t.batal_alasan, t.created_at,
    COALESCE(t.program_id, et.program_id, bt.program_id, ut.program_id)::int AS program_id,
    COALESCE(p.total, 0)::float8 AS dibayar, (t.jumlah - COALESCE(p.total, 0))::float8 AS sisa,
    CASE WHEN t.batal THEN 'batal' WHEN COALESCE(p.total, 0) >= t.jumlah THEN 'lunas' WHEN COALESCE(p.total, 0) > 0 THEN 'sebagian' ELSE 'belum_bayar' END AS status,
    s.nama AS siswa_nama, s.no_induk, s.user_id AS siswa_user_id
  FROM tagihan t JOIN siswa s ON s.id = t.siswa_id
  LEFT JOIN enrollment et ON et.id = t.enrollment_id LEFT JOIN buku bt ON bt.id = t.buku_id LEFT JOIN ujian ut ON ut.id = t.ujian_id
  LEFT JOIN ${dibayar}`;
/** Untuk membaca banyak tagihan sekaligus: semua pembayaran dijumlah satu kali. */
export const TAGIHAN_SQL = tagihanSql('(SELECT tagihan_id, sum(jumlah) AS total FROM pembayaran GROUP BY tagihan_id) p ON p.tagihan_id = t.id');
/** Isinya sama dengan TAGIHAN_SQL, untuk beberapa tagihan saja (satu tagihan, satu siswa, satu halaman): hanya pembayaran tagihan itu yang dijumlah. */
export const TAGIHAN_SEDIKIT_SQL = tagihanSql('LATERAL (SELECT sum(b.jumlah) AS total FROM pembayaran b WHERE b.tagihan_id = t.id) p ON true');

/** Mengunci baris tagihan sampai transaksi selesai, supaya dua permintaan bersamaan tidak sama-sama membaca sisa atau status yang lama. */
export const kunciTagihan = (tx: Db, id: string) => tx.query('SELECT 1 FROM tagihan WHERE id = $1 FOR UPDATE', [id]);

/** Kabar bayar dari siswa diputuskan dulu, supaya uang yang sama tidak tercatat dua kali dan kabarnya tidak tertinggal di tagihan yang sudah berubah. Tagihannya sudah dikunci pemanggil. */
export async function tolakBilaAdaKabar(tx: Db, tagihanId: string) {
  const [k] = await tx.query(`SELECT 1 FROM pembayaran_klaim WHERE tagihan_id = $1 AND status = 'pending' LIMIT 1`, [tagihanId]);
  if (k) throw conflict('Ada kabar pembayaran dari siswa yang menunggu diperiksa. Setujui atau tolak dulu di menu Persetujuan.');
}

/** Awal alasan diskon untuk sisa yang ditutup setelah uangnya dikembalikan. Dibaca lagi bila pengembaliannya ternyata salah catat. */
export const SISA_DITUTUP = 'Sisa ditutup';

/**
 * Satu baris per pembayaran. Nomor kwitansi mengikuti urutan pencatatan, bukan tanggal bayar, supaya kwitansi yang sudah dicetak
 * tidak berganti nomor saat pembayaran bertanggal lebih lama dicatat belakangan. `sisa_setelah` = sisa tagihan sesudah pembayaran itu.
 * Baris berjumlah negatif adalah koreksi (`jenis_koreksi`), bukan kwitansi. `dibatalkan` = kwitansi ini salah catat dan sudah dibalik.
 * `pemulihan` = baris yang membatalkan uang kembali yang salah catat: menambah uang tercatat, tetapi bukan pembayaran baru, jadi tidak punya kwitansi.
 */
export const KWITANSI_SQL = `SELECT x.*, x.nomor_tagihan || '-' || x.urut AS nomor, (x.total - x.kumulatif)::float8 AS sisa_setelah FROM (
    SELECT p.id, p.tagihan_id, p.jumlah::float8 AS jumlah, p.metode, p.tanggal::text AS tanggal, p.catatan, p.created_at, u.name AS dicatat_oleh, t.nomor AS nomor_tagihan, t.jumlah AS total,
           p.tanggal_buku::text AS tanggal_buku, k.jenis AS jenis_koreksi, EXISTS (SELECT 1 FROM pembayaran b JOIN koreksi_kas kb ON kb.id = b.koreksi_id WHERE b.membalik = p.id AND kb.jenis = 'salah_catat')
             OR (p.jumlah < 0 AND EXISTS (SELECT 1 FROM koreksi_kas kx WHERE kx.pembayaran_id = p.id AND kx.jenis = 'salah_catat' AND kx.status = 'approved')) AS dibatalkan,
           EXISTS (SELECT 1 FROM koreksi_kas kt WHERE kt.pembayaran_id = p.id AND kt.status = 'pending') AS menunggu_koreksi,
           p.jumlah > 0 AND EXISTS (SELECT 1 FROM pembayaran pa WHERE pa.id = k.pembayaran_id AND pa.jumlah < 0) AS pemulihan,
           (row_number() OVER w)::int AS urut, sum(p.jumlah) OVER w AS kumulatif
      FROM pembayaran p JOIN tagihan t ON t.id = p.tagihan_id LEFT JOIN users u ON u.id = p.dicatat_oleh LEFT JOIN koreksi_kas k ON k.id = p.koreksi_id
    WINDOW w AS (PARTITION BY p.tagihan_id ORDER BY p.created_at, p.id ROWS UNBOUNDED PRECEDING)) x`;

export async function nextNomor(db: Db) {
  const [r] = await db.query<{ n: string; y: string }>(`SELECT nextval('tagihan_no_seq')::text AS n, to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY') AS y`);
  return `INV-${r!.y}-${r!.n.padStart(6, '0')}`;
}

/** Harga total satu cara bayar: harga per bulan menurut lamanya, dikali jumlah bulannya. Tarif level spesifik didahulukan, lalu tarif umum program (level kosong). Privat: harga satu paket. */
export async function findTarif(db: Db, programId: number, levelId: string, tipe: TipeDaftar): Promise<number | null> {
  const [t] = await db.query<{ harga: number }>(
    `SELECT harga::float8 AS harga FROM tarif WHERE program_id = $1 AND tipe = $3 AND (level_id = $2 OR level_id IS NULL) ORDER BY level_id NULLS LAST LIMIT 1`, [programId, levelId, tipe === PRIVAT ? PRIVAT : jenisTarifUntuk(tipe)]);
  return t ? t.harga * (tipe === PRIVAT ? 1 : BULAN_TIPE[tipe]) : null;
}

/** Enrollment `e` masih memakai pertemuan gratis, jadi biaya kursusnya belum ditagih. */
export const masihGratis = (e: string) => `(${e}.pertemuan_gratis IS NOT NULL AND ${e}.berbayar_sejak IS NULL)`;
/** Pertemuan yang sudah dihadiri siswa di program enrollment `e` sejak mulai. Izin, sakit, dan alpa tidak mengurangi jatah. */
export const hadirSejakMulai = (e: string) => `(SELECT count(*)::int FROM absensi ab JOIN jadwal ja ON ja.id = ab.jadwal_id WHERE ab.siswa_id = ${e}.siswa_id AND ja.program_id = ${e}.program_id AND ab.status = 'hadir' AND ab.tanggal >= ${e}.mulai)`;

/** Pertemuan privat yang sudah dibeli enrollment `e`, termasuk paket yang belum lunas (tagihannya ditagih seperti biasa). */
export const privatDibeli = (e: string) => `(SELECT coalesce(sum(tp.pertemuan), 0)::int FROM tagihan tp WHERE tp.enrollment_id = ${e}.id AND NOT tp.batal)`;
/** Pertemuan privat yang sudah dihadiri. Izin, sakit, dan alpa tidak mengurangi paket: pertemuannya dijadwal ulang (keputusan pemilik). */
export const privatTerpakai = (e: string) => `(SELECT count(*)::int FROM absensi ab JOIN jadwal ja ON ja.id = ab.jadwal_id WHERE ab.siswa_id = ${e}.siswa_id AND ja.program_id = ${e}.program_id AND ja.privat AND ab.status = 'hadir' AND ab.tanggal >= ${e}.mulai)`;
/** Bisa negatif bila siswa tetap masuk setelah paketnya habis; kelebihannya terpotong dari paket berikutnya. */
export const privatSisa = (e: string) => `(${privatDibeli(e)} - ${privatTerpakai(e)})`;
/** Saatnya membeli paket berikutnya. Hilang begitu tagihan paket berikutnya dibuat. */
export const privatHampirHabis = (e: string) => `(${e}.privat AND ${privatSisa(e)} <= ${PRIVAT_SISA_INGAT})`;

/**
 * Jatah pertemuan gratis di `levelId`: ada bila siswa juga ikut level yang mendapatkannya (`levelLain`) di program lain.
 * Satu siswa hanya mendapatkannya sekali. null = tidak ada jatah.
 */
export async function jatahGratis(db: Db, levelId: string, levelLain: string[], siswaId?: string): Promise<number | null> {
  const [r] = await db.query<{ n: number }>(
    `SELECT l.pertemuan_gratis AS n FROM levels l WHERE l.id = $1 AND l.pertemuan_gratis > 0
        AND EXISTS (SELECT 1 FROM levels a WHERE a.id = ANY($2::uuid[]) AND a.dapat_coding AND a.program_id <> l.program_id)
        AND NOT EXISTS (SELECT 1 FROM enrollment e WHERE e.siswa_id = $3::uuid AND e.program_id = l.program_id)`, [levelId, levelLain, siswaId ?? null]);
  return r?.n ?? null;
}

/** Tanggal daftar siswa (WIB): saat formulir pendaftaran masuk, atau saat data siswa dibuat bila tanpa pendaftaran. */
export async function tanggalDaftar(db: Db, siswaId: string): Promise<string> {
  const [r] = await db.query<{ d: string }>(
    `SELECT (COALESCE((SELECT min(r.created_at) FROM registrasi r WHERE r.siswa_id = s.id), s.created_at) AT TIME ZONE 'Asia/Jakarta')::date::text AS d FROM siswa s WHERE s.id = $1`, [siswaId]);
  return r?.d ?? todayJakarta();
}
const plusHari = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
/** Tagihan yang jadwal jatuh temponya sudah lewat saat dibuat diberi waktu 7 hari, supaya tidak langsung terlambat. */
export const jatuhTempoWajar = (rencana: string, hariIni = todayJakarta()) => (rencana >= hariIni ? rencana : plusHari(hariIni, 7));

const addMonths = (iso: string, n: number) => {
  const d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 10);
};

export interface Enr { id: string; siswa_id: string; program_id: number; level_id: string; gratis: boolean; program: string; level: string; privat?: boolean }

/** Bulan tagihan paling jauh, supaya salah ketik tahun tidak membuat tagihan untuk semua siswa. */
const MAKS_BULAN_KE_DEPAN = 12;
function cekBulanTagihan(start: string) {
  const batas = tambahBulan(todayJakarta(), MAKS_BULAN_KE_DEPAN);
  if (start > batas) throw invalid(`Bulan tagihan paling jauh ${bulanLabel(batas)}.`, 'periode');
}

/** Membuat tagihan course fee untuk satu enrollment. Menolak periode yang sudah tertagih. `diskon` = diskon tagihan yang digantikan, dipakai apa adanya. Panggil di dalam transaksi. */
export async function createCourseFee(db: Db, o: { enrollment: Enr; tipe: TipeBayar; periode: string; actor: string | null; skipIfCovered?: boolean; lewatiSebelumDaftar?: boolean; diskon?: { jumlah: number; alasan: string | null } }): Promise<string | null> {
  const bulan = BULAN_TIPE[o.tipe];
  const start = `${o.periode.slice(0, 7)}-01`;
  cekBulanTagihan(start);
  const daftar = await tanggalDaftar(db, o.enrollment.siswa_id);
  if (start.slice(0, 7) < daftar.slice(0, 7)) {
    if (o.lewatiSebelumDaftar) return null;
    throw invalid(`Bulan tagihan tidak boleh sebelum siswa mendaftar (${bulanLabel(daftar)}).`, 'periode');
  }
  // dikunci agar permintaan bersamaan (klik dua kali, dua staf) tidak membuat tagihan bulan yang sama dua kali
  const [kunci] = await db.query<{ gratis: boolean; privat: boolean }>(`SELECT ${masihGratis('e')} AS gratis, e.privat FROM enrollment e WHERE id = $1 FOR UPDATE`, [o.enrollment.id]);
  if (kunci?.privat) {
    if (o.skipIfCovered) return null;
    throw conflict('Siswa ini ikut kelas privat, jadi ditagih per paket 8 pertemuan, bukan per bulan.', 'tipe');
  }
  if (kunci?.gratis) {
    if (o.skipIfCovered) return null;
    throw conflict('Siswa masih memakai pertemuan gratis di program ini. Pilih "Lanjut berbayar" di Biaya siswa lebih dulu.', 'enrollment_id');
  }
  const cuti = await bulanCuti(db, o.enrollment.siswa_id);
  if (cuti.has(start)) {
    if (o.skipIfCovered) return null;
    throw conflict(`Siswa cuti pada ${bulanLabel(start)}, jadi bulan itu tidak ditagihkan.`, 'periode');
  }
  // paket yang melewati bulan cuti berlaku lebih lama sebanyak bulan cutinya
  const lewat = hitungLewat(start, bulan, cuti);
  const end = addMonths(start, bulan + lewat.length);
  const [dup] = await db.query(
    `SELECT 1 FROM tagihan WHERE enrollment_id = $1 AND jenis = 'course_fee' AND NOT batal
       AND periode_mulai < $3::date AND ($2::date) < (periode_mulai + make_interval(months => periode_bulan + cardinality(bulan_dilewati)))::date LIMIT 1`, [o.enrollment.id, start, end]);
  if (dup) {
    if (o.skipIfCovered) return null;
    throw conflict('Periode ini sudah tertagih (atau tercakup paket) untuk program tersebut.', 'periode');
  }
  const harga = await findTarif(db, o.enrollment.program_id, o.enrollment.level_id, o.tipe);
  if (harga === null) {
    if (o.skipIfCovered) return null;
    throw invalid(`Tarif ${TIPE_LABEL[o.tipe]} untuk ${o.enrollment.program} ${o.enrollment.level} belum diatur.`, 'tipe');
  }
  const [dk] = await db.query<{ d: number; a: string | null }>(`SELECT diskon_cf::float8 AS d, diskon_cf_alasan AS a FROM enrollment WHERE id = $1`, [o.enrollment.id]);
  const isi = isiCourseFee(o.enrollment, o.tipe, start, harga, dk?.d ?? 0, dk?.a ?? null);
  if (o.diskon && !o.enrollment.gratis) { isi.diskon = Math.min(harga, o.diskon.jumlah); isi.diskon_alasan = isi.diskon > 0 ? o.diskon.alasan : null; }
  const catatan = lewat.length ? ` [berlaku s.d. ${bulanLabel(addMonths(end, -1))} karena cuti]` : '';
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO tagihan (nomor, siswa_id, jenis, enrollment_id, periode_mulai, periode_bulan, deskripsi, jumlah_kotor, diskon, diskon_alasan, jumlah, jatuh_tempo, created_by, bulan_dilewati)
     VALUES ($1,$2,'course_fee',$3,$4::date,$5,$6,$7::bigint,$8::bigint,$9,$7::bigint-$8::bigint,$11::date,$10,$12::date[]) RETURNING id`,
    [await nextNomor(db), o.enrollment.siswa_id, o.enrollment.id, start, bulan, isi.deskripsi + catatan, harga, isi.diskon, isi.diskon_alasan, o.actor, isi.jatuh_tempo, lewat]);
  return row!.id;
}

export const levelPrivat = async (db: Db, levelId: string) => !!(await db.query('SELECT 1 FROM levels WHERE id = $1 AND privat', [levelId])).length;
/** Kelas privat hanya untuk level sebenarnya yang tarif privatnya sudah ada. */
export async function cekTarifPrivat(db: Db, programId: number, levelId: string) {
  const [l] = await db.query<{ nama: string }>('SELECT nama FROM levels WHERE id = $1', [levelId]);
  if (!l || isPlacement(l.nama)) throw invalid('Tetapkan levelnya dulu sebelum memilih kelas privat.', 'level_id');
  if ((await findTarif(db, programId, levelId, PRIVAT)) === null) throw invalid(`Tarif privat untuk level ${l.nama} belum diatur.`, 'level_id');
}

/**
 * Membuat tagihan satu paket privat. Paket berikutnya boleh dibeli lebih awal, tetapi hanya setelah paket sebelumnya lunas,
 * jadi klik dua kali tidak menagih dua kali. Panggil di dalam transaksi.
 */
export async function createPaketPrivat(db: Db, o: { enrollment: Enr; actor: string | null }): Promise<string> {
  const e = o.enrollment;
  const [k] = await db.query<{ privat: boolean; level: boolean }>('SELECT e.privat, l.privat AS level FROM enrollment e JOIN levels l ON l.id = e.level_id WHERE e.id = $1 FOR UPDATE OF e', [e.id]);
  if (!k?.privat) throw conflict('Siswa ini ikut kelas biasa. Ubah dulu levelnya menjadi level privat.', 'tipe');
  const [paket] = await db.query<{ belum: boolean; sisa: number }>(
    `SELECT EXISTS (SELECT 1 FROM (${TAGIHAN_SQL}) t WHERE t.enrollment_id = e.id AND t.pertemuan IS NOT NULL AND NOT t.batal AND t.sisa > 0) AS belum, ${privatSisa('e')} AS sisa FROM enrollment e WHERE e.id = $1`, [e.id]);
  if (paket!.belum) throw conflict('Paket privat sebelumnya belum lunas. Lunasi atau batalkan tagihannya lebih dulu.', 'tipe');
  if (e.gratis && paket!.sisa > PRIVAT_SISA_INGAT) throw conflict(`Paket gratis siswa ini masih tersisa ${paket!.sisa} pertemuan.`, 'tipe');
  const harga = await findTarif(db, e.program_id, e.level_id, PRIVAT);
  if (harga === null) throw invalid(`Tarif privat untuk ${e.program} ${e.level} belum diatur.`, 'tipe');
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO tagihan (nomor, siswa_id, jenis, enrollment_id, pertemuan, deskripsi, jumlah_kotor, diskon, diskon_alasan, jumlah, jatuh_tempo, created_by)
     VALUES ($1,$2,'course_fee',$3,$4,$5,$6::bigint,$7::bigint,$8,$6::bigint-$7::bigint,(now() AT TIME ZONE 'Asia/Jakarta')::date + 7,$9) RETURNING id`,
    [await nextNomor(db), e.siswa_id, e.id, PRIVAT_PERTEMUAN, `${k.level ? '' : 'Kelas privat '}${e.program} ${e.level}, ${PRIVAT_PERTEMUAN} pertemuan`, harga, e.gratis ? harga : 0, e.gratis ? 'Gratis program' : null, o.actor]);
  return row!.id;
}

/** Aturan diskon, keterangan, dan jatuh tempo satu tagihan course fee; dipakai pembuatan satuan dan massal. */
function isiCourseFee(e: Pick<Enr, 'gratis' | 'program' | 'level'>, tipe: TipeBayar, start: string, harga: number, diskonCf: number, diskonAlasan: string | null) {
  const bulan = BULAN_TIPE[tipe];
  // harga paket sudah termasuk diskon, jadi diskon per siswa hanya memotong tagihan bulanan
  const diskon = e.gratis ? harga : bulan > 1 ? 0 : Math.min(harga, diskonCf);
  const label = bulan === 1 ? bulanLabel(start) : `${bulanLabel(start)} s.d. ${bulanLabel(addMonths(start, bulan - 1))}`;
  return {
    diskon, diskon_alasan: e.gratis ? 'Gratis program' : diskon > 0 ? (diskonAlasan ?? 'Diskon biaya kursus') : null,
    deskripsi: `Biaya kursus ${e.program} ${e.level}, ${label}${bulan > 1 ? ` (${TIPE_LABEL[tipe]})` : ''}`, jatuh_tempo: jatuhTempoWajar(plusHari(start, 9)),
  };
}

/**
 * Tagihan bulanan untuk semua enrollment aktif, dengan jumlah perintah database yang tetap berapa pun siswanya. Panggil di dalam transaksi.
 * Dilewati: kelas privat, program yang masih memakai pertemuan gratis, bulan sebelum siswa mendaftar, periode yang sudah tertagih, bulan cuti siswa, tarif yang belum diatur, dan Placement Test.
 * `syarat` (diawali AND, parameternya `args` mulai $1) membatasi enrollment `e` yang boleh ditagih pengguna.
 */
export async function createCourseFeeBulanan(db: Db, o: { periode: string; actor: string | null; syarat?: string; args?: unknown[] }): Promise<{ dibuat: number; dilewati: number }> {
  const start = `${o.periode.slice(0, 7)}-01`;
  cekBulanTagihan(start);
  // dikunci dulu, baru dibaca di perintah berikutnya: tagihan dari permintaan lain yang baru selesai ikut terlihat
  const aktif = await db.query<{ id: string }>(
    `SELECT e.id FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE e.status = 'active' AND s.status = 'active' ${o.syarat ?? ''} ORDER BY e.id FOR UPDATE OF e`, o.args ?? []);
  const rows = await db.query<Enr & { harga: number; diskon_cf: number; diskon_cf_alasan: string | null }>(
    `SELECT * FROM (
       SELECT e.id, e.siswa_id, e.gratis, p.name AS program, l.nama AS level, e.diskon_cf::float8 AS diskon_cf, e.diskon_cf_alasan, s.nama,
              (SELECT t.harga::float8 FROM tarif t WHERE t.program_id = e.program_id AND t.tipe = 'bulanan' AND (t.level_id = e.level_id OR t.level_id IS NULL) ORDER BY t.level_id NULLS LAST LIMIT 1) AS harga
         FROM enrollment e JOIN siswa s ON s.id = e.siswa_id JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
         LEFT JOIN (SELECT siswa_id, min(created_at) AS masuk FROM registrasi GROUP BY siswa_id) r ON r.siswa_id = s.id
        WHERE e.id = ANY($1::uuid[]) AND l.nama <> 'Placement Test' AND NOT e.privat AND NOT (${masihGratis('e')})
          AND date_trunc('month', COALESCE(r.masuk, s.created_at) AT TIME ZONE 'Asia/Jakarta')::date <= $2::date
          AND NOT EXISTS (SELECT 1 FROM tagihan t WHERE t.enrollment_id = e.id AND t.jenis = 'course_fee' AND NOT t.batal
                AND t.periode_mulai < ($2::date + interval '1 month')::date AND $2::date < (t.periode_mulai + make_interval(months => t.periode_bulan + cardinality(t.bulan_dilewati)))::date)
          AND NOT EXISTS (SELECT 1 FROM cuti_siswa c WHERE c.siswa_id = e.siswa_id AND c.status = 'approved'
                AND $2::date >= c.bulan_mulai AND $2::date < (c.bulan_mulai + make_interval(months => c.lama))::date)
     ) x WHERE harga IS NOT NULL ORDER BY nama, id`, [aktif.map((x) => x.id), start]);
  if (rows.length) {
    const baris = rows.map((e, urut) => ({ urut, siswa_id: e.siswa_id, enrollment_id: e.id, harga: e.harga, ...isiCourseFee(e, 'bulanan', start, e.harga, e.diskon_cf, e.diskon_cf_alasan) }));
    await db.query(
      `INSERT INTO tagihan (nomor, siswa_id, jenis, enrollment_id, periode_mulai, periode_bulan, deskripsi, jumlah_kotor, diskon, diskon_alasan, jumlah, jatuh_tempo, created_by)
       SELECT 'INV-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY') || '-' || lpad(n::text, greatest(6, length(n::text)), '0'),
              siswa_id, 'course_fee', enrollment_id, $2::date, 1, deskripsi, harga, diskon, diskon_alasan, harga - diskon, jatuh_tempo, $3
         FROM (SELECT nextval('tagihan_no_seq') AS n, x.* FROM (
                 SELECT * FROM jsonb_to_recordset($1::jsonb) AS b(urut int, siswa_id uuid, enrollment_id uuid, harga bigint, diskon bigint, diskon_alasan text, deskripsi text, jatuh_tempo date) ORDER BY urut) x) y`,
      [JSON.stringify(baris), start, o.actor]);
  }
  return { dibuat: rows.length, dilewati: aktif.length - rows.length };
}

/**
 * Memasang diskon tagihan, mengganti diskon sebelumnya. 'gratis' = sebesar nilai tagihannya. Hak pengguna diperiksa pemanggilnya.
 * Tagihan yang lunas karena dibayar terkunci: menghapus diskonnya akan memunculkan sisa lagi. Tagihan Rp 0 tanpa pembayaran tetap bisa diubah.
 */
export async function aturDiskon(tx: Db, o: { id: string; diskon: number | 'gratis'; alasan: string; actor: string; ip?: string }) {
  await kunciTagihan(tx, o.id);
  const [t] = await tx.query<{ jumlah_kotor: number; dibayar: number; sisa: number; batal: boolean; periode_bulan: number | null; pertemuan: number | null }>(`SELECT t.jumlah_kotor, t.dibayar, t.sisa, t.batal, t.periode_bulan, t.pertemuan FROM (${TAGIHAN_SEDIKIT_SQL}) t WHERE t.id = $1`, [o.id]);
  if (!t) throw new AppError(404, 'NOT_FOUND', 'Tagihan tidak ditemukan.');
  if (t.batal) throw conflict('Tagihan sudah dibatalkan.');
  if (t.dibayar > 0 && t.sisa <= 0) throw conflict('Tagihan sudah lunas, diskonnya tidak bisa diubah. Bila siswa berhak diskon, ajukan Koreksi "uang kembali" dulu.');
  await tolakBilaAdaKabar(tx, o.id);
  const diskon = o.diskon === 'gratis' ? t.jumlah_kotor : o.diskon;
  if (diskon > 0 && !o.alasan) throw invalid('Alasan diskon wajib diisi.', 'alasan');
  if (diskon > 0 && ((t.periode_bulan ?? 1) > 1 || t.pertemuan)) throw conflict('Tagihan paket tidak bisa diberi diskon manual; harga paket sudah termasuk diskon.', 'diskon');
  if (diskon > t.jumlah_kotor) throw invalid('Diskon melebihi nilai tagihan.', 'diskon');
  if (t.jumlah_kotor - diskon < t.dibayar) throw invalid(`Diskon paling banyak Rp ${(t.jumlah_kotor - t.dibayar).toLocaleString('id-ID')}, karena Rp ${t.dibayar.toLocaleString('id-ID')} sudah dibayar.`, 'diskon');
  await tx.query('UPDATE tagihan SET diskon = $2, diskon_alasan = $3, jumlah = jumlah_kotor - $2 WHERE id = $1', [o.id, diskon, diskon > 0 ? o.alasan : null]);
  await audit(tx, { actorId: o.actor, action: 'tagihan_diskon', entity: 'tagihan', entityId: o.id, meta: { diskon, alasan: o.alasan }, ip: o.ip });
}

/** Tagihan ujian/tryout otomatis saat siswa terdaftar sebagai peserta (biaya > 0). Idempotent. */
export async function createUjianTagihanMassal(db: Db, siswaIds: string[], ujianId: string, actor: string | null): Promise<string[]> {
  const [u] = await db.query<{ nama: string; biaya: number; tanggal: string; jenis: string }>(`SELECT nama, biaya::float8 AS biaya, tanggal::text AS tanggal, jenis FROM ujian WHERE id = $1`, [ujianId]);
  if (!u) throw new AppError(404, 'NOT_FOUND', 'Ujian tidak ditemukan.');
  if (u.biaya <= 0 || !siswaIds.length) return [];
  // nomor diambil setelah urut, supaya berurutan sesuai daftar siswanya
  const rows = await db.query<{ id: string }>(
    `INSERT INTO tagihan (nomor, siswa_id, jenis, ujian_id, deskripsi, jumlah_kotor, jumlah, jatuh_tempo, created_by)
     SELECT 'INV-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY') || '-' || lpad(n::text, greatest(6, length(n::text)), '0'), siswa_id, 'ujian', $2, $3, $4, $4, $5::date, $6
       FROM (SELECT nextval('tagihan_no_seq') AS n, x.siswa_id FROM (
               SELECT s.siswa_id FROM unnest($1::uuid[]) WITH ORDINALITY AS s(siswa_id, urut)
                WHERE NOT EXISTS (SELECT 1 FROM tagihan t WHERE t.siswa_id = s.siswa_id AND t.ujian_id = $2 AND NOT t.batal) ORDER BY s.urut) x) y RETURNING id`,
    [siswaIds, ujianId, `${u.jenis === 'tryout' ? 'Try out' : 'Ujian'}: ${u.nama}`, u.biaya, jatuhTempoWajar(u.tanggal), actor]);
  return rows.map((x) => x.id);
}
export const createUjianTagihan = async (db: Db, siswaId: string, ujianId: string, actor: string | null): Promise<string | null> =>
  (await createUjianTagihanMassal(db, [siswaId], ujianId, actor))[0] ?? null;

/** Peserta dikeluarkan: tagihan ujiannya ikut dibatalkan. Ditolak selama masih ada uang siswa di tagihan itu. */
export async function cancelUjianTagihan(tx: Db, siswaId: string, ujianId: string) {
  const rows = await tx.query<{ id: string }>('SELECT id FROM tagihan WHERE siswa_id = $1 AND ujian_id = $2 AND NOT batal ORDER BY id FOR UPDATE', [siswaId, ujianId]);
  for (const { id } of rows) {
    const [p] = await tx.query<{ n: number }>('SELECT COALESCE(sum(jumlah), 0)::float8 AS n FROM pembayaran WHERE tagihan_id = $1', [id]);
    if (p!.n > 0) throw conflict('Peserta ini sudah membayar biaya ujian. Buka tagihannya, ajukan Koreksi untuk mengembalikan uangnya atau memindahkannya ke tagihan lain, baru keluarkan.');
    await tolakBilaAdaKabar(tx, id);
    await tx.query(`UPDATE tagihan SET batal = true, batal_alasan = 'Peserta dikeluarkan dari ujian' WHERE id = $1`, [id]);
  }
}

/** Penanda tagihan yang dibatalkan karena ujiannya dinonaktifkan, supaya bisa dipulihkan saat ujiannya aktif lagi. */
const UJIAN_NONAKTIF = 'Ujian dinonaktifkan';
/**
 * Menyesuaikan tagihan peserta dengan biaya atau status ujian yang baru. Yang sudah dibayar, walau sebagian, tidak pernah berubah.
 * `pilihan` wajib bila ada tagihan yang belum dibayar: 'ikut' = mengikuti ujiannya, 'tetap' = dibiarkan.
 */
export async function sesuaikanTagihanUjian(tx: Db, ujianId: string, lama: { biaya: number; aktif: boolean }, baru: { biaya: number; aktif: boolean }, pilihan?: 'ikut' | 'tetap') {
  if (baru.aktif && !lama.aktif)
    await tx.query(`UPDATE tagihan t SET batal = false, batal_alasan = NULL WHERE t.ujian_id = $1 AND t.batal AND t.batal_alasan = $2 AND EXISTS (SELECT 1 FROM ujian_peserta x WHERE x.ujian_id = $1 AND x.siswa_id = t.siswa_id)
      AND NOT EXISTS (SELECT 1 FROM tagihan y WHERE y.ujian_id = $1 AND y.siswa_id = t.siswa_id AND NOT y.batal)`, [ujianId, UJIAN_NONAKTIF]);
  const tutup = lama.aktif && !baru.aktif, ganti = lama.biaya !== baru.biaya;
  if (!tutup && !ganti) return;
  await tx.query('SELECT 1 FROM tagihan WHERE ujian_id = $1 ORDER BY id FOR UPDATE', [ujianId]);
  const buka = await tx.query<{ id: string; kabar: boolean }>(
    `SELECT t.id, EXISTS (SELECT 1 FROM pembayaran_klaim k WHERE k.tagihan_id = t.id AND k.status = 'pending') AS kabar FROM tagihan t
      WHERE t.ujian_id = $1 AND NOT t.batal AND COALESCE((SELECT sum(p.jumlah) FROM pembayaran p WHERE p.tagihan_id = t.id), 0) = 0`, [ujianId]);
  if (buka.length && !pilihan) throw conflict(`Ada ${buka.length} tagihan peserta yang belum dibayar. Pilih apa yang terjadi pada tagihan itu.`, 'tagihan');
  if (pilihan !== 'ikut') return;
  if (buka.some((x) => x.kabar)) throw conflict('Ada kabar pembayaran dari peserta yang menunggu diperiksa. Setujui atau tolak dulu di menu Persetujuan.', 'tagihan');
  const ids = buka.map((x) => x.id);
  if (tutup || baru.biaya === 0) await tx.query('UPDATE tagihan SET batal = true, batal_alasan = $2 WHERE id = ANY($1::uuid[])', [ids, baru.biaya === 0 ? 'Ujian menjadi gratis untuk semua' : UJIAN_NONAKTIF]);
  // yang digratiskan tetap gratis; diskon lain tidak melebihi biaya barunya
  if (ganti && baru.biaya > 0) await tx.query(
    `UPDATE tagihan SET diskon = d.x, jumlah_kotor = $2::bigint, jumlah = $2::bigint - d.x FROM (SELECT id, CASE WHEN diskon >= jumlah_kotor THEN $2::bigint ELSE least(diskon, $2::bigint) END AS x FROM tagihan) d WHERE d.id = tagihan.id AND tagihan.id = ANY($1::uuid[])`, [ids, baru.biaya]);
}

/** Tagihan biaya kursus untuk bulan sesudah bulan ini yang belum dibayar dan tidak ada kabar bayarnya. `enrollmentId` membatasi satu program. */
export const tagihanMendatang = (db: Db, siswaId: string, enrollmentId: string | null) => db.query<{ id: string; program_id: number; jumlah: number }>(
  `SELECT t.id, e.program_id::int AS program_id, t.jumlah::float8 AS jumlah FROM tagihan t JOIN enrollment e ON e.id = t.enrollment_id
    WHERE t.siswa_id = $1 AND ($2::uuid IS NULL OR t.enrollment_id = $2) AND t.jenis = 'course_fee' AND NOT t.batal AND t.periode_mulai > $3::date
      AND COALESCE((SELECT sum(p.jumlah) FROM pembayaran p WHERE p.tagihan_id = t.id), 0) = 0
      AND NOT EXISTS (SELECT 1 FROM pembayaran_klaim k WHERE k.tagihan_id = t.id AND k.status = 'pending') ORDER BY t.id`, [siswaId, enrollmentId, todayJakarta()]);
export async function batalkanMendatang(tx: Db, siswaId: string, enrollmentId: string | null, alasan: string, actor: string, boleh: (programId: number) => boolean) {
  await tx.query(`SELECT 1 FROM tagihan WHERE siswa_id = $1 AND jenis = 'course_fee' AND NOT batal ORDER BY id FOR UPDATE`, [siswaId]);
  for (const t of (await tagihanMendatang(tx, siswaId, enrollmentId)).filter((x) => boleh(x.program_id))) {
    await tx.query('UPDATE tagihan SET batal = true, batal_alasan = $2 WHERE id = $1', [t.id, alasan]);
    await audit(tx, { actorId: actor, action: 'tagihan_batal', entity: 'tagihan', entityId: t.id, meta: { alasan } });
  }
}

/** Tanggal hari ini di Jakarta (YYYY-MM-DD). */
export const todayJakarta = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());

/** Course fee pertama: lewat tanggal 25 berarti bulan depan, selain itu bulan berjalan. Hasil: YYYY-MM-01. */
export function defaultPeriode(todayIso = todayJakarta()): string {
  const start = `${todayIso.slice(0, 7)}-01`;
  return Number(todayIso.slice(8, 10)) > 25 ? addMonths(start, 1) : start;
}

export const isPlacement = (levelNama: string) => levelNama === 'Placement Test';

export interface BukuRow { id: string; judul: string; harga_jual: number; stok: number }

/** Buku yang bisa ditagihkan untuk program + level: level sama, atau buku program tanpa level. Hanya yang disetujui dan harganya sudah diisi. */
export async function bukuUntuk(db: Db, programId: number, levelId: string): Promise<BukuRow[]> {
  return db.query<BukuRow>(
    `SELECT id, judul, harga_jual::float8 AS harga_jual, stok FROM buku
      WHERE status = 'approved' AND harga_jual IS NOT NULL AND program_id = $1 AND (level_id = $2 OR level_id IS NULL) ORDER BY judul`, [programId, levelId]);
}
/** Judul buku level itu yang harganya belum diisi: diberitahukan di rincian biaya, tetapi belum bisa dipilih. */
export const bukuTanpaHarga = async (db: Db, programId: number, levelId: string) =>
  (await db.query<{ judul: string }>(`SELECT judul FROM buku WHERE status = 'approved' AND harga_jual IS NULL AND program_id = $1 AND (level_id = $2 OR level_id IS NULL) ORDER BY judul`, [programId, levelId])).map((b) => b.judul);

/** Pilihan buku dari staf: hanya buku level itu, dan buku gratis perlu alasan. */
export function periksaPilihanBuku(tersedia: { id: string }[], pilihan: { buku_id: string; pilihan: PilihanBuku }[], alasan?: string): Map<string, PilihanBuku> {
  const m = new Map(pilihan.map((x) => [x.buku_id, x.pilihan]));
  if ([...m.keys()].some((id) => !tersedia.some((b) => b.id === id))) throw invalid('Ada buku yang tidak berlaku untuk level ini.', 'buku');
  if ([...m.values()].includes('gratis') && !alasan) throw invalid('Alasan buku digratiskan wajib diisi.', 'buku_alasan');
  return m;
}

/** Pilihan buku yang dikirim staf saat persetujuan pendaftaran dan saat ganti level. */
export const pilihanBukuSchema = {
  buku: z.array(z.object({ buku_id: z.guid(), pilihan: z.enum(['beli', 'tidak', 'gratis']) })).max(60).optional(),
  buku_alasan: z.string().trim().max(200).optional(),
};

/** beli = ditagihkan, tidak = tidak membeli, gratis = ditagihkan Rp 0 (diskon penuh). */
export type PilihanBuku = 'beli' | 'tidak' | 'gratis';
/** Buku hanya ditagihkan bila dipilih; tanpa pilihan berarti tidak dibeli. */
export const pilihanBuku = (b: { id: string }, m: Map<string, PilihanBuku>): PilihanBuku => m.get(b.id) ?? 'tidak';

/**
 * Tagihan buku (qty 1) dan pengurangan stoknya, termasuk buku gratis karena bukunya tetap diserahkan. `gratis` = alasan buku digratiskan.
 * Idempotent: null bila siswa sudah punya tagihan aktif untuk buku yang sama. 'habis' bila stok kosong; tidak ada yang disimpan.
 */
export async function createBukuTagihan(db: Db, siswaId: string, b: BukuRow, actor: string | null, gratis?: string): Promise<string | 'habis' | null> {
  const [dup] = await db.query(`SELECT 1 FROM tagihan WHERE siswa_id = $1 AND buku_id = $2 AND jenis = 'buku' AND NOT batal LIMIT 1`, [siswaId, b.id]);
  if (dup) return null;
  const [ada] = await db.query('UPDATE buku SET stok = stok - 1 WHERE id = $1 AND stok >= 1 RETURNING id', [b.id]);
  if (!ada) return 'habis';
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO tagihan (nomor, siswa_id, jenis, buku_id, qty, deskripsi, jumlah_kotor, diskon, diskon_alasan, jumlah, jatuh_tempo, created_by)
     VALUES ($1,$2,'buku',$3,1,$4,$5::bigint,$7::bigint,$8,$5::bigint-$7::bigint,(now() AT TIME ZONE 'Asia/Jakarta')::date + 7,$6) RETURNING id`,
    [await nextNomor(db), siswaId, b.id, `Buku: ${b.judul}`, b.harga_jual, actor, gratis ? b.harga_jual : 0, gratis ?? null]);
  return row!.id;
}

/** Penjualan buku oleh staf: boleh lebih dari satu eksemplar dan boleh membeli buku yang sama lagi. Stok langsung berkurang. */
export async function jualBuku(db: Db, siswaId: string, o: { buku_id: string; qty: number }, actor: string | null): Promise<string> {
  const [bk] = await db.query<{ judul: string; harga_jual: number }>(
    `UPDATE buku SET stok = stok - $2 WHERE id = $1 AND status = 'approved' AND harga_jual IS NOT NULL AND stok >= $2 RETURNING judul, harga_jual::float8 AS harga_jual`, [o.buku_id, o.qty]);
  if (!bk) {
    const [ex] = await db.query<{ judul: string; stok: number; status: string; berharga: boolean }>('SELECT judul, stok, status, harga_jual IS NOT NULL AS berharga FROM buku WHERE id = $1', [o.buku_id]);
    if (!ex || ex.status !== 'approved') throw invalid('Buku tidak tersedia.', 'buku_id');
    if (!ex.berharga) throw conflict(`Harga ${ex.judul} belum diisi. Isi harga jualnya di menu Buku lebih dulu.`, 'buku_id');
    throw conflict(`Stok ${ex.judul} tidak cukup (tersisa ${ex.stok}).`, 'qty');
  }
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO tagihan (nomor, siswa_id, jenis, buku_id, qty, deskripsi, jumlah_kotor, jumlah, jatuh_tempo, created_by)
     VALUES ($1,$2,'buku',$3,$4,$5,$6,$6,(now() AT TIME ZONE 'Asia/Jakarta')::date + 7,$7) RETURNING id`,
    [await nextNomor(db), siswaId, o.buku_id, o.qty, `Buku: ${bk.judul}${o.qty > 1 ? ` x${o.qty}` : ''}`, bk.harga_jual * o.qty, actor]);
  return row!.id;
}

export async function createRegistrasiTagihan(db: Db, siswaId: string, biaya: number, actor: string | null): Promise<string> {
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO tagihan (nomor, siswa_id, jenis, deskripsi, jumlah_kotor, jumlah, jatuh_tempo, created_by)
     VALUES ($1,$2,'registrasi','Biaya registrasi',$3::bigint,$3::bigint,(now() AT TIME ZONE 'Asia/Jakarta')::date + 7,$4) RETURNING id`, [await nextNomor(db), siswaId, biaya, actor]);
  return row!.id;
}

/**
 * Membuat tagihan awal untuk satu enrollment: course fee pertama (bulanan, paket, atau paket privat) + buku yang dipilih di `buku`.
 * Level Placement Test tidak ditagih apa pun; tagihannya dibuat setelah level sebenarnya ditetapkan.
 */
export async function billEnrollment(db: Db, e: Enr, o: { periode: string; actor: string | null; tipe?: TarifTipe; buku?: Map<string, PilihanBuku>; alasanGratis?: string; courseFee?: boolean }): Promise<{ ids: string[]; peringatan: string[]; bukuHabis: string[] }> {
  const ids: string[] = [], peringatan: string[] = [], bukuHabis: string[] = [];
  if (isPlacement(e.level)) return { ids, peringatan, bukuHabis };
  if (o.courseFee !== false && e.privat) ids.push(await createPaketPrivat(db, { enrollment: e, actor: o.actor }));
  else if (o.courseFee !== false) {
    const tipe = o.tipe && o.tipe !== PRIVAT ? o.tipe : 'bulanan';
    // paket yang sudah dipilih pendaftar tidak boleh hilang diam-diam: tarif yang belum diatur menjadi galat
    const id = await createCourseFee(db, { enrollment: e, tipe, periode: o.periode, actor: o.actor, skipIfCovered: tipe === 'bulanan' });
    if (id) ids.push(id);
    else if ((await findTarif(db, e.program_id, e.level_id, 'bulanan')) === null) peringatan.push(`Tarif bulanan ${e.program} ${e.level} belum diatur, biaya kursus belum dibuat.`);
  }
  for (const b of await bukuUntuk(db, e.program_id, e.level_id)) {
    const pilihan = pilihanBuku(b, o.buku ?? new Map());
    if (pilihan === 'tidak') continue;
    const id = await createBukuTagihan(db, e.siswa_id, b, o.actor, pilihan === 'gratis' ? o.alasanGratis ?? 'Buku gratis' : undefined);
    if (id === 'habis') bukuHabis.push(b.judul);
    else if (id) ids.push(id);
  }
  return { ids, peringatan, bukuHabis };
}

/** Membagi satu pembayaran ke daftar tagihan berurutan (registrasi, course fee, buku). Mengembalikan sisa yang tidak terpakai. */
export async function alokasiPembayaran(db: Db, ids: string[], jumlah: number, o: { metode: MetodeBayar; catatan: string; actor: string | null }): Promise<number> {
  let sisa = jumlah;
  for (const id of ids) {
    if (sisa <= 0) break;
    const [t] = await db.query<{ jumlah: number }>(`SELECT jumlah::float8 AS jumlah FROM tagihan WHERE id = $1`, [id]);
    const bayar = Math.min(sisa, t!.jumlah);
    if (bayar <= 0) continue;
    await db.query(`INSERT INTO pembayaran (tagihan_id, jumlah, metode, tanggal, catatan, dicatat_oleh) VALUES ($1,$2::bigint,$3,(now() AT TIME ZONE 'Asia/Jakarta')::date,$4,$5)`, [id, bayar, o.metode, o.catatan, o.actor]);
    sisa -= bayar;
  }
  return sisa;
}

/**
 * Ganti level enrollment (naik level, atau penetapan level setelah Placement Test).
 * Buku level baru ditagihkan menurut pilihan staf di `buku`. Course fee ikut dibuat hanya bila enrollment belum pernah punya course fee;
 * setelah itu tagihan bulanan memakai tarif level baru (dikurangi diskon enrollment) lewat generate bulanan.
 */
export async function gantiLevel(db: Db, eid: string, levelId: string, o: { actor: string | null; periode?: string; buku?: Map<string, PilihanBuku>; alasanGratis?: string }): Promise<{ tagihan_baru: number; peringatan: string[] }> {
  const [lama] = await db.query<{ privat: boolean }>('SELECT privat FROM enrollment WHERE id = $1 FOR UPDATE', [eid]);
  // pertemuan gratis hanya untuk level asalnya; tanda privat mengikuti level barunya (trigger di migrasi 036)
  await db.query(`UPDATE enrollment SET level_id = $2, berbayar_sejak = CASE WHEN pertemuan_gratis IS NOT NULL THEN COALESCE(berbayar_sejak, (now() AT TIME ZONE 'Asia/Jakarta')::date) END WHERE id = $1`, [eid, levelId]);
  const [e] = await db.query<Enr>(
    `SELECT e.id, e.siswa_id, e.program_id, e.level_id, e.gratis, e.privat, p.name AS program, l.nama AS level FROM enrollment e
       JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id WHERE e.id = $1`, [eid]);
  // jadwal level lama tidak berlaku lagi; staf memilih jadwal level baru di data siswa
  await db.query('DELETE FROM enrollment_jadwal ej USING jadwal j WHERE j.id = ej.jadwal_id AND ej.enrollment_id = $1 AND j.level_id <> $2', [eid, levelId]);
  if (!e || e.level === 'Placement Test') return { tagihan_baru: 0, peringatan: [] };
  const [ada] = await db.query(`SELECT 1 FROM tagihan WHERE enrollment_id = $1 AND jenis = 'course_fee' AND NOT batal LIMIT 1`, [eid]);
  // baru pindah ke privat: paket pertama ditagih walau dulu sudah pernah membayar bulanan, kecuali paket lamanya masih bersisa
  const mulaiPrivat = !!e.privat && !lama!.privat;
  const [paket] = mulaiPrivat ? await db.query<{ sisa: number }>(`SELECT ${privatSisa('e')} AS sisa FROM enrollment e WHERE e.id = $1`, [eid]) : [];
  const r = await billEnrollment(db, e, { periode: o.periode ? `${o.periode.slice(0, 7)}-01` : defaultPeriode(), actor: o.actor, courseFee: mulaiPrivat ? paket!.sisa <= 0 : !ada, buku: o.buku, alasanGratis: o.alasanGratis });
  return { tagihan_baru: r.ids.length, peringatan: [...r.peringatan, ...r.bukuHabis.map((j) => `Stok buku ${j} habis, bukunya belum ditagihkan. Buat tagihannya setelah stok ada.`)] };
}
