import { BARIS_THR, can, HARI_RAYA, isApprover, MAKS_POTONGAN_PERSEN, ROLE_LABEL, type HariRaya, type JenisBarisThr, type Role } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { offsetOf, paged, pageQuery } from '../../core/paging';
import { authorize, type AuthContext } from '../../core/rbac';
import { hariIni, tanggalId } from '../../core/validators';
import { rp } from '../kas/service';
import { geserHari } from '../pertemuan/service';
import { rekeningBerubah } from './berubah';
import { lewatBatas, tarifPada, type Tarif } from './service';

export interface Thr { id: string; hari_raya: HariRaya; tanggal: string; status: 'disiapkan' | 'diajukan' | 'disetujui'; diajukan_oleh: string | null; umum_at: string | null; principal_at: string | null }
export interface SlipThr {
  id: string; thr_id: string; pegawai_id: string; nama: string; jabatan: string; bank: string | null; no_rekening: string | null; atas_nama: string | null; mulai: string; oleh_sa: boolean; ikut: boolean; sebab: string | null;
  masa: number; dasar: 'tetap' | 'rata'; bulan_data: number; upah: number; upah_manual: number | null; ikut_manual: boolean | null; alasan: string | null; jumlah: number; tanda: string | null; tambah: number; kurang: number; bersih: number; saya: boolean;
}
export const namaThr = (t: Pick<Thr, 'hari_raya' | 'tanggal'>) => `THR ${HARI_RAYA[t.hari_raya]} ${t.tanggal.slice(0, 4)}`;
/** THR dibayar paling lambat 7 hari sebelum hari rayanya (Permenaker 6/2016). */
export const tenggatThr = (tanggal: string) => geserHari(tanggal, -7);
/** Satu orang menerima THR sekali setahun. Dua hari raya berjarak kurang dari ini dianggap tahun yang sama; Lebaran berikutnya berjarak sekitar 354 hari. */
const JARAK_SETAHUN = 300;

/** Bulan penuh dari `mulai` sampai `sampai`. Mulai tanggal 31 dianggap genap di akhir bulan yang lebih pendek. */
export function bulanPenuh(mulai: string, sampai: string): number {
  if (sampai < mulai) return 0;
  const [y1, m1, d1] = mulai.split('-').map(Number) as [number, number, number], [y2, m2, d2] = sampai.split('-').map(Number) as [number, number, number];
  const akhir = new Date(Date.UTC(y2, m2, 0)).getUTCDate();
  return (y2 - y1) * 12 + m2 - m1 - (d2 < Math.min(d1, akhir) ? 1 : 0);
}

/** `tambah` sudah termasuk THR-nya sendiri. `saya` = slip milik akun `$2`. */
export const SLIP_THR_SQL = `SELECT s.id, s.thr_id, s.pegawai_id, s.nama, s.jabatan, s.bank, s.no_rekening, s.atas_nama, s.mulai::text AS mulai, s.oleh_sa, s.ikut, s.sebab, s.masa, s.dasar, s.bulan_data, s.upah::float8 AS upah, s.upah_manual::float8 AS upah_manual,
    s.ikut_manual, s.alasan, s.jumlah::float8 AS jumlah, s.tanda, (s.jumlah + b.tambah)::float8 AS tambah, b.kurang::float8 AS kurang, (s.jumlah + b.tambah - b.kurang)::float8 AS bersih, pg.user_id = $2::uuid AS saya
  FROM thr_slip s JOIN payroll_pegawai pg ON pg.id = s.pegawai_id
  CROSS JOIN LATERAL (SELECT coalesce(sum(jumlah) FILTER (WHERE arah = 'tambah'), 0) AS tambah, coalesce(sum(jumlah) FILTER (WHERE arah = 'kurang'), 0) AS kurang FROM thr_baris WHERE slip_id = s.id) b`;

/** Uang yang keluar: diterima pegawai dan pajaknya. Potongan lain tetap di ECC. */
async function totalThr(db: Db, id: string): Promise<number> {
  const [x] = await db.query<{ n: number }>(
    `SELECT (coalesce((SELECT sum(jumlah) FROM thr_slip WHERE thr_id = $1 AND ikut), 0)
      + coalesce((SELECT sum(CASE WHEN b.arah = 'tambah' THEN b.jumlah WHEN b.jenis = 'pajak' THEN 0 ELSE -b.jumlah END) FROM thr_baris b JOIN thr_slip s ON s.id = b.slip_id WHERE s.thr_id = $1 AND s.ikut), 0))::float8 AS n`, [id]);
  return x!.n;
}

async function kunciThr(tx: Db, id: string): Promise<Thr> {
  const [t] = await tx.query<Thr>('SELECT id, hari_raya, tanggal::text AS tanggal, status, diajukan_oleh, umum_at, principal_at FROM thr WHERE id = $1 FOR UPDATE', [id]);
  if (!t) throw new AppError(404, 'NOT_FOUND', 'THR tidak ditemukan.');
  return t;
}
function harusDisiapkan(t: Thr) {
  if (t.status !== 'disiapkan') throw conflict(t.status === 'diajukan' ? 'THR ini sedang menunggu persetujuan, jadi tidak bisa diubah.' : 'Slip yang sudah terbit tidak bisa diubah. Kekurangannya ditambahkan sebagai Tunjangan di payroll bulan berjalan.');
}

/**
 * Menghitung ulang THR yang sedang disiapkan. Pilihan, upah, serta baris yang ditulis HR & Keuangan tetap dipakai.
 * Upah sebulan = gaji pokok + tunjangan tetap; tanpa gaji pokok = rata-rata honor, insentif, dan tunjangan tetap di paling banyak 12 payroll terakhir yang disetujui.
 */
async function hitungThr(tx: Db, t: Thr) {
  harusDisiapkan(t);
  const pegawai = await tx.query<{ id: string; nama: string; jabatan: string | null; roles: Role[]; mulai: string; selesai: string | null; bank: string | null; no_rekening: string | null; atas_nama: string | null; pernah: HariRaya | null; pernah_tanggal: string | null }>(
    `SELECT pg.id, u.name AS nama, pg.jabatan, pg.mulai::text AS mulai, pg.selesai::text AS selesai, pg.bank, pg.no_rekening, pg.atas_nama, x.hari_raya AS pernah, x.tanggal::text AS pernah_tanggal,
            ARRAY(SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id ORDER BY r.id)::text[] AS roles
       FROM payroll_pegawai pg JOIN users u ON u.id = pg.user_id
       LEFT JOIN LATERAL (SELECT y.hari_raya, y.tanggal FROM thr_slip s JOIN thr y ON y.id = s.thr_id WHERE s.pegawai_id = pg.id AND s.ikut AND y.status = 'disetujui' AND abs(y.tanggal - $1::date) < ${JARAK_SETAHUN} ORDER BY y.tanggal DESC LIMIT 1) x ON true
      ORDER BY u.name, pg.id`, [t.tanggal]);
  const tarif = await tx.query<Tarif>('SELECT pegawai_id, jenis, program_id::int AS program_id, nominal::float8 AS nominal, berlaku::text AS berlaku FROM payroll_tarif WHERE berlaku <= $1::date', [t.tanggal]);
  const bulan = (await tx.query<{ bulan: string }>(`SELECT bulan::text AS bulan FROM payroll WHERE status = 'disetujui' AND bulan <= $1::date ORDER BY bulan DESC LIMIT 12`, [t.tanggal])).map((x) => x.bulan);
  const upahBulan = await tx.query<{ pegawai_id: string; bulan: string; jumlah: number }>(
    `SELECT s.pegawai_id, p.bulan::text AS bulan, sum(b.jumlah)::float8 AS jumlah FROM payroll_baris b JOIN payroll_slip s ON s.id = b.slip_id JOIN payroll p ON p.id = s.payroll_id
      WHERE p.bulan = ANY($1::date[]) AND b.otomatis AND b.arah = 'tambah' AND b.jenis IN ('gaji_pokok','tunjangan_tetap','honor','insentif') GROUP BY 1, 2`, [bulan]);
  const lama = await tx.query<{ pegawai_id: string; ikut_manual: boolean | null; upah_manual: number | null; isi: boolean }>(
    `SELECT s.pegawai_id, s.ikut_manual, s.upah_manual::float8 AS upah_manual, s.alasan IS NOT NULL OR EXISTS (SELECT 1 FROM thr_baris b WHERE b.slip_id = s.id) AS isi FROM thr_slip s WHERE s.thr_id = $1`, [t.id]);

  const baris: object[] = [];
  for (const g of pegawai) {
    const l = lama.find((x) => x.pegawai_id === g.id), sampai = g.selesai && g.selesai < t.tanggal ? g.selesai : t.tanggal;
    const berhenti = sampai !== t.tanggal;
    // yang sudah lama berhenti tidak ditampilkan; yang baru berhenti ditampilkan karena bisa jadi masih berhak
    if ((g.mulai > t.tanggal || (berhenti && sampai < geserHari(t.tanggal, -30))) && !l?.isi) continue;
    const masa = bulanPenuh(g.mulai, sampai);
    const sebab = masa < 1 ? 'Belum sebulan bekerja' : g.pernah ? `Sudah menerima ${namaThr({ hari_raya: g.pernah, tanggal: g.pernah_tanggal! })}` : berhenti ? 'Berhenti sebelum hari raya' : null;
    const milik = tarif.filter((x) => x.pegawai_id === g.id), pokok = tarifPada(milik, 'gaji_pokok', t.tanggal) ?? 0;
    const data = bulan.filter((b) => b >= `${g.mulai.slice(0, 7)}-01`), jumlahBulan = upahBulan.filter((x) => x.pegawai_id === g.id && data.includes(x.bulan)).reduce((n, x) => n + x.jumlah, 0);
    const dasar = pokok > 0 ? 'tetap' : 'rata';
    const upah = pokok > 0 ? pokok + (tarifPada(milik, 'tunjangan', t.tanggal) ?? 0) : data.length ? Math.round(jumlahBulan / data.length) : 0;
    const ikut = l?.ikut_manual ?? !sebab, kaliMasa = Math.min(masa, 12), dipakai = l?.upah_manual ?? upah;
    const tanda = [
      dasar === 'tetap' && l?.upah_manual == null && milik.some((x) => x.jenis === 'honor_jam' && x.nominal > 0) && 'Juga mendapat honor mengajar, yang tidak ikut dihitung di sini',
      dasar === 'rata' && l?.upah_manual == null && data.length < kaliMasa && (data.length ? `Rata-ratanya baru dari ${data.length} bulan payroll` : 'Belum ada payroll yang disetujui, jadi upahnya belum diketahui'),
    ].filter(Boolean).join('. ');
    baris.push({
      thr_id: t.id, pegawai_id: g.id, nama: g.nama, jabatan: g.jabatan || g.roles.map((r) => ROLE_LABEL[r]).join(', ') || 'Pegawai', bank: g.bank, no_rekening: g.no_rekening, atas_nama: g.atas_nama, mulai: g.mulai,
      oleh_sa: g.roles.includes('Principal'), ikut, sebab, masa, dasar, bulan_data: dasar === 'rata' ? data.length : 0, upah, jumlah: ikut ? Math.round((dipakai * kaliMasa) / 12) : 0, tanda: ikut && tanda ? tanda : null,
    });
  }
  const KOLOM = 'thr_id uuid, pegawai_id uuid, nama text, jabatan text, bank text, no_rekening text, atas_nama text, mulai date, oleh_sa boolean, ikut boolean, sebab text, masa int, dasar text, bulan_data int, upah bigint, jumlah bigint, tanda text';
  const nama = KOLOM.split(', ').map((x) => x.split(' ')[0]!);
  await tx.query('DELETE FROM thr_slip WHERE thr_id = $1 AND NOT (pegawai_id = ANY($2::uuid[]))', [t.id, baris.map((x) => (x as { pegawai_id: string }).pegawai_id)]);
  if (baris.length) await tx.query(
    `INSERT INTO thr_slip (${nama.join(', ')}) SELECT ${nama.join(', ')} FROM jsonb_to_recordset($1::jsonb) AS x(${KOLOM})
     ON CONFLICT (thr_id, pegawai_id) DO UPDATE SET ${nama.slice(2).map((k) => `${k} = excluded.${k}`).join(', ')}`, [JSON.stringify(baris)]);
}
/** Dipanggil setelah data gaji, tarif, atau payroll berubah, supaya THR yang sedang disiapkan memakai angka terbaru. */
export async function segarkanThr(tx: Db) {
  const [d] = await tx.query<{ id: string }>(`SELECT id FROM thr WHERE status = 'disiapkan'`);
  if (!d) return;
  const t = await kunciThr(tx, d.id);
  if (t.status === 'disiapkan') await hitungThr(tx, t);
}

const LIHAT = `SELECT t.id, t.hari_raya, t.tanggal::text AS tanggal, t.status, t.catatan, t.diajukan_oleh, du.name AS diajukan_nama, t.diajukan_at, uu.name AS umum_nama, t.umum_at, pu.name AS principal_nama, t.principal_at,
    t.pengeluaran_id, x.status AS status_bayar, x.nomor AS nomor_pengeluaran, (SELECT count(*)::int FROM thr_slip s WHERE s.thr_id = t.id AND s.ikut) AS pegawai
  FROM thr t LEFT JOIN users du ON du.id = t.diajukan_oleh LEFT JOIN users uu ON uu.id = t.umum_oleh LEFT JOIN users pu ON pu.id = t.principal_oleh LEFT JOIN pengeluaran x ON x.id = t.pengeluaran_id`;
type Lihat = Thr & { status_bayar: string | null };
const denganNama = <T extends Thr>(t: T) => ({ ...t, nama: namaThr(t), tenggat: tenggatThr(t.tanggal) });
const adaSlip = (sa: boolean) => `EXISTS (SELECT 1 FROM thr_slip s WHERE s.thr_id = t.id AND s.ikut AND s.oleh_sa = ${sa})`;

/** Satu slip THR beserta tambahan dan potongannya. */
export async function muatSlipThr(db: Db, id: string, userId: string) {
  const [s] = await db.query<SlipThr & Pick<Thr, 'hari_raya' | 'tanggal' | 'status'> & { dibayar: string | null }>(
    `SELECT x.*, t.hari_raya, t.tanggal::text AS tanggal, t.status, (SELECT max(b.tanggal) FILTER (WHERE b.jumlah > 0)::text FROM pengeluaran_bayar b WHERE b.pengeluaran_id = t.pengeluaran_id HAVING sum(b.jumlah) > 0) AS dibayar
       FROM (${SLIP_THR_SQL}) x JOIN thr t ON t.id = x.thr_id WHERE x.id = $1`, [id, userId]);
  if (!s) return undefined;
  const baris = await db.query<{ id: string }>('SELECT id, arah, jenis, keterangan, jumlah::float8 AS jumlah FROM thr_baris WHERE slip_id = $1 ORDER BY created_at, id', [id]);
  return { ...s, judul: namaThr(s), baris };
}

/** THR yang menunggu diputuskan akun ini, dan slip THR sendiri yang belum dibaca. */
export async function antreanThr(db: Db, a: AuthContext, memutuskan: boolean) {
  const n = async (sql: string, args: unknown[] = []) => (await db.query<{ n: number }>(sql, args))[0]!.n;
  return {
    putus: !memutuskan ? 0 : a.roles.includes('SA') ? await n(`SELECT count(*)::int AS n FROM thr WHERE status = 'diajukan'`)
      : await n(`SELECT count(*)::int AS n FROM thr t WHERE status = 'diajukan' AND umum_at IS NULL AND diajukan_oleh IS DISTINCT FROM $1::uuid AND ${adaSlip(false)}`, [a.userId]),
    slip: await n(`SELECT count(*)::int AS n FROM thr_slip s JOIN thr t ON t.id = s.thr_id AND t.status = 'disetujui' JOIN payroll_pegawai pg ON pg.id = s.pegawai_id WHERE pg.user_id = $1 AND s.ikut AND s.dilihat_at IS NULL`, [a.userId]),
  };
}

type Catat = (d: Db, req: Request, action: string, entityId: string, meta?: Record<string, unknown>) => Promise<unknown>;
type CatatLihat = (req: Request, action: string, entityId: string, meta: Record<string, unknown>) => Promise<unknown>;
/** THR, di bawah /payroll/thr. Alur dan hak aksesnya sama dengan payroll: HR & Keuangan menyiapkan, Principal menyetujui, THR Principal oleh SA. */
export function thrRoutes(db: Db, catat: Catat, catatLihat: CatatLihat) {
  const r = Router(), idSchema = z.guid();
  const actorOf = (req: Request) => req.auth!;
  const memutuskan = (a: AuthContext) => isApprover(a.roles, 'payroll');
  const bolehPutus = (a: AuthContext, t: Thr, adaUmum: boolean) => t.status === 'diajukan' && (a.roles.includes('SA') || (memutuskan(a) && !t.umum_at && adaUmum && t.diajukan_oleh !== a.userId));
  const tanggalThr = tanggalId.refine((d) => d >= geserHari(hariIni(), -60) && d <= geserHari(hariIni(), 400), 'Isi tanggal hari raya yang akan datang');

  /* ---------- slip ---------- */
  r.get('/slip/:id', authorize('payroll', 'read'), h(async (req, res) => {
    const a = actorOf(req), s = await muatSlipThr(db, idSchema.parse(req.params.id), a.userId);
    if (!s) throw new AppError(404, 'NOT_FOUND', 'Slip tidak ditemukan.');
    if (!s.saya) await catatLihat(req, 'slip_lihat', s.id, { nama: s.nama, thr: s.judul });
    res.json({ ...s, canWrite: s.status === 'disiapkan' && can(a.roles, 'payroll', 'update') !== null });
  }));
  async function slipDisiapkan(tx: Db, slipId: string) {
    const [s] = await tx.query<{ thr_id: string }>('SELECT thr_id FROM thr_slip WHERE id = $1', [slipId]);
    if (!s) throw new AppError(404, 'NOT_FOUND', 'Slip tidak ditemukan.');
    const t = await kunciThr(tx, s.thr_id);
    harusDisiapkan(t);
    return t;
  }
  /** Mengikutkan atau mengeluarkan seseorang, dan mengganti upah sebulannya. Kosong = kembali ke hitungan portal. */
  r.put('/slip/:id', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const b = z.object({ ikut: z.boolean().nullable(), upah: z.number({ error: 'Isi dengan angka' }).int().min(1, 'Harus lebih dari 0').max(1_000_000_000, 'Terlalu besar').nullable(), alasan: z.string().trim().max(200).default('') }).parse(req.body);
    const ada = b.ikut !== null || b.upah !== null;
    if (ada && b.alasan.length < 3) throw invalid('Minimal 3 karakter', 'alasan');
    await db.transaction(async (tx) => {
      const t = await slipDisiapkan(tx, id);
      await tx.query('UPDATE thr_slip SET ikut_manual = $2, upah_manual = $3, alasan = $4 WHERE id = $1', [id, b.ikut, b.upah, ada ? b.alasan : null]);
      await hitungThr(tx, t);
      await catat(tx, req, 'thr_ubah_dasar', id, { ikut: b.ikut, upah_diisi: b.upah !== null });
    });
    res.status(204).end();
  }));
  r.post('/slip/:id/baris', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const b = z.object({ jenis: z.enum(Object.keys(BARIS_THR) as [JenisBarisThr, ...JenisBarisThr[]], { error: 'Pilih jenisnya' }), keterangan: z.string({ error: 'Wajib diisi' }).trim().min(3, 'Minimal 3 karakter').max(150), jumlah: z.number({ error: 'Wajib diisi' }).int('Harus bilangan bulat').min(1, 'Harus lebih dari 0').max(1_000_000_000, 'Terlalu besar') }).parse(req.body);
    const arah = b.jenis === 'tambahan' ? 'tambah' : 'kurang';
    await db.transaction(async (tx) => {
      await slipDisiapkan(tx, id);
      await tx.query('INSERT INTO thr_baris (slip_id, arah, jenis, keterangan, jumlah, created_by) VALUES ($1,$2,$3,$4,$5,$6)', [id, arah, b.jenis, b.keterangan, b.jumlah, actorOf(req).userId]);
      const [s] = await tx.query<SlipThr>(`${SLIP_THR_SQL} WHERE s.id = $1`, [id, actorOf(req).userId]);
      if (!s!.ikut) throw conflict('Orang ini tidak ikut THR kali ini. Ikutkan dulu.');
      if (arah === 'kurang' && lewatBatas(s!)) throw invalid(`Total potongan jadi ${rp(s!.kurang)}. Paling banyak ${MAKS_POTONGAN_PERSEN}% dari THR-nya, yaitu ${rp(Math.floor((s!.tambah * MAKS_POTONGAN_PERSEN) / 100))}.`, 'jumlah');
      await catat(tx, req, 'slip_baris_tambah', id, { jenis: `thr_${b.jenis}` });
    });
    res.status(201).json({ ok: true });
  }));
  r.delete('/slip/:id/baris/:bid', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    await db.transaction(async (tx) => {
      await slipDisiapkan(tx, id);
      const [x] = await tx.query<{ jenis: string }>('DELETE FROM thr_baris WHERE id = $1 AND slip_id = $2 RETURNING jenis', [idSchema.parse(req.params.bid), id]);
      if (!x) throw new AppError(404, 'NOT_FOUND', 'Baris tidak ditemukan.');
      await catat(tx, req, 'slip_baris_hapus', id, { jenis: `thr_${x.jenis}` });
    });
    res.status(204).end();
  }));

  /* ---------- satu hari raya ---------- */
  r.get('/', authorize('payroll', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const [c] = await db.query<{ n: number; jalan: number }>(`SELECT count(*)::int AS n, count(*) FILTER (WHERE status <> 'disetujui')::int AS jalan FROM thr`);
    const items = await db.query<Lihat>(`${LIHAT} ORDER BY t.tanggal DESC LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`);
    const canWrite = can(actorOf(req).roles, 'payroll', 'create') !== null;
    res.json({ ...paged(items.map(denganNama), c!.n, pq), canWrite, bisa_dibuka: canWrite && !c!.jalan });
  }));
  /** Tanggal hari raya yang sama bisa bergeser sehari dua hari, jadi yang berdekatan dianggap hari raya yang sama. */
  async function cekDobel(tx: Db, hariRaya: HariRaya, tanggal: string, selain: string | null) {
    const [x] = await tx.query<Pick<Thr, 'hari_raya' | 'tanggal'>>(`SELECT hari_raya, tanggal::text AS tanggal FROM thr WHERE hari_raya = $1 AND abs(tanggal - $2::date) < ${JARAK_SETAHUN} AND id IS DISTINCT FROM $3::uuid LIMIT 1`, [hariRaya, tanggal, selain]);
    if (x) throw conflict(`${namaThr(x)} sudah ada.`, 'tanggal');
  }
  r.post('/', authorize('payroll', 'create'), h(async (req, res) => {
    const b = z.object({ hari_raya: z.enum(Object.keys(HARI_RAYA) as [HariRaya, ...HariRaya[]], { error: 'Pilih hari rayanya' }), tanggal: tanggalThr }).parse(req.body);
    const id = await db.transaction(async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext('thr'))`);
      const [j] = await tx.query<Thr>(`SELECT hari_raya, tanggal::text AS tanggal FROM thr WHERE status <> 'disetujui'`);
      if (j) throw conflict(`Selesaikan dulu ${namaThr(j)}.`);
      await cekDobel(tx, b.hari_raya, b.tanggal, null);
      if (!(await tx.query('SELECT 1 FROM payroll_pegawai LIMIT 1')).length) throw conflict('Isi data gaji pegawainya dulu.');
      const [x] = await tx.query<{ id: string }>('INSERT INTO thr (hari_raya, tanggal, dibuka_oleh) VALUES ($1,$2,$3) RETURNING id', [b.hari_raya, b.tanggal, actorOf(req).userId]);
      await hitungThr(tx, await kunciThr(tx, x!.id));
      await catat(tx, req, 'thr_buka', x!.id, { thr: namaThr(b) });
      return x!.id;
    });
    res.status(201).json({ id });
  }));

  r.get('/:id', authorize('payroll', 'read'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    const [t] = await db.query<Lihat>(`${LIHAT} WHERE t.id = $1`, [id]);
    if (!t) throw new AppError(404, 'NOT_FOUND', 'THR tidak ditemukan.');
    const [slip, total] = await Promise.all([db.query<SlipThr>(`${SLIP_THR_SQL} WHERE s.thr_id = $1 ORDER BY s.ikut DESC, s.nama, s.id`, [id, a.userId]), totalThr(db, id)]);
    const canWrite = can(a.roles, 'payroll', 'update') !== null, ikut = slip.filter((x) => x.ikut), nama = (x: SlipThr[]) => x.map((y) => y.nama);
    if (slip.some((x) => !x.saya)) await catatLihat(req, 'thr_lihat', id, { thr: namaThr(t) });
    res.json({
      ...denganNama(t), slip: slip.map((x) => ({ ...x, lewat_batas: x.ikut && lewatBatas(x) })), total,
      peringatan: t.status === 'disetujui' ? null : {
        rekening_berubah: await rekeningBerubah(db, 'SELECT pegawai_id, nama, bank, no_rekening FROM thr_slip WHERE thr_id = $1 AND ikut', id),
        tanpa_upah: nama(ikut.filter((x) => x.tambah === 0)),
        kurang_data: ikut.filter((x) => x.dasar === 'rata' && x.upah_manual === null && x.bulan_data > 0 && x.bulan_data < Math.min(x.masa, 12)).map((x) => ({ nama: x.nama, n: x.bulan_data })),
        baru_berhenti: nama(slip.filter((x) => !x.ikut && x.ikut_manual === null && x.sebab === 'Berhenti sebelum hari raya')),
        tanpa_rekening: nama(ikut.filter((x) => !x.no_rekening)),
      },
      boleh_ubah: canWrite && t.status === 'disiapkan', boleh_putus: bolehPutus(a, t, ikut.some((x) => !x.oleh_sa)), tunggu_sa: t.status === 'diajukan' && !t.principal_at && ikut.some((x) => x.oleh_sa),
      boleh_bayar: t.status_bayar === 'approved' && can(a.roles, 'bayar_pengeluaran', 'create') === 'all',
    });
  }));
  /** Tanggalnya bisa bergeser setelah ditetapkan pemerintah. Yang sudah ditulis HR & Keuangan tetap ada. */
  r.patch('/:id', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id), { tanggal } = z.object({ tanggal: tanggalThr }).parse(req.body);
    await db.transaction(async (tx) => {
      const t = await kunciThr(tx, id);
      harusDisiapkan(t);
      await cekDobel(tx, t.hari_raya, tanggal, id);
      await tx.query('UPDATE thr SET tanggal = $2 WHERE id = $1', [id, tanggal]);
      await hitungThr(tx, { ...t, tanggal });
      await catat(tx, req, 'thr_ubah_tanggal', id, { dari: t.tanggal, menjadi: tanggal });
    });
    res.status(204).end();
  }));
  r.delete('/:id', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    await db.transaction(async (tx) => {
      const t = await kunciThr(tx, id);
      harusDisiapkan(t);
      await tx.query('DELETE FROM thr WHERE id = $1', [id]);
      await catat(tx, req, 'thr_hapus', id, { thr: namaThr(t) });
    });
    res.status(204).end();
  }));

  /** `total` = angka yang dilihat HR & Keuangan. Dihitung sekali lagi di sini; bila ternyata berubah, HR memeriksa dulu. */
  r.post('/:id/ajukan', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id), b = z.object({ total: z.number() }).parse(req.body);
    const berubah = await db.transaction(async (tx) => {
      const t = await kunciThr(tx, id);
      await hitungThr(tx, t);
      if ((await totalThr(tx, id)) !== b.total) return true; // hitungan barunya tetap disimpan supaya langsung terlihat
      const slip = await tx.query<SlipThr>(`${SLIP_THR_SQL} WHERE s.thr_id = $1 AND s.ikut ORDER BY s.nama`, [id, actorOf(req).userId]);
      if (!slip.length) throw conflict('Belum ada yang menerima THR.');
      const kosong = slip.filter((x) => x.tambah === 0), lewat = slip.filter(lewatBatas);
      if (kosong.length) throw conflict(`THR ${kosong.map((x) => x.nama).join(', ')} masih 0. Isi upah sebulannya, atau tandai tidak ikut.`);
      if (lewat.length) throw conflict(`Potongan ${lewat.map((x) => x.nama).join(', ')} melebihi ${MAKS_POTONGAN_PERSEN}% dari THR-nya. Kurangi potongannya dulu.`);
      await tx.query(`UPDATE thr SET status = 'diajukan', catatan = NULL, diajukan_oleh = $2, diajukan_at = now(), umum_oleh = NULL, umum_at = NULL, principal_oleh = NULL, principal_at = NULL WHERE id = $1`, [id, actorOf(req).userId]);
      await catat(tx, req, 'thr_ajukan', id, { thr: namaThr(t) });
      return false;
    });
    if (berubah) throw conflict('Hitungannya berubah karena ada data baru, misalnya payroll yang baru disetujui. Periksa lagi angkanya, lalu ajukan.');
    res.status(204).end();
  }));

  r.post('/:id/putus', authorize('payroll', 'read'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    const b = z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(300).optional() }).parse(req.body);
    if (!memutuskan(a)) throw forbidden('THR disetujui Principal, dan THR Principal oleh SA.');
    if (b.decision === 'reject' && !b.reason) throw invalid('Tulis apa yang perlu diperbaiki.', 'reason');
    const sa = a.roles.includes('SA');
    await db.transaction(async (tx) => {
      const t = await kunciThr(tx, id);
      if (t.status !== 'diajukan') throw conflict('THR ini tidak sedang menunggu persetujuan.');
      if (!sa && t.diajukan_oleh === a.userId) throw forbidden('Anda tidak boleh menyetujui THR yang Anda ajukan sendiri.');
      // peran bisa berubah sejak dihitung; slip penyetujunya sendiri tidak pernah ikut ia setujui
      if (!sa) await tx.query('UPDATE thr_slip s SET oleh_sa = true FROM payroll_pegawai pg WHERE pg.id = s.pegawai_id AND s.thr_id = $1 AND pg.user_id = $2', [id, a.userId]);
      const [ada] = await tx.query<{ umum: boolean; khusus: boolean }>(`SELECT ${adaSlip(false)} AS umum, ${adaSlip(true)} AS khusus FROM thr t WHERE t.id = $1`, [id]);
      if (!bolehPutus(a, t, ada!.umum)) throw forbidden('Yang tersisa hanya THR Principal, dan itu disetujui SA.');
      if (b.decision === 'reject') {
        await tx.query(`UPDATE thr SET status = 'disiapkan', catatan = $2, umum_oleh = NULL, umum_at = NULL, principal_oleh = NULL, principal_at = NULL WHERE id = $1`, [id, b.reason]);
        await catat(tx, req, 'thr_kembalikan', id, { thr: namaThr(t) });
        return;
      }
      await tx.query(`UPDATE thr SET umum_oleh = CASE WHEN $3 AND umum_at IS NULL THEN $2::uuid ELSE umum_oleh END, umum_at = CASE WHEN $3 THEN coalesce(umum_at, now()) ELSE umum_at END,
          principal_oleh = CASE WHEN $4 THEN $2::uuid ELSE principal_oleh END, principal_at = CASE WHEN $4 THEN now() ELSE principal_at END WHERE id = $1`, [id, a.userId, ada!.umum, sa && ada!.khusus]);
      await catat(tx, req, 'thr_setujui', id, { thr: namaThr(t), bagian: sa ? 'semua' : 'selain Principal' });
      if (!sa && ada!.khusus) return;
      // semuanya sudah disetujui: totalnya masuk Pengeluaran sebagai satu angka tanpa nama, tanpa persetujuan kedua
      const [x] = await tx.query<{ id: string }>(
        `INSERT INTO pengeluaran (nomor, kategori, keterangan, jumlah, sumber, status, requested_by, decided_by, decided_at)
         VALUES ('EXP-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY') || '-' || lpad(nextval('pengeluaran_no_seq')::text, 6, '0'), 'thr', $1, $2, 'rekening', 'approved', $3, $4, now()) RETURNING id`,
        [namaThr(t), await totalThr(tx, id), t.diajukan_oleh, a.userId]);
      await tx.query(`UPDATE thr SET status = 'disetujui', pengeluaran_id = $2 WHERE id = $1`, [id, x!.id]);
      await catat(tx, req, 'thr_terbit', id, { thr: namaThr(t) });
    });
    res.status(204).end();
  }));
  return r;
}
