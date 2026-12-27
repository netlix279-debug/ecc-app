import { BARIS_GAJI, can, isApprover, MAKS_POTONGAN_PERSEN, PORTAL_ROLES, TARIF_GAJI, type JenisBarisGaji, type JenisTarifGaji } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { likePattern, offsetOf, paged, pageQuery } from '../../core/paging';
import { authorize, type AuthContext } from '../../core/rbac';
import { hariIni, tanggalId } from '../../core/validators';
import { rp } from '../kas/service';
import { bulanLabel } from '../keuangan/service';
import { geserHari, pertemuanAntara } from '../pertemuan/service';
import { akhirBulan, harusDisiapkan, hitungPayroll, kunciPayroll, lewatBatas, pengaturanGaji, peringatan, PERLU_BERHENTI, plusBulan, segarkanDraft, SLIP_SQL, totalKeluar, type JumlahSlip, type Payroll } from './service';
import { antreanThr, muatSlipThr, namaThr, segarkanThr, thrRoutes, type Thr } from './thr';

const idSchema = z.guid();
const bulan = z.string({ error: 'Pilih bulannya' }).regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Pilih bulannya').transform((x) => `${x}-01`);
const nominal = (min: number) => z.number({ error: 'Wajib diisi' }).int('Harus bilangan bulat').min(min, min ? 'Harus lebih dari 0' : 'Tidak boleh negatif').max(1_000_000_000, 'Terlalu besar');
const kosong = (s: z.ZodType<string>) => z.union([z.literal('').transform(() => null), z.null(), s]).default(null);
const digit = (min: number, maks: number, pesan: string) => z.string().transform((v) => v.replace(/[\s.-]/g, '')).refine((v) => new RegExp(`^\\d{${min},${maks}}$`).test(v), pesan);
const pegawaiSchema = z.object({
  jabatan: kosong(z.string().trim().max(80)), mulai: tanggalId, selesai: z.union([z.literal('').transform(() => null), z.null(), tanggalId]).default(null),
  nik: kosong(digit(16, 16, 'NIK terdiri dari 16 angka')), npwp: kosong(digit(15, 16, 'NPWP terdiri dari 15 atau 16 angka')),
  bank: kosong(z.string().trim().max(60)), no_rekening: kosong(digit(5, 25, 'Isi angka nomor rekeningnya')), atas_nama: kosong(z.string().trim().max(100)),
  bpjs_kesehatan: z.boolean().default(false), bpjs_tk: z.boolean().default(false), bpjs_jp: z.boolean().default(false), bpjs_dasar: nominal(0).nullable().default(null),
}).refine((d) => !d.selesai || d.selesai >= d.mulai, { path: ['selesai'], message: 'Harus setelah tanggal mulai bekerja' });
const KOLOM = ['jabatan', 'mulai', 'selesai', 'nik', 'npwp', 'bank', 'no_rekening', 'atas_nama', 'bpjs_kesehatan', 'bpjs_tk', 'bpjs_jp', 'bpjs_dasar'] as const;
const iuran = z.object({ ecc: z.number({ error: 'Wajib diisi' }).min(0).max(20), pekerja: z.number({ error: 'Wajib diisi' }).min(0).max(20), batas: nominal(1).nullable() });
const pengaturanSchema = z.object({ insentif: z.object({ soal: nominal(0), penguji: nominal(0), pengawas: nominal(0) }), bpjs: z.object({ kesehatan: iuran, jht: iuran, jp: iuran, jkk: iuran, jkm: iuran }) });

const segarkan = async (tx: Db) => { await segarkanDraft(tx); await segarkanThr(tx); };
/** Yang melihat gaji semua orang untuk memeriksa: Principal dan SA. */
const memutuskan = (a: AuthContext) => isApprover(a.roles, 'payroll');
const adaSlip = (sa: boolean) => `EXISTS (SELECT 1 FROM payroll_slip s WHERE s.payroll_id = p.id AND s.oleh_sa = ${sa})`;

/** Pertemuan guru ini sejak awal bulan lalu yang absensinya belum diisi, jadi honornya belum bisa dihitung. Hanya setelah Payroll mulai dipakai. */
async function absensiTertinggal(db: Db, userId: string) {
  const [p] = await db.query<{ awal: string | null }>('SELECT min(bulan)::text AS awal FROM payroll');
  const lalu = plusBulan(hariIni(), -1), dari = p?.awal && p.awal > lalu ? p.awal : lalu;
  if (!p?.awal) return [];
  const jam = new Date(Date.now() + 7 * 36e5).toISOString().slice(11, 16);
  return (await pertemuanAntara(db, { program_ids: [], level_ids: [], userId }, dari, hariIni())).filter((x) => !x.terisi && !x.libur && !x.ditiadakan && x.siswa > 0 && (!x.hari_ini || x.jam_selesai <= jam))
    .map((x) => ({ jadwal_id: x.jadwal_id, tanggal: x.tanggal, kelas: `${x.program} ${x.level} ${x.jam_mulai.replace(':', '.')}` }));
}

/** Pekerjaan payroll yang menunggu akun ini, untuk badge menu dan Beranda. Hanya jumlah, tidak pernah nominal. */
export async function antreanPayroll(db: Db, a: AuthContext) {
  const n = async (sql: string, args: unknown[] = []) => (await db.query<{ n: number }>(sql, args))[0]!.n;
  const sa = a.roles.includes('SA'), hr = can(a.roles, 'payroll', 'update') !== null;
  const bulanIni = `${hariIni().slice(0, 7)}-01`, thr = await antreanThr(db, a, memutuskan(a));
  return {
    payroll: thr.putus + (!memutuskan(a) ? 0 : sa ? await n(`SELECT count(*)::int AS n FROM payroll WHERE status = 'diajukan'`)
      : await n(`SELECT count(*)::int AS n FROM payroll p WHERE status = 'diajukan' AND umum_at IS NULL AND diajukan_oleh IS DISTINCT FROM $1::uuid AND ${adaSlip(false)}`, [a.userId])),
    // baru mengingatkan setelah Payroll mulai dipakai
    payroll_siapkan: hr ? await n(`SELECT CASE WHEN EXISTS (SELECT 1 FROM payroll) AND NOT EXISTS (SELECT 1 FROM payroll WHERE bulan >= $1::date AND status <> 'disiapkan') THEN 1 ELSE 0 END AS n`, [plusBulan(bulanIni, -1)]) : 0,
    berhenti_kosong: hr ? await n(`SELECT count(*)::int AS n FROM payroll_pegawai pg JOIN users u ON u.id = pg.user_id WHERE ${PERLU_BERHENTI}`) : 0,
    slip_terkunci: hr ? await n(`SELECT count(DISTINCT pg.id)::int AS n FROM payroll_pegawai pg JOIN users u ON u.id = pg.user_id AND u.status = 'active' AND u.deleted_at IS NULL AND u.slip_dibuka_at IS NULL
        WHERE EXISTS (SELECT 1 FROM payroll_slip s JOIN payroll p ON p.id = s.payroll_id AND p.status = 'disetujui' WHERE s.pegawai_id = pg.id)
           OR EXISTS (SELECT 1 FROM thr_slip s JOIN thr t ON t.id = s.thr_id AND t.status = 'disetujui' WHERE s.pegawai_id = pg.id AND s.ikut)`) : 0,
    // absensi lama yang belum diisi; yang 14 hari terakhir sudah dihitung `absensi`
    absensi_gaji: a.roles.includes('Guru') ? (await absensiTertinggal(db, a.userId)).filter((x) => x.tanggal < geserHari(hariIni(), -14)).length : 0,
    slip: thr.slip + await n(`SELECT count(*)::int AS n FROM payroll_slip s JOIN payroll p ON p.id = s.payroll_id AND p.status = 'disetujui' JOIN payroll_pegawai pg ON pg.id = s.pegawai_id WHERE pg.user_id = $1 AND s.dilihat_at IS NULL`, [a.userId]),
  };
}

/** Payroll: disiapkan HR & Keuangan, disetujui Principal (slip Principal oleh SA), lalu slipnya terbit. */
export function payrollRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));
  const actorOf = (req: Request) => req.auth!;
  /** Riwayatnya tidak pernah memuat nominal, dan hanya terlihat oleh Principal dan SA. */
  const catat = (d: Db, req: Request, action: string, entityId: string, meta?: Record<string, unknown>) => audit(d, { actorId: actorOf(req).userId, action, entity: 'payroll', entityId, meta, ip: req.ip });
  /** Membuka gaji orang lain dicatat. Memuat ulang halaman yang sama dalam 10 menit tidak dicatat lagi. */
  async function catatLihat(req: Request, action: string, entityId: string, meta: Record<string, unknown>) {
    const [ada] = await db.query(`SELECT 1 FROM audit_logs WHERE actor_id = $1 AND action = $2 AND entity_id = $3 AND created_at > now() - interval '10 minutes' LIMIT 1`, [actorOf(req).userId, action, entityId]);
    if (!ada) await catat(db, req, action, entityId, meta);
  }

  /* ---------- slip sendiri: semua peran portal ---------- */
  r.use('/saya', (req, _res, next) => next(actorOf(req).roles.some((x) => PORTAL_ROLES.includes(x)) ? undefined : forbidden()));
  const terkunci = async (userId: string) => !(await db.query(`SELECT 1 FROM users WHERE id = $1 AND slip_dibuka_at IS NOT NULL`, [userId])).length;

  r.get('/saya', h(async (req, res) => {
    const a = actorOf(req), kunci = await terkunci(a.userId);
    const thr = await db.query<Pick<Thr, 'id' | 'hari_raya' | 'tanggal'> & { baru: boolean }>(
      `SELECT s.id, t.hari_raya, t.tanggal::text AS tanggal, s.dilihat_at IS NULL AS baru FROM thr_slip s JOIN thr t ON t.id = s.thr_id AND t.status = 'disetujui' JOIN payroll_pegawai pg ON pg.id = s.pegawai_id
        WHERE pg.user_id = $1 AND s.ikut ORDER BY t.tanggal DESC LIMIT 10`, [a.userId]);
    const gaji = await db.query<{ id: string; bulan: string; baru: boolean }>(
      `SELECT s.id, p.bulan::text AS bulan, s.dilihat_at IS NULL AS baru FROM payroll_slip s JOIN payroll p ON p.id = s.payroll_id AND p.status = 'disetujui' JOIN payroll_pegawai pg ON pg.id = s.pegawai_id
        WHERE pg.user_id = $1 ORDER BY p.bulan DESC LIMIT 60`, [a.userId]);
    // THR diurutkan menurut hari rayanya, di antara gaji bulan-bulan itu
    const items = [...gaji.map((x) => ({ id: x.id, jenis: 'gaji', nama: bulanLabel(x.bulan), baru: x.baru, urut: akhirBulan(x.bulan) })), ...thr.map((x) => ({ id: x.id, jenis: 'thr', nama: namaThr(x), baru: x.baru, urut: x.tanggal }))]
      .sort((x, y) => (x.urut < y.urut ? 1 : -1)).map(({ urut: _, ...x }) => x);
    res.json({ terkunci: kunci, items: kunci ? [] : items, ada: items.length > 0, belum_absensi: a.roles.includes('Guru') ? await absensiTertinggal(db, a.userId) : [] });
  }));
  r.get('/saya/:id', h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    if (await terkunci(a.userId)) throw forbidden('Slip Anda masih terkunci. Temui HR & Keuangan untuk membukanya.');
    const s = await muatSlip(id, a.userId);
    if (!s?.saya || s.status !== 'disetujui') throw new AppError(404, 'NOT_FOUND', 'Slip tidak ditemukan.');
    await db.query('UPDATE payroll_slip SET dilihat_at = now() WHERE id = $1 AND dilihat_at IS NULL', [id]);
    res.json({ ...s, baris: s.baris.map(({ tanda: _, ...x }) => x) });
  }));

  r.get('/saya/thr/:id', h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    if (await terkunci(a.userId)) throw forbidden('Slip Anda masih terkunci. Temui HR & Keuangan untuk membukanya.');
    const s = await muatSlipThr(db, id, a.userId);
    if (!s?.saya || s.status !== 'disetujui' || !s.ikut) throw new AppError(404, 'NOT_FOUND', 'Slip tidak ditemukan.');
    await db.query('UPDATE thr_slip SET dilihat_at = now() WHERE id = $1 AND dilihat_at IS NULL', [id]);
    const { tanda: _t, alasan: _a, ikut_manual: _i, ...isi } = s;
    res.json(isi);
  }));
  r.use('/thr', thrRoutes(db, catat, catatLihat));

  async function muatSlip(id: string, userId: string) {
    const [s] = await db.query<JumlahSlip & { payroll_id: string; bulan: string; status: Payroll['status']; dibayar: string | null }>(
      `SELECT x.*, p.id AS payroll_id, p.bulan::text AS bulan, p.status, (SELECT max(b.tanggal) FILTER (WHERE b.jumlah > 0)::text FROM pengeluaran_bayar b WHERE b.pengeluaran_id = p.pengeluaran_id HAVING sum(b.jumlah) > 0) AS dibayar
         FROM (${SLIP_SQL}) x JOIN payroll_slip sl ON sl.id = x.id JOIN payroll p ON p.id = sl.payroll_id WHERE x.id = $1`, [id, userId]);
    if (!s) return undefined;
    const [baris, jam] = await Promise.all([
      db.query<Record<string, unknown> & { tanda: string | null }>(`SELECT id, arah, jenis, keterangan, hitungan, jumlah::float8 AS jumlah, otomatis, tanda FROM payroll_baris WHERE slip_id = $1 ORDER BY otomatis DESC, urutan, created_at, id`, [id]),
      db.query('SELECT tanggal::text AS tanggal, kelas, pengganti, menit, menit_jatah, jumlah::float8 AS jumlah FROM payroll_jam WHERE slip_id = $1 ORDER BY tanggal, kelas', [id]),
    ]);
    return { ...s, baris, jam };
  }

  /* ---------- data gaji ---------- */
  const PEGAWAI_SQL = `SELECT pg.id, u.id AS user_id, u.name AS nama, u.email, u.deleted_at IS NOT NULL AS akun_dihapus, u.status AS status_akun, pg.jabatan, pg.mulai::text AS mulai, pg.selesai::text AS selesai, coalesce(pg.guru_id, g.id) IS NOT NULL AS guru,
      ARRAY(SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id ORDER BY r.id)::text[] AS roles, u.slip_dibuka_at IS NULL AS slip_terkunci, u.ganti_password, u.slip_dibuka_at, bu.name AS slip_dibuka_oleh,
      EXISTS (SELECT 1 FROM payroll_tarif t WHERE t.pegawai_id = pg.id AND t.jenis IN ('gaji_pokok','honor_jam') AND t.nominal > 0) AS ada_tarif, pg.no_rekening IS NOT NULL AS ada_rekening,
      ${PERLU_BERHENTI} AS perlu_berhenti
    FROM users u LEFT JOIN payroll_pegawai pg ON pg.user_id = u.id LEFT JOIN guru g ON g.user_id = u.id LEFT JOIN users bu ON bu.id = u.slip_dibuka_oleh`;
  const CALON = `u.status = 'active' AND u.deleted_at IS NULL AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.code NOT IN ('Siswa','Publik')) AND NOT EXISTS (SELECT 1 FROM payroll_pegawai x WHERE x.user_id = u.id)`;

  /** Semua orang yang akunnya aktif, termasuk yang data gajinya belum diisi (`id` null), dan pegawai lama. */
  r.get('/pegawai', authorize('payroll', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query), args: unknown[] = [], syarat = [`(pg.id IS NOT NULL OR (${CALON}))`];
    if (pq.q) syarat.push(`(u.name ILIKE $${args.push(likePattern(pq.q))} OR u.email ILIKE $1)`);
    if (req.query.isi === 'belum') syarat.push('pg.id IS NULL');
    const w = `WHERE ${syarat.join(' AND ')}`;
    const [c] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM users u LEFT JOIN payroll_pegawai pg ON pg.user_id = u.id ${w}`, args);
    const items = await db.query(`${PEGAWAI_SQL} ${w} ORDER BY (pg.selesai IS NOT NULL AND pg.selesai < now()::date), u.name, u.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    const [b] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM users u WHERE ${CALON}`);
    res.json({ ...paged(items, c!.n, pq), canWrite: can(actorOf(req).roles, 'payroll', 'update') !== null, belum_ada_data: b!.n });
  }));
  /** Akun portal yang belum punya data gaji. */
  r.get('/pegawai/calon', authorize('payroll', 'create'), h(async (_req, res) => {
    res.json({ items: await db.query(`SELECT u.id, u.name AS nama, ARRAY(SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id ORDER BY r.id)::text[] AS roles FROM users u WHERE ${CALON} ORDER BY u.name, u.id LIMIT 500`) });
  }));

  async function muatPegawai(d: Db, id: string) {
    const [x] = await d.query<Record<string, unknown> & { user_id: string; nama: string; akun_dihapus: boolean; ganti_password: boolean; slip_terkunci: boolean }>(
      `SELECT x.*, pg.nik, pg.npwp, pg.bank, pg.no_rekening, pg.atas_nama, pg.bpjs_kesehatan, pg.bpjs_tk, pg.bpjs_jp, pg.bpjs_dasar::float8 AS bpjs_dasar FROM (${PEGAWAI_SQL}) x JOIN payroll_pegawai pg ON pg.id = x.id WHERE x.id = $1`, [id]);
    if (!x) throw new AppError(404, 'NOT_FOUND', 'Data gaji tidak ditemukan.');
    return x;
  }
  /** Bulan terakhir yang slip orang ini sudah diajukan atau terbit. */
  const bulanTerkunci = async (d: Db, id: string) => (await d.query<{ b: string | null }>(`SELECT max(p.bulan)::text AS b FROM payroll p JOIN payroll_slip s ON s.payroll_id = p.id WHERE s.pegawai_id = $1 AND p.status <> 'disiapkan'`, [id]))[0]!.b;

  r.get('/pegawai/:id', authorize('payroll', 'read'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id), x = await muatPegawai(db, id);
    const [tarif, pinjaman, kunci] = await Promise.all([
      db.query(`SELECT t.id, t.jenis, t.program_id::int AS program_id, p.name AS program, t.nominal::float8 AS nominal, t.berlaku::text AS berlaku FROM payroll_tarif t LEFT JOIN programs p ON p.id = t.program_id WHERE t.pegawai_id = $1 ORDER BY t.jenis, t.program_id NULLS FIRST, t.berlaku DESC`, [id]),
      db.query(`SELECT pj.id, pj.jumlah::float8 AS jumlah, pj.cicilan::float8 AS cicilan, pj.mulai::text AS mulai, pj.keterangan, pj.batal,
          coalesce((SELECT sum(b.jumlah) FROM payroll_baris b JOIN payroll_slip s ON s.id = b.slip_id JOIN payroll p ON p.id = s.payroll_id WHERE b.pinjaman_id = pj.id AND p.status = 'disetujui'), 0)::float8 AS dibayar
        FROM payroll_pinjaman pj WHERE pj.pegawai_id = $1 ORDER BY pj.created_at DESC`, [id]),
      bulanTerkunci(db, id),
    ]);
    if (x.user_id !== actorOf(req).userId) await catatLihat(req, 'payroll_lihat_data', id, { nama: x.nama });
    res.json({ ...x, tarif, pinjaman, tarif_mulai_min: kunci ? plusBulan(kunci, 1).slice(0, 7) : null, canWrite: can(actorOf(req).roles, 'payroll', 'update') !== null });
  }));

  async function pastikanCalon(tx: Db, userId: string) {
    if (!(await tx.query(`SELECT 1 FROM users u WHERE u.id = $1 AND ${CALON} FOR UPDATE`, [userId])).length) throw invalid('Akun ini tidak aktif atau sudah punya data gaji.', 'user_id');
  }
  r.post('/pegawai', authorize('payroll', 'create'), h(async (req, res) => {
    const userId = z.object({ user_id: z.guid({ error: 'Pilih orangnya' }) }).parse(req.body).user_id, d = pegawaiSchema.parse(req.body);
    const id = await db.transaction(async (tx) => {
      await pastikanCalon(tx, userId);
      const [x] = await tx.query<{ id: string }>(
        `INSERT INTO payroll_pegawai (user_id, guru_id, ${KOLOM.join(', ')}, created_by) VALUES ($1, (SELECT g.id FROM guru g WHERE g.user_id = $1 AND NOT EXISTS (SELECT 1 FROM payroll_pegawai y WHERE y.guru_id = g.id)), ${KOLOM.map((_, i) => `$${i + 2}`).join(', ')}, $${KOLOM.length + 2}) RETURNING id`,
        [userId, ...KOLOM.map((k) => d[k]), actorOf(req).userId]);
      await catat(tx, req, 'payroll_pegawai_buat', x!.id);
      await segarkan(tx);
      return x!.id;
    });
    res.status(201).json({ id });
  }));
  r.put('/pegawai/:id', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id), d = pegawaiSchema.parse(req.body), akun = z.object({ user_id: idSchema.optional() }).parse(req.body).user_id;
    await db.transaction(async (tx) => {
      const x = await muatPegawai(tx, id);
      // slip mengikuti akunnya, jadi akunnya hanya boleh diganti bila akun lamanya memang sudah dihapus
      if (akun && akun !== x.user_id) {
        if (!x.akun_dihapus) throw conflict('Akun hanya bisa diganti bila akun lamanya sudah dihapus.', 'user_id');
        await pastikanCalon(tx, akun);
        await tx.query('UPDATE payroll_pegawai SET user_id = $2 WHERE id = $1', [id, akun]);
      }
      // hanya nama kolomnya yang dicatat, bukan isinya
      const [lama] = await tx.query<Record<string, unknown>>(`SELECT ${KOLOM.map((k) => (k === 'mulai' || k === 'selesai' ? `${k}::text AS ${k}` : k === 'bpjs_dasar' ? `${k}::float8 AS ${k}` : k)).join(', ')} FROM payroll_pegawai WHERE id = $1`, [id]);
      const kolom = KOLOM.filter((k) => (lama![k] ?? null) !== (d[k] ?? null));
      await tx.query(`UPDATE payroll_pegawai SET ${KOLOM.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...KOLOM.map((k) => d[k])]);
      await catat(tx, req, 'payroll_pegawai_ubah', id, { nama: x.nama, kolom });
      await segarkan(tx);
    });
    res.status(204).end();
  }));

  r.post('/pegawai/:id/tarif', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const b = z.object({ jenis: z.enum(Object.keys(TARIF_GAJI) as [JenisTarifGaji, ...JenisTarifGaji[]], { error: 'Pilih jenisnya' }), program_id: z.number().int().positive().nullable().default(null), nominal: nominal(0), berlaku: bulan }).parse(req.body);
    if (b.jenis !== 'honor_jam') b.program_id = null;
    if (b.jenis === 'jatah_jam' && b.nominal > 300) throw invalid('Paling banyak 300 jam sebulan', 'nominal');
    if (b.program_id && !(await db.query('SELECT 1 FROM programs WHERE id = $1', [b.program_id])).length) throw invalid('Program tidak ditemukan.', 'program_id');
    await db.transaction(async (tx) => {
      await muatPegawai(tx, id);
      const kunci = await bulanTerkunci(tx, id);
      if (kunci && b.berlaku <= kunci) {
        // honor atau insentif yang belum pernah diisi boleh mundur: tidak ada slip lama yang memakainya, dan yang belum dibayar masuk sebagai susulan
        const [ada] = await tx.query('SELECT 1 FROM payroll_tarif WHERE pegawai_id = $1 AND jenis = $2 LIMIT 1', [id, b.jenis]);
        if (ada || !(b.jenis === 'honor_jam')) throw invalid(`Gaji ${bulanLabel(kunci)} sudah diajukan, jadi paling cepat berlaku ${bulanLabel(plusBulan(kunci, 1))}.`, 'berlaku');
      }
      await tx.query(
        `INSERT INTO payroll_tarif (pegawai_id, jenis, program_id, nominal, berlaku, created_by) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (pegawai_id, jenis, coalesce(program_id, 0), berlaku) DO UPDATE SET nominal = $4, created_by = $6, created_at = now()`, [id, b.jenis, b.program_id, b.nominal, b.berlaku, actorOf(req).userId]);
      await catat(tx, req, 'payroll_tarif_simpan', id, { jenis: b.jenis, berlaku: b.berlaku });
      await segarkan(tx);
    });
    res.status(204).end();
  }));
  r.delete('/pegawai/:id/tarif/:tid', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id), tid = idSchema.parse(req.params.tid);
    await db.transaction(async (tx) => {
      const [t] = await tx.query<{ jenis: string; berlaku: string }>('SELECT jenis, berlaku::text AS berlaku FROM payroll_tarif WHERE id = $1 AND pegawai_id = $2 FOR UPDATE', [tid, id]);
      if (!t) throw new AppError(404, 'NOT_FOUND', 'Tarif tidak ditemukan.');
      const kunci = await bulanTerkunci(tx, id);
      if (kunci && t.berlaku <= kunci) throw conflict('Tarif ini sudah dipakai di slip, jadi tidak bisa dihapus. Isi tarif baru untuk bulan berikutnya.');
      await tx.query('DELETE FROM payroll_tarif WHERE id = $1', [tid]);
      await catat(tx, req, 'payroll_tarif_hapus', id, t);
      await segarkan(tx);
    });
    res.status(204).end();
  }));

  const pinjamanSchema = z.object({ jumlah: nominal(1), cicilan: nominal(0), mulai: bulan, keterangan: z.string().trim().min(3, 'Minimal 3 karakter').max(120) }).refine((d) => d.cicilan <= d.jumlah, { path: ['cicilan'], message: 'Tidak boleh melebihi jumlah kasbon' });
  r.post('/pegawai/:id/pinjaman', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id), b = pinjamanSchema.parse(req.body);
    if (req.body?.perjanjian !== true) throw invalid('Cicilan perlu kesepakatan tertulis dengan pegawainya.', 'perjanjian');
    await db.transaction(async (tx) => {
      await muatPegawai(tx, id);
      await tx.query('INSERT INTO payroll_pinjaman (pegawai_id, jumlah, cicilan, mulai, keterangan, created_by) VALUES ($1,$2,$3,$4,$5,$6)', [id, b.jumlah, b.cicilan, b.mulai, b.keterangan, actorOf(req).userId]);
      await catat(tx, req, 'payroll_kasbon_buat', id);
      await segarkan(tx);
    });
    res.status(201).json({ ok: true });
  }));
  /** Mengubah besar cicilan, menundanya (0), atau menghapus sisa kasbonnya. Yang sudah dipotong tidak berubah. */
  r.patch('/pinjaman/:id', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id), b = z.object({ cicilan: nominal(0).optional(), batal: z.literal(true).optional() }).parse(req.body);
    await db.transaction(async (tx) => {
      const [x] = await tx.query<{ pegawai_id: string; jumlah: number; batal: boolean }>('SELECT pegawai_id, jumlah::float8 AS jumlah, batal FROM payroll_pinjaman WHERE id = $1 FOR UPDATE', [id]);
      if (!x) throw new AppError(404, 'NOT_FOUND', 'Kasbon tidak ditemukan.');
      if (x.batal) throw conflict('Kasbon ini sudah dihentikan.');
      if ((b.cicilan ?? 0) > x.jumlah) throw invalid('Tidak boleh melebihi jumlah kasbon', 'cicilan');
      await tx.query('UPDATE payroll_pinjaman SET cicilan = coalesce($2, cicilan), batal = $3 WHERE id = $1', [id, b.cicilan ?? null, b.batal ?? false]);
      await catat(tx, req, b.batal ? 'payroll_kasbon_hentikan' : 'payroll_kasbon_ubah', x.pegawai_id);
      await segarkan(tx);
    });
    res.status(204).end();
  }));

  /** Dipakai setelah HR & Keuangan memastikan langsung bahwa yang memegang akun ini memang orangnya. */
  r.post('/pegawai/:id/buka-slip', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    await db.transaction(async (tx) => {
      const x = await muatPegawai(tx, id);
      const [u] = await tx.query<{ ganti_password: boolean }>(`SELECT ganti_password FROM users WHERE id = $1 AND status = 'active' AND deleted_at IS NULL FOR UPDATE`, [x.user_id]);
      if (!u) throw conflict('Akunnya tidak aktif.');
      if (u.ganti_password) throw conflict('Orangnya belum mengganti password sementara. Minta ia masuk dan membuat passwordnya sendiri dulu.');
      await tx.query('UPDATE users SET slip_dibuka_at = now(), slip_dibuka_oleh = $2 WHERE id = $1', [x.user_id, actorOf(req).userId]);
      await catat(tx, req, 'slip_buka_kunci', id, { nama: x.nama });
    });
    res.status(204).end();
  }));

  /* ---------- pengaturan ---------- */
  r.get('/pengaturan', authorize('payroll', 'read'), h(async (req, res) => res.json({ ...(await pengaturanGaji(db)), canWrite: can(actorOf(req).roles, 'payroll', 'update') !== null })));
  r.put('/pengaturan', authorize('payroll', 'update'), h(async (req, res) => {
    const b = pengaturanSchema.parse(req.body);
    await db.transaction(async (tx) => {
      await tx.query(`INSERT INTO settings (key, value, updated_by) VALUES ('payroll',$1,$2) ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now(), updated_by = $2`, [JSON.stringify(b), actorOf(req).userId]);
      await catat(tx, req, 'payroll_pengaturan', 'pengaturan');
      await segarkan(tx);
    });
    res.status(204).end();
  }));

  /* ---------- slip orang lain dan baris tambahannya ---------- */
  r.get('/slip/:id', authorize('payroll', 'read'), h(async (req, res) => {
    const a = actorOf(req), s = await muatSlip(idSchema.parse(req.params.id), a.userId);
    if (!s) throw new AppError(404, 'NOT_FOUND', 'Slip tidak ditemukan.');
    if (!s.saya) await catatLihat(req, 'slip_lihat', s.id, { nama: s.nama, bulan: s.bulan });
    res.json({ ...s, canWrite: s.status === 'disiapkan' && can(a.roles, 'payroll', 'update') !== null });
  }));
  async function slipDisiapkan(tx: Db, slipId: string) {
    const [s] = await tx.query<{ payroll_id: string }>('SELECT payroll_id FROM payroll_slip WHERE id = $1', [slipId]);
    if (!s) throw new AppError(404, 'NOT_FOUND', 'Slip tidak ditemukan.');
    harusDisiapkan(await kunciPayroll(tx, s.payroll_id));
  }
  r.post('/slip/:id/baris', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const b = z.object({ jenis: z.enum(Object.keys(BARIS_GAJI) as [JenisBarisGaji, ...JenisBarisGaji[]], { error: 'Pilih jenisnya' }), arah: z.enum(['tambah', 'kurang']).optional(), keterangan: z.string({ error: 'Wajib diisi' }).trim().min(3, 'Minimal 3 karakter').max(150), jumlah: nominal(1) }).parse(req.body);
    const arah = b.jenis === 'koreksi' ? b.arah : b.jenis === 'pajak' || b.jenis === 'potongan' ? 'kurang' : 'tambah';
    if (!arah) throw invalid('Pilih menambah atau mengurangi', 'arah');
    await db.transaction(async (tx) => {
      await slipDisiapkan(tx, id);
      await tx.query('INSERT INTO payroll_baris (slip_id, arah, jenis, keterangan, jumlah, otomatis, created_by) VALUES ($1,$2,$3,$4,$5,false,$6)', [id, arah, b.jenis, b.keterangan, b.jumlah, actorOf(req).userId]);
      const [s] = await tx.query<JumlahSlip>(`${SLIP_SQL} WHERE s.id = $1`, [id, actorOf(req).userId]);
      if (arah === 'kurang' && lewatBatas(s!)) throw invalid(`Total potongan jadi ${rp(s!.kurang)}. Paling banyak ${MAKS_POTONGAN_PERSEN}% dari gaji bulan ini, yaitu ${rp(Math.floor((s!.tambah * MAKS_POTONGAN_PERSEN) / 100))}.`, 'jumlah');
      await catat(tx, req, 'slip_baris_tambah', id, { jenis: b.jenis });
    });
    res.status(201).json({ ok: true });
  }));
  r.delete('/slip/:id/baris/:bid', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    await db.transaction(async (tx) => {
      await slipDisiapkan(tx, id);
      const [x] = await tx.query<{ jenis: string }>('DELETE FROM payroll_baris WHERE id = $1 AND slip_id = $2 AND NOT otomatis RETURNING jenis', [idSchema.parse(req.params.bid), id]);
      if (!x) throw conflict('Baris ini dihitung portal, jadi tidak bisa dihapus di sini.');
      await catat(tx, req, 'slip_baris_hapus', id, { jenis: x.jenis });
    });
    res.status(204).end();
  }));

  /* ---------- payroll bulanan ---------- */
  const LIHAT = `SELECT p.id, p.bulan::text AS bulan, p.status, p.catatan, p.diajukan_oleh, du.name AS diajukan_nama, p.diajukan_at, uu.name AS umum_nama, p.umum_at, pu.name AS principal_nama, p.principal_at,
      p.pengeluaran_id, x.status AS status_bayar, x.nomor AS nomor_pengeluaran, (SELECT count(*)::int FROM payroll_slip s WHERE s.payroll_id = p.id) AS pegawai
    FROM payroll p LEFT JOIN users du ON du.id = p.diajukan_oleh LEFT JOIN users uu ON uu.id = p.umum_oleh LEFT JOIN users pu ON pu.id = p.principal_oleh LEFT JOIN pengeluaran x ON x.id = p.pengeluaran_id`;
  type Lihat = Payroll & { pengeluaran_id: string | null; status_bayar: string | null };
  /** Bagian yang masih bisa diputuskan akun ini. SA memutuskan semua; Principal tidak memutuskan slipnya sendiri atau yang ia ajukan. */
  const bolehPutus = (a: AuthContext, p: Payroll, adaUmum: boolean) => p.status === 'diajukan' && (a.roles.includes('SA') || (memutuskan(a) && !p.umum_at && adaUmum && p.diajukan_oleh !== a.userId));

  r.get('/', authorize('payroll', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query), a = actorOf(req);
    const [c] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM payroll');
    const items = await db.query<Lihat>(`${LIHAT} ORDER BY p.bulan DESC LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`);
    const [t] = await db.query<{ bulan: string; status: string }>('SELECT bulan::text AS bulan, status FROM payroll ORDER BY bulan DESC LIMIT 1');
    const ini = `${hariIni().slice(0, 7)}-01`, lanjut = t ? plusBulan(t.bulan, 1) : null;
    const canWrite = can(a.roles, 'payroll', 'create') !== null;
    // bulan berikutnya baru bisa dibuka setelah yang sebelumnya disetujui, supaya susulan dan cicilan selalu berurutan
    res.json({ ...paged(items, c!.n, pq), canWrite, pertama: !t, bisa_dibuka: canWrite && t?.status === 'disetujui' && lanjut! <= ini ? lanjut!.slice(0, 7) : null });
  }));

  r.post('/', authorize('payroll', 'create'), h(async (req, res) => {
    const b = z.object({ bulan }).parse(req.body);
    if (b.bulan > hariIni()) throw invalid('Bulan itu belum mulai.', 'bulan');
    const id = await db.transaction(async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext('payroll'))`);
      const [t] = await tx.query<{ bulan: string; status: string }>('SELECT bulan::text AS bulan, status FROM payroll ORDER BY bulan DESC LIMIT 1');
      if (t && t.bulan >= b.bulan) throw conflict(`Payroll ${bulanLabel(b.bulan)} sudah ada atau sudah lewat.`, 'bulan');
      if (t && t.status !== 'disetujui') throw conflict(`Selesaikan dulu payroll ${bulanLabel(t.bulan)}.`, 'bulan');
      if (t && plusBulan(t.bulan, 1) !== b.bulan) throw conflict(`Buka payroll ${bulanLabel(plusBulan(t.bulan, 1))} dulu, supaya tidak ada honor yang terlewat.`, 'bulan');
      if (!(await tx.query('SELECT 1 FROM payroll_pegawai LIMIT 1')).length) throw conflict('Isi data gaji pegawainya dulu.');
      if ((await tx.query(`SELECT 1 FROM pengeluaran WHERE kategori = 'gaji' AND periode = $1 AND status IN ('pending','approved','paid')`, [b.bulan])).length) throw conflict(`Gaji ${bulanLabel(b.bulan)} sudah tercatat di Pengeluaran. Mulai dari bulan berikutnya, atau batalkan catatan itu dulu.`, 'bulan');
      const [x] = await tx.query<{ id: string }>('INSERT INTO payroll (bulan, dibuka_oleh) VALUES ($1,$2) RETURNING id', [b.bulan, actorOf(req).userId]);
      await hitungPayroll(tx, await kunciPayroll(tx, x!.id));
      await catat(tx, req, 'payroll_buka', x!.id, { bulan: b.bulan });
      return x!.id;
    });
    res.status(201).json({ id });
  }));

  r.get('/:id', authorize('payroll', 'read'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    const [p] = await db.query<Lihat>(`${LIHAT} WHERE p.id = $1`, [id]);
    if (!p) throw new AppError(404, 'NOT_FOUND', 'Payroll tidak ditemukan.');
    const [slip, total] = await Promise.all([db.query<JumlahSlip>(`${SLIP_SQL} WHERE s.payroll_id = $1 ORDER BY s.nama, s.id`, [id, a.userId]), totalKeluar(db, id)]);
    const canWrite = can(a.roles, 'payroll', 'update') !== null;
    if (slip.some((x) => !x.saya)) await catatLihat(req, 'payroll_lihat', id, { bulan: p.bulan });
    res.json({
      ...p, slip: slip.map((x) => ({ ...x, lewat_batas: lewatBatas(x) })), total, peringatan: p.status === 'disetujui' ? null : await peringatan(db, p),
      boleh_ubah: canWrite && p.status === 'disiapkan', boleh_ajukan: canWrite && p.status === 'disiapkan' && hariIni() > akhirBulan(p.bulan), ajukan_mulai: plusBulan(p.bulan, 1),
      boleh_putus: bolehPutus(a, p, slip.some((x) => !x.oleh_sa)), tunggu_sa: p.status === 'diajukan' && !p.principal_at && slip.some((x) => x.oleh_sa),
      boleh_bayar: p.status_bayar === 'approved' && can(a.roles, 'bayar_pengeluaran', 'create') === 'all',
    });
  }));

  r.post('/:id/hitung', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    await db.transaction(async (tx) => { await hitungPayroll(tx, await kunciPayroll(tx, id)); await catat(tx, req, 'payroll_hitung', id); });
    res.status(204).end();
  }));

  r.delete('/:id', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    await db.transaction(async (tx) => {
      const p = await kunciPayroll(tx, id);
      harusDisiapkan(p);
      await tx.query('DELETE FROM payroll WHERE id = $1', [id]);
      await catat(tx, req, 'payroll_hapus', id, { bulan: p.bulan });
    });
    res.status(204).end();
  }));

  /** `total` = angka yang dilihat HR & Keuangan. Dihitung sekali lagi di sini; bila ternyata berubah, HR memeriksa dulu. */
  r.post('/:id/ajukan', authorize('payroll', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id), b = z.object({ total: z.number() }).parse(req.body);
    const berubah = await db.transaction(async (tx) => {
      const p = await kunciPayroll(tx, id);
      harusDisiapkan(p);
      if (hariIni() <= akhirBulan(p.bulan)) throw conflict(`${bulanLabel(p.bulan)} belum berakhir. Ajukan mulai tanggal 1 bulan berikutnya.`);
      await hitungPayroll(tx, p);
      if ((await totalKeluar(tx, id)) !== b.total) return true; // hitungan barunya tetap disimpan supaya langsung terlihat
      const slip = await tx.query<JumlahSlip>(`${SLIP_SQL} WHERE s.payroll_id = $1 ORDER BY s.nama`, [id, actorOf(req).userId]);
      const lewat = slip.filter(lewatBatas);
      if (lewat.length) throw conflict(`Potongan ${lewat.map((x) => x.nama).join(', ')} melebihi ${MAKS_POTONGAN_PERSEN}% dari gajinya. Kurangi potongan atau cicilannya dulu.`);
      if (!slip.some((x) => x.tambah > 0)) throw conflict('Belum ada gaji yang bisa diajukan.');
      // yang bulan ini tidak menerima apa pun tidak diberi slip kosong
      await tx.query('DELETE FROM payroll_slip s WHERE s.payroll_id = $1 AND NOT EXISTS (SELECT 1 FROM payroll_baris b WHERE b.slip_id = s.id)', [id]);
      await tx.query(`UPDATE payroll SET status = 'diajukan', catatan = NULL, diajukan_oleh = $2, diajukan_at = now(), umum_oleh = NULL, umum_at = NULL, principal_oleh = NULL, principal_at = NULL WHERE id = $1`, [id, actorOf(req).userId]);
      await catat(tx, req, 'payroll_ajukan', id, { bulan: p.bulan });
      return false;
    });
    if (berubah) throw conflict('Hitungannya berubah karena ada data baru, misalnya absensi yang baru diisi. Periksa lagi angkanya, lalu ajukan.');
    res.status(204).end();
  }));

  r.post('/:id/putus', authorize('payroll', 'read'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    const b = z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(300).optional() }).parse(req.body);
    if (!memutuskan(a)) throw forbidden('Payroll disetujui Principal, dan gaji Principal oleh SA.');
    if (b.decision === 'reject' && !b.reason) throw invalid('Tulis apa yang perlu diperbaiki.', 'reason');
    const sa = a.roles.includes('SA');
    await db.transaction(async (tx) => {
      const p = await kunciPayroll(tx, id);
      if (p.status !== 'diajukan') throw conflict('Payroll ini tidak sedang menunggu persetujuan.');
      if (!sa && p.diajukan_oleh === a.userId) throw forbidden('Anda tidak boleh menyetujui payroll yang Anda ajukan sendiri.');
      // peran bisa berubah sejak dihitung; slip penyetujunya sendiri tidak pernah ikut ia setujui
      if (!sa) await tx.query('UPDATE payroll_slip s SET oleh_sa = true FROM payroll_pegawai pg WHERE pg.id = s.pegawai_id AND s.payroll_id = $1 AND pg.user_id = $2', [id, a.userId]);
      const [ada] = await tx.query<{ umum: boolean; khusus: boolean }>(`SELECT ${adaSlip(false)} AS umum, ${adaSlip(true)} AS khusus FROM payroll p WHERE p.id = $1`, [id]);
      if (!bolehPutus(a, p, ada!.umum)) throw forbidden('Yang tersisa hanya gaji Principal, dan itu disetujui SA.');
      if (b.decision === 'reject') {
        await tx.query(`UPDATE payroll SET status = 'disiapkan', catatan = $2, umum_oleh = NULL, umum_at = NULL, principal_oleh = NULL, principal_at = NULL WHERE id = $1`, [id, b.reason]);
        await catat(tx, req, 'payroll_kembalikan', id, { bulan: p.bulan });
        return;
      }
      await tx.query(`UPDATE payroll SET umum_oleh = CASE WHEN $3 AND umum_at IS NULL THEN $2::uuid ELSE umum_oleh END, umum_at = CASE WHEN $3 THEN coalesce(umum_at, now()) ELSE umum_at END,
          principal_oleh = CASE WHEN $4 THEN $2::uuid ELSE principal_oleh END, principal_at = CASE WHEN $4 THEN now() ELSE principal_at END WHERE id = $1`, [id, a.userId, ada!.umum, sa && ada!.khusus]);
      await catat(tx, req, 'payroll_setujui', id, { bulan: p.bulan, bagian: sa ? 'semua' : 'selain Principal' });
      if (!sa && ada!.khusus) return;
      // semuanya sudah disetujui: totalnya masuk Pengeluaran sebagai satu angka tanpa nama, tanpa persetujuan kedua
      const total = await totalKeluar(tx, id);
      let keluar: string | null = null;
      if (total > 0) {
        const [x] = await tx.query<{ id: string }>(
          `INSERT INTO pengeluaran (nomor, kategori, keterangan, jumlah, sumber, periode, status, requested_by, decided_by, decided_at)
           VALUES ('EXP-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY') || '-' || lpad(nextval('pengeluaran_no_seq')::text, 6, '0'), 'gaji', $1, $2, 'rekening', $3, 'approved', $4, $5, now())
           ON CONFLICT (periode) WHERE kategori = 'gaji' AND status IN ('pending','approved','paid') DO NOTHING RETURNING id`, [`Gaji dan honor ${bulanLabel(p.bulan)}`, total, p.bulan, p.diajukan_oleh, a.userId]);
        if (!x) throw conflict(`Gaji ${bulanLabel(p.bulan)} sudah tercatat di Pengeluaran. Batalkan catatan itu dulu supaya tidak dobel.`);
        keluar = x.id;
      }
      await tx.query(`UPDATE payroll SET status = 'disetujui', pengeluaran_id = $2 WHERE id = $1`, [id, keluar]);
      await catat(tx, req, 'payroll_terbit', id, { bulan: p.bulan });
      await segarkanThr(tx); // rata-rata upah guru ikut bulan yang baru terbit ini
    });
    res.status(204).end();
  }));
  return r;
}
