import type { Db } from '../../core/db';
import { AppError, conflict, invalid } from '../../core/errors';

export type TarifTipe = 'bulanan' | 'paket4' | 'paket6';
export const BULAN: Record<TarifTipe, number> = { bulanan: 1, paket4: 4, paket6: 6 };
export const TIPE_LABEL: Record<TarifTipe, string> = { bulanan: 'Bulanan', paket4: 'Paket 4 bulan', paket6: 'Paket 6 bulan' };
const BULAN_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const bulanLabel = (iso: string) => `${BULAN_ID[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

/** Status turunan: batal > lunas > sebagian > belum_bayar. Dipakai sebagai subquery `t`. */
export const TAGIHAN_SQL = `SELECT t.id, t.nomor, t.siswa_id, t.jenis, t.enrollment_id, t.buku_id, t.ujian_id, t.qty, t.periode_mulai::text AS periode_mulai, t.periode_bulan,
    t.deskripsi, t.jumlah_kotor::float8 AS jumlah_kotor, t.diskon::float8 AS diskon, t.diskon_alasan, t.jumlah::float8 AS jumlah, t.jatuh_tempo::text AS jatuh_tempo,
    t.batal, t.batal_alasan, t.created_at, COALESCE(p.total, 0)::float8 AS dibayar, (t.jumlah - COALESCE(p.total, 0))::float8 AS sisa,
    CASE WHEN t.batal THEN 'batal' WHEN COALESCE(p.total, 0) >= t.jumlah THEN 'lunas' WHEN COALESCE(p.total, 0) > 0 THEN 'sebagian' ELSE 'belum_bayar' END AS status,
    s.nama AS siswa_nama, s.no_induk, s.user_id AS siswa_user_id
  FROM tagihan t JOIN siswa s ON s.id = t.siswa_id
  LEFT JOIN (SELECT tagihan_id, sum(jumlah) AS total FROM pembayaran GROUP BY tagihan_id) p ON p.tagihan_id = t.id`;

export async function nextNomor(db: Db) {
  const [r] = await db.query<{ n: string; y: string }>(`SELECT nextval('tagihan_no_seq')::text AS n, to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY') AS y`);
  return `INV-${r!.y}-${r!.n.padStart(6, '0')}`;
}

/** Tarif level spesifik didahulukan, lalu tarif umum program (level kosong). */
export async function findTarif(db: Db, programId: number, levelId: string, tipe: TarifTipe): Promise<number | null> {
  const [t] = await db.query<{ harga: number }>(
    `SELECT harga::float8 AS harga FROM tarif WHERE program_id = $1 AND tipe = $3 AND (level_id = $2 OR level_id IS NULL) ORDER BY level_id NULLS LAST LIMIT 1`, [programId, levelId, tipe]);
  return t ? t.harga : null;
}

const addMonths = (iso: string, n: number) => {
  const d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 10);
};

interface Enr { id: string; siswa_id: string; program_id: number; level_id: string; gratis: boolean; program: string; level: string }

/** Membuat tagihan course fee untuk satu enrollment. Menolak periode yang sudah tertagih. */
export async function createCourseFee(db: Db, o: { enrollment: Enr; tipe: TarifTipe; periode: string; actor: string | null; skipIfCovered?: boolean }): Promise<string | null> {
  const bulan = BULAN[o.tipe];
  const start = `${o.periode.slice(0, 7)}-01`, end = addMonths(start, bulan);
  const [dup] = await db.query(
    `SELECT 1 FROM tagihan WHERE enrollment_id = $1 AND jenis = 'course_fee' AND NOT batal
       AND periode_mulai < $3::date AND ($2::date) < (periode_mulai + make_interval(months => periode_bulan))::date LIMIT 1`, [o.enrollment.id, start, end]);
  if (dup) {
    if (o.skipIfCovered) return null;
    throw conflict('Periode ini sudah tertagih (atau tercakup paket) untuk program tersebut.', 'periode');
  }
  const harga = await findTarif(db, o.enrollment.program_id, o.enrollment.level_id, o.tipe);
  if (harga === null) {
    if (o.skipIfCovered) return null;
    throw invalid(`Tarif ${TIPE_LABEL[o.tipe]} untuk ${o.enrollment.program} ${o.enrollment.level} belum diatur.`, 'tipe');
  }
  const kotor = harga;
  const diskon = o.enrollment.gratis ? kotor : 0;
  const nomor = await nextNomor(db);
  const label = bulan === 1 ? bulanLabel(start) : `${bulanLabel(start)} s.d. ${bulanLabel(addMonths(start, bulan - 1))}`;
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO tagihan (nomor, siswa_id, jenis, enrollment_id, periode_mulai, periode_bulan, deskripsi, jumlah_kotor, diskon, diskon_alasan, jumlah, jatuh_tempo, created_by)
     VALUES ($1,$2,'course_fee',$3,$4::date,$5,$6,$7::bigint,$8::bigint,$9,$7::bigint-$8::bigint,$4::date + 9,$10) RETURNING id`,
    [nomor, o.enrollment.siswa_id, o.enrollment.id, start, bulan, `Course fee ${o.enrollment.program} ${o.enrollment.level}, ${label}${bulan > 1 ? ` (${TIPE_LABEL[o.tipe]})` : ''}`,
      kotor, diskon, o.enrollment.gratis ? 'Gratis program' : null, o.actor]);
  return row!.id;
}

/** Tagihan ujian/tryout otomatis saat siswa terdaftar sebagai peserta (biaya > 0). Idempotent. */
export async function createUjianTagihan(db: Db, siswaId: string, ujianId: string, actor: string | null): Promise<string | null> {
  const [u] = await db.query<{ nama: string; biaya: number; tanggal: string; jenis: string }>(`SELECT nama, biaya::float8 AS biaya, tanggal::text AS tanggal, jenis FROM ujian WHERE id = $1`, [ujianId]);
  if (!u) throw new AppError(404, 'NOT_FOUND', 'Ujian tidak ditemukan.');
  if (u.biaya <= 0) return null;
  const [dup] = await db.query(`SELECT 1 FROM tagihan WHERE siswa_id = $1 AND ujian_id = $2 AND NOT batal LIMIT 1`, [siswaId, ujianId]);
  if (dup) return null;
  const nomor = await nextNomor(db);
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO tagihan (nomor, siswa_id, jenis, ujian_id, deskripsi, jumlah_kotor, jumlah, jatuh_tempo, created_by)
     VALUES ($1,$2,'ujian',$3,$4,$5,$5,$6::date,$7) RETURNING id`,
    [nomor, siswaId, ujianId, `${u.jenis === 'tryout' ? 'Try out' : 'Ujian'}: ${u.nama}`, u.biaya, u.tanggal, actor]);
  return row!.id;
}

/** Peserta dikeluarkan: tagihan ujian yang belum dibayar ikut dibatalkan. */
export async function cancelUjianTagihan(db: Db, siswaId: string, ujianId: string) {
  await db.query(
    `UPDATE tagihan SET batal = true, batal_alasan = 'Peserta dikeluarkan dari ujian'
      WHERE siswa_id = $1 AND ujian_id = $2 AND NOT batal AND NOT EXISTS (SELECT 1 FROM pembayaran p WHERE p.tagihan_id = tagihan.id)`, [siswaId, ujianId]);
}
