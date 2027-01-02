import { can, canCreateRequest, canDecide, isApprover, JENIS_TARIF, labelTarif, PRIVAT, PRIVAT_SISA_INGAT, scopesOf, TIPE_BAYAR, TIPE_DAFTAR } from '@ecc/shared';
import { pertemuanSejakMulai } from './coding';
import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { likePattern, MAKS_UNDUH, offsetOf, paged, pageQuery, tanpaJumlah } from '../../core/paging';
import { authorize } from '../../core/rbac';
import { batas, batasSiswa, batasTagihan, bolehProgram, tahuJumlahSiswa } from '../../core/scope';
import { ruteSetujuiSemua } from '../../core/massal';
import { metodeBayar, tanggalBayar, tanggalId } from '../../core/validators';
import { koreksiRoutes } from '../kas/koreksi';
import { klaimRoutes } from './klaim';
import { cakupan, kartuBayaran } from './kartu';
import { bulanCuti } from '../cuti/tagihan';
import { BULAN, bukuUntuk, createPaketPrivat, jualBuku, KWITANSI_SQL, SISA_DITUTUP, tolakBilaAdaKabar, createCourseFee, createCourseFeeBulanan, defaultPeriode, findTarif, gantiLevel, isPlacement, masihGratis, aturDiskon, createUjianTagihan, kunciTagihan, nextNomor, periksaPilihanBuku, pilihanBukuSchema, privatDibeli, privatSisa, privatTerpakai, TAGIHAN_SEDIKIT_SQL, TAGIHAN_SQL, tanggalDaftar, TIPE_LABEL, type Enr } from './service';
import { assertLevelsValid, siswaHarusAktif } from '../siswa/service';

const idSchema = z.guid();
const tipeSchema = z.enum(TIPE_BAYAR);
const periodeSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])(-01)?$/, 'Format periode YYYY-MM');
const rupiah = z.coerce.number({ error: 'Harus berupa angka' }).int('Harus bilangan bulat').min(0, 'Tidak boleh negatif').max(10_000_000_000);
const actorOf = (req: Request) => req.auth!;
/** Diskon, buku gratis, mengubah dan membatalkan tagihan: SA, Admin, dan Koordinator Program di programnya. Yang menerima uang (Front Office) tidak. */
const bolehKeringanan = (req: Request) => !!can(actorOf(req).roles, 'keringanan', 'update');
const keringananOnly = (req: Request) => { if (!bolehKeringanan(req)) throw forbidden('Hanya Koordinator Program, Admin, atau SA yang dapat melakukan ini.'); };

export function keuanganRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  /** Tagihan yang boleh diakses untuk `aksi`. Di luar cakupannya dianggap tidak ada. Kunci barisnya lebih dulu bila akan diubah. */
  async function cekTagihan(d: Db, req: Request, id: string, modul: 'tagihan' | 'pembayaran' | 'keringanan') {
    const args: unknown[] = [id];
    const b = batasTagihan(actorOf(req), scopesOf(actorOf(req).roles, modul, 'update'), args);
    const [t] = await d.query(`SELECT 1 FROM (${TAGIHAN_SEDIKIT_SQL}) t WHERE t.id = $1 ${b ? `AND ${b}` : ''}`, args);
    if (!t) throw new AppError(404, 'NOT_FOUND', 'Tagihan tidak ditemukan.');
  }
  /** Siswa yang boleh dibuatkan tagihan: koordinator hanya siswa programnya. */
  async function cekSiswa(d: Db, req: Request, id: string) {
    const args: unknown[] = [id];
    const b = batasSiswa(actorOf(req), scopesOf(actorOf(req).roles, 'tagihan', 'create'), 's', args);
    const [s] = await d.query(`SELECT 1 FROM siswa s WHERE s.id = $1 ${b ? `AND ${b}` : ''}`, args);
    if (!s) throw new AppError(404, 'NOT_FOUND', 'Siswa tidak ditemukan.');
  }
  /** Program siswa (enrollment `e`) yang boleh ditagih pengguna ini. */
  const enrDitagih = (req: Request, args: unknown[]) => { const b = batas(actorOf(req), scopesOf(actorOf(req).roles, 'tagihan', 'create'), args, { program: 'e.program_id' }); return b ? `AND ${b}` : ''; };
  /** Enrollment yang boleh ditagih, dengan syarat tambahan atas `e`. */
  async function cekEnrollment(req: Request, eid: string, syarat = 'true') {
    const args: unknown[] = [eid];
    const [e] = await db.query<{ program_id: number; level_id: string; siswa_id: string; siswa_status: string }>(`SELECT e.program_id, e.level_id, e.siswa_id, (SELECT s.status FROM siswa s WHERE s.id = e.siswa_id) AS siswa_status FROM enrollment e WHERE e.id = $1 AND e.status = 'active' AND ${syarat} ${enrDitagih(req, args)}`, args);
    if (!e) throw new AppError(404, 'NOT_FOUND', 'Program aktif siswa tidak ditemukan.');
    siswaHarusAktif(e.siswa_status);
    return e;
  }

  /* ===================== TARIF ===================== */
  const tarifSchema = z.object({ program_id: z.coerce.number().int().positive(), level_id: idSchema.nullable().optional(), tipe: z.enum(JENIS_TARIF), harga: rupiah });
  const TANPA_LEVEL = `'00000000-0000-0000-0000-000000000000'::uuid`;
  async function periksaTarif(req: Request, b: { program_id: number; level_id?: string | null }) {
    if (!bolehProgram(actorOf(req), 'tarif', 'create', b.program_id)) throw invalid('Program ini di luar yang Anda pegang.', 'program_id');
    const [prog] = await db.query('SELECT 1 FROM programs WHERE id = $1', [b.program_id]);
    if (!prog) throw invalid('Program tidak ditemukan.', 'program_id');
    if (b.level_id) {
      const [lv] = await db.query('SELECT 1 FROM levels WHERE id = $1 AND program_id = $2', [b.level_id, b.program_id]);
      if (!lv) throw invalid('Level bukan bagian dari program ini.', 'level_id');
    }
  }
  const pasangTarif = async (d: Db, b: { program_id: number; level_id?: string | null; tipe: string; harga: number }, oleh: string | null) => (await d.query<{ id: string }>(
    `INSERT INTO tarif (program_id, level_id, tipe, harga, created_by) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (program_id, COALESCE(level_id, ${TANPA_LEVEL}), tipe) DO UPDATE SET harga = EXCLUDED.harga, updated_at = now(), created_by = EXCLUDED.created_by
     RETURNING id`, [b.program_id, b.level_id ?? null, b.tipe, b.harga, oleh]))[0]!.id;

  r.get('/tarif', authorize('tarif', 'read'), h(async (req, res) => {
    const args: unknown[] = [];
    const b = batas(actorOf(req), req.scopes!, args, { program: 't.program_id' });
    const items = await db.query(
      `SELECT t.id, t.program_id, p.name AS program, t.level_id, l.nama AS level, t.tipe, t.harga::float8 AS harga
         FROM tarif t JOIN programs p ON p.id = t.program_id LEFT JOIN levels l ON l.id = t.level_id ${b ? `WHERE ${b}` : ''} ORDER BY p.id, l.urutan NULLS FIRST, t.tipe`, args);
    const roles = actorOf(req).roles;
    const langsung = !!can(roles, 'tarif', 'update');
    // canWrite = langsung berlaku; canPropose = diajukan dan menunggu Principal
    res.json({ items, canWrite: langsung, canPropose: !langsung && !!can(roles, 'tarif', 'create'), canDecide: isApprover(roles, 'tarif') });
  }));

  r.put('/tarif', authorize('tarif', 'update'), h(async (req, res) => {
    const b = tarifSchema.parse(req.body);
    await periksaTarif(req, b);
    const id = await pasangTarif(db, b, actorOf(req).userId);
    await audit(db, { actorId: actorOf(req).userId, action: 'tarif_set', entity: 'tarif', entityId: id, meta: b, ip: req.ip });
    res.status(204).end();
  }));

  /* usulan tarif: berlaku setelah disetujui Principal, Admin, atau SA. harga null = usulan menghapus tarif itu */
  const USULAN = `SELECT u.id, u.program_id, p.name AS program, u.level_id, l.nama AS level, u.tipe, u.harga::float8 AS harga, u.harga_lama::float8 AS harga_lama, u.status, u.reason, u.requested_by,
      ru.name AS requested_by_name, du.name AS decided_by_name, u.created_at, u.decided_at
    FROM tarif_usulan u JOIN programs p ON p.id = u.program_id LEFT JOIN levels l ON l.id = u.level_id LEFT JOIN users ru ON ru.id = u.requested_by LEFT JOIN users du ON du.id = u.decided_by`;
  const penyetujuTarif: RequestHandler = (req, _res, next) => next(isApprover(actorOf(req).roles, 'tarif') ? undefined : forbidden('Usulan tarif disetujui Principal, Admin, atau SA.'));

  r.get('/tarif/usulan', authorize('tarif', 'read'), h(async (req, res) => {
    const a = actorOf(req);
    if (!isApprover(a.roles, 'tarif') && !canCreateRequest(a.roles, 'tarif')) throw forbidden();
    const args: unknown[] = [];
    const b = batas(a, req.scopes!, args, { program: 'u.program_id' });
    const items = await db.query<{ status: string; requested_by: string | null }>(`${USULAN} WHERE (u.status = 'pending' OR u.created_at > now() - interval '90 days') ${b ? `AND ${b}` : ''} ORDER BY (u.status = 'pending') DESC, CASE WHEN u.status = 'pending' THEN u.created_at END, u.created_at DESC LIMIT 50`, args);
    res.json({ items: items.map((x) => ({ ...x, milik: x.requested_by === a.userId, boleh: x.status === 'pending' && canDecide({ id: a.userId, roles: a.roles }, 'tarif', x.requested_by ?? '').allowed })) });
  }));

  r.post('/tarif/usulan', authorize('tarif', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    if (!a.roles.includes('SA') && !canCreateRequest(a.roles, 'tarif')) throw forbidden();
    const b = tarifSchema.extend({ harga: rupiah.nullable() }).parse(req.body);
    await periksaTarif(req, b);
    const [kini] = await db.query<{ harga: number }>(`SELECT harga::float8 AS harga FROM tarif WHERE program_id = $1 AND COALESCE(level_id, ${TANPA_LEVEL}) = COALESCE($2::uuid, ${TANPA_LEVEL}) AND tipe = $3`, [b.program_id, b.level_id ?? null, b.tipe]);
    if ((kini?.harga ?? null) === b.harga) throw invalid(b.harga === null ? 'Tarif ini belum ada.' : 'Harganya sama dengan yang berlaku sekarang.', 'harga');
    const [row] = await db.query<{ id: string }>(
      `INSERT INTO tarif_usulan (program_id, level_id, tipe, harga, harga_lama, requested_by) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (program_id, COALESCE(level_id, ${TANPA_LEVEL}), tipe) WHERE status = 'pending' DO NOTHING RETURNING id`, [b.program_id, b.level_id ?? null, b.tipe, b.harga, kini?.harga ?? null, a.userId]);
    if (!row) throw conflict('Masih ada usulan yang menunggu untuk tarif ini.');
    await audit(db, { actorId: a.userId, action: 'tarif_usul', entity: 'tarif', entityId: row.id, meta: b, ip: req.ip });
    res.status(201).json({ id: row.id });
  }));

  async function putuskanTarif(req: Request, id: string, b: { decision: 'approve' | 'reject'; reason?: string }) {
    const a = actorOf(req);
    if (b.decision === 'reject' && !b.reason) throw invalid('Alasan penolakan wajib diisi.', 'reason');
    await db.transaction(async (tx) => {
      const [u] = await tx.query<{ program_id: number; level_id: string | null; tipe: string; harga: number | null; status: string; requested_by: string | null }>(
        'SELECT program_id, level_id, tipe, harga::float8 AS harga, status, requested_by FROM tarif_usulan WHERE id = $1 FOR UPDATE', [id]);
      if (!u) throw new AppError(404, 'NOT_FOUND', 'Usulan tarif tidak ditemukan.');
      if (u.status !== 'pending') throw conflict('Usulan ini sudah diproses.');
      const chk = canDecide({ id: a.userId, roles: a.roles }, 'tarif', u.requested_by ?? '');
      if (!chk.allowed) throw forbidden(chk.reason === 'SELF_APPROVAL' ? 'Anda tidak boleh menyetujui usulan sendiri.' : 'Usulan tarif disetujui Principal, Admin, atau SA.');
      if (b.decision === 'approve') {
        if (u.harga === null) await tx.query(`DELETE FROM tarif WHERE program_id = $1 AND COALESCE(level_id, ${TANPA_LEVEL}) = COALESCE($2::uuid, ${TANPA_LEVEL}) AND tipe = $3`, [u.program_id, u.level_id, u.tipe]);
        else await pasangTarif(tx, { ...u, harga: u.harga }, u.requested_by);
      }
      await tx.query('UPDATE tarif_usulan SET status = $2, reason = $3, decided_by = $4, decided_at = now() WHERE id = $1', [id, b.decision === 'approve' ? 'approved' : 'rejected', b.reason ?? null, a.userId]);
      await audit(tx, { actorId: a.userId, action: `tarif_usul_${b.decision}`, entity: 'tarif', entityId: id, meta: { ...u, alasan: b.reason }, ip: req.ip });
    });
  }
  ruteSetujuiSemua(r, '/tarif/usulan', {
    izin: [penyetujuTarif],
    daftar: async (req) => {
      const a = actorOf(req);
      const rows = await db.query<{ id: string; program: string; level: string | null; tipe: string; harga: number | null; harga_lama: number | null; requested_by: string | null }>(`${USULAN} WHERE u.status = 'pending' ORDER BY u.created_at, u.id`);
      const rp = (n: number | null) => (n === null ? 'tidak ada' : `Rp ${n.toLocaleString('id-ID')}`);
      return rows.map((u) => ({ id: u.id, judul: `${u.program}, ${u.level ?? 'semua level'}, ${labelTarif(u.tipe)}`, ket: `${rp(u.harga_lama)} menjadi ${rp(u.harga)}`, boleh: canDecide({ id: a.userId, roles: a.roles }, 'tarif', u.requested_by ?? '').allowed }));
    },
    setujui: (req, id) => putuskanTarif(req, id, { decision: 'approve' }),
  });
  r.post('/tarif/usulan/:id/decide', penyetujuTarif, h(async (req, res) => {
    await putuskanTarif(req, idSchema.parse(req.params.id), z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(300).optional() }).parse(req.body));
    res.status(204).end();
  }));
  r.post('/tarif/usulan/:id/cancel', h(async (req, res) => {
    const rows = await db.query(`UPDATE tarif_usulan SET status = 'cancelled', decided_at = now() WHERE id = $1 AND requested_by = $2 AND status = 'pending' RETURNING id`, [idSchema.parse(req.params.id), actorOf(req).userId]);
    if (!rows.length) throw new AppError(404, 'NOT_FOUND', 'Usulan tidak ditemukan.');
    res.status(204).end();
  }));

  r.delete('/tarif/:id', authorize('tarif', 'delete'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    await db.query('DELETE FROM tarif WHERE id = $1', [id]);
    await audit(db, { actorId: actorOf(req).userId, action: 'tarif_hapus', entity: 'tarif', entityId: id, ip: req.ip });
    res.status(204).end();
  }));

  /* ===================== TAGIHAN ===================== */
  const TELAT = `t.jatuh_tempo < ((now() AT TIME ZONE 'Asia/Jakarta')::date)::text`;
  /**
   * Tagihan `t` yang boleh dilihat tanpa menyebut siswanya. Front Office melayani satu siswa tiap kali, jadi ia mencari siswanya dulu
   * atau mengetik nomornya; daftar lengkap hanya untuk yang mengelola keuangan (hak unduh_tagihan). null = semuanya.
   */
  const batasDaftar = (req: Request, args: unknown[]) => (req.scope === 'own' ? null : batasTagihan(actorOf(req), scopesOf(actorOf(req).roles, 'unduh_tagihan', 'read'), args));
  const perSiswa = (req: Request) => req.scope !== 'own' && !can(actorOf(req).roles, 'unduh_tagihan', 'read');
  const HARI_INI = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;
  const saringan = z.object({ status: z.enum(['belum_bayar', 'sebagian', 'lunas', 'batal', 'belum_lunas', 'terlambat']).optional(), jenis: z.enum(['course_fee', 'buku', 'ujian', 'registrasi', 'lainnya']).optional(), siswa_id: idSchema.optional() });
  function saringTagihan(req: Request, q: string, f: z.infer<typeof saringan>) {
    const args: unknown[] = [];
    const w: string[] = [];
    const bt = batasTagihan(actorOf(req), req.scopes!, args);
    if (bt) w.push(bt);
    if (q) { args.push(likePattern(q)); w.push(`(t.nomor ILIKE $${args.length} OR t.siswa_nama ILIKE $${args.length} OR t.no_induk ILIKE $${args.length} OR t.deskripsi ILIKE $${args.length})`); }
    if (f.status === 'belum_lunas') w.push(`t.status IN ('belum_bayar','sebagian')`);
    else if (f.status === 'terlambat') w.push(`t.status IN ('belum_bayar','sebagian') AND ${TELAT}`);
    else if (f.status) { args.push(f.status); w.push(`t.status = $${args.length}`); }
    if (f.jenis) { args.push(f.jenis); w.push(`t.jenis = $${args.length}`); }
    if (f.siswa_id) { args.push(f.siswa_id); w.push(`t.siswa_id = $${args.length}`); }
    return { where: w.length ? `WHERE ${w.join(' AND ')}` : '', args };
  }
  /** Unduhan tagihan sesuai saringan yang aktif, sebatas program yang dipegang. Tercatat di Riwayat perubahan. */
  r.get('/tagihan/unduh', authorize('unduh_tagihan', 'read'), h(async (req, res) => {
    const { q } = pageQuery.parse(req.query);
    const f = saringan.parse(req.query);
    const { where, args } = saringTagihan(req, q, f);
    const items = await db.query(
      `SELECT t.nomor, t.siswa_nama, t.no_induk, t.jenis, t.deskripsi, t.jumlah, t.dibayar, t.sisa, t.jatuh_tempo, t.status FROM (${TAGIHAN_SQL}) t ${where} ORDER BY t.created_at DESC, t.nomor DESC LIMIT ${MAKS_UNDUH}`, args);
    await audit(db, { actorId: actorOf(req).userId, action: 'unduh_tagihan', entity: 'tagihan', meta: { baris: items.length, status: f.status ?? 'semua', jenis: f.jenis ?? 'semua' }, ip: req.ip });
    res.json({ items, maks: MAKS_UNDUH });
  }));

  r.get('/tagihan', authorize('tagihan', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const f = saringan.parse(req.query);
    const { where: w0, args } = saringTagihan(req, pq.q, f);
    const bd = f.siswa_id ? null : batasDaftar(req, args);
    const where = bd ? `${w0 ? `${w0} AND` : 'WHERE'} (${bd} OR t.nomor = $${args.push(pq.q)})` : w0;
    // terbaru dulu. Siswa, tagihan satu siswa, dan saringan belum lunas dipakai untuk membayar atau menagih: yang belum lunas di atas, mulai dari jatuh tempo paling lama
    const menagih = req.scope === 'own' || !!f.siswa_id || f.status === 'belum_lunas' || f.status === 'terlambat';
    const urut = `${menagih ? `(t.status IN ('belum_bayar','sebagian')) DESC, CASE WHEN t.status IN ('belum_bayar','sebagian') THEN t.jatuh_tempo END ASC, ` : ''}t.created_at DESC, t.nomor DESC`;
    // satu kali baca untuk jumlah, total, dan urutannya; rincian hanya dibaca untuk halaman yang tampil
    const [{ ids, n, total_sisa, telat_n, telat_sisa }] = await db.query<{ ids: string[]; n: number; total_sisa: number; telat_n: number; telat_sisa: number }>(
      `WITH t AS MATERIALIZED (SELECT t.id, t.nomor, t.status, t.sisa, t.jatuh_tempo, t.created_at FROM (${req.scope === 'own' || f.siswa_id ? TAGIHAN_SEDIKIT_SQL : TAGIHAN_SQL}) t ${where})
       SELECT count(*)::int AS n, COALESCE(sum(CASE WHEN t.status IN ('belum_bayar','sebagian') THEN t.sisa END), 0)::float8 AS total_sisa,
              count(*) FILTER (WHERE t.status IN ('belum_bayar','sebagian') AND ${TELAT})::int AS telat_n,
              COALESCE(sum(t.sisa) FILTER (WHERE t.status IN ('belum_bayar','sebagian') AND ${TELAT}), 0)::float8 AS telat_sisa,
              ARRAY(SELECT t.id FROM t ORDER BY ${urut} LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)})::text[] AS ids FROM t`, args) as any;
    // total uang semua siswa bukan untuk Front Office; total satu siswa tetap perlu saat menerima pembayarannya
    const rekap = req.scope === 'own' || !!f.siswa_id || !!can(actorOf(req).roles, 'unduh_tagihan', 'read');
    const items = ids.length ? await db.query(`SELECT t.* FROM (${TAGIHAN_SEDIKIT_SQL}) t WHERE t.id = ANY($1::uuid[]) ORDER BY array_position($1::uuid[], t.id)`, [ids]) : [];
    const kl = ids.length ? await db.query<{ tagihan_id: string; status: string; alasan_tolak: string | null }>(
      `SELECT DISTINCT ON (tagihan_id) tagihan_id, status, alasan_tolak FROM pembayaran_klaim WHERE tagihan_id = ANY($1::uuid[]) ORDER BY tagihan_id, created_at DESC`, [ids]) : [];
    const klMap = new Map(kl.map((k) => [k.tagihan_id, k]));
    res.json({ ...paged(items.map((x: any) => ({ ...untukPembaca(x, req), klaim_status: klMap.get(x.id)?.status ?? null, klaim_alasan: klMap.get(x.id)?.alasan_tolak ?? null })), n, pq), ...(rekap ? { total_sisa, telat_n, telat_sisa } : { total_sisa: null, telat_n: null, telat_sisa: null }), pilih_siswa: perSiswa(req), ...hak(req) });
  }));

  /** canWrite = membuat tagihan, canPay = mencatat uang yang diterima, isAdmin = diskon, ubah, dan batal (nama lama, masih dibaca tab portal yang belum dimuat ulang). */
  const hak = (req: Request) => ({ canWrite: !!can(actorOf(req).roles, 'tagihan', 'create'), canPay: !!can(actorOf(req).roles, 'pembayaran', 'create'), isAdmin: bolehKeringanan(req) });
  /** Alasan diskon adalah catatan internal; siswa hanya melihat potongannya. */
  const untukPembaca = ({ siswa_user_id: _u, diskon_alasan, ...x }: any, req: Request) => (req.scope === 'own' ? x : { ...x, diskon_alasan });

  /** Alasan koreksi dan koreksi yang belum disetujui juga catatan internal. */
  const kwitansiUntukPembaca = ({ menunggu_koreksi, ...x }: any, req: Request) => (req.scope !== 'own' ? { ...x, menunggu_koreksi } : x.jenis_koreksi ? { ...x, catatan: null } : x);

  /** Tagihan `t` punya uang kembali yang tidak dibatalkan lagi. */
  const ADA_UANG_KEMBALI = `EXISTS (SELECT 1 FROM pembayaran pk JOIN koreksi_kas kk ON kk.id = pk.koreksi_id AND kk.jenis = 'uang_kembali' WHERE pk.tagihan_id = t.id
    AND NOT EXISTS (SELECT 1 FROM koreksi_kas kx WHERE kx.pembayaran_id = pk.id AND kx.jenis = 'salah_catat' AND kx.status = 'approved'))`;
  async function loadOne(req: Request, id: string) {
    const args: unknown[] = [id];
    const bt = batasTagihan(actorOf(req), req.scopes!, args);
    const [t] = await db.query<any>(`SELECT t.* FROM (${TAGIHAN_SEDIKIT_SQL}) t WHERE t.id = $1 ${bt ? `AND ${bt}` : ''}`, args);
    if (!t) throw new AppError(404, 'NOT_FOUND', 'Tagihan tidak ditemukan.');
    return untukPembaca(t, req);
  }

  klaimRoutes(db, r, loadOne, cekTagihan);
  koreksiRoutes(db, r);

  r.get('/tagihan/:id', authorize('tagihan', 'read'), h(async (req, res) => {
    const t = await loadOne(req, idSchema.parse(req.params.id));
    res.json({ ...t, tanggal_daftar: await tanggalDaftar(db, t.siswa_id), pembayaran: (await db.query(`SELECT p.* FROM (${KWITANSI_SQL}) p WHERE p.tagihan_id = $1 ORDER BY p.urut`, [t.id])).map((x) => kwitansiUntukPembaca(x, req)) });
  }));

  /** Daftar kwitansi: satu baris per pembayaran, terbaru dulu. Uang kembali dan pembaliknya bukan kwitansi, jadi hanya tampil di rincian tagihan. Siswa hanya melihat miliknya. */
  r.get('/kwitansi', authorize('pembayaran', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const f = z.object({ metode: metodeBayar.optional(), siswa_id: idSchema.optional() }).parse(req.query);
    const args: unknown[] = [];
    const w = ['p.jumlah > 0', 'NOT p.pemulihan'];
    const bt = batasTagihan(actorOf(req), req.scopes!, args);
    if (bt) w.push(bt);
    if (f.siswa_id) w.push(`t.siswa_id = $${args.push(f.siswa_id)}`);
    const bd = f.siswa_id ? null : batasDaftar(req, args);
    // yang diterima atau dicatat hari ini, supaya pembayaran yang tanggalnya mundur tetap bisa dicetak kwitansinya
    if (bd) w.push(`(${bd} OR p.tanggal = ${HARI_INI}::text OR (p.created_at AT TIME ZONE 'Asia/Jakarta')::date = ${HARI_INI} OR p.nomor = $${args.push(pq.q)})`);
    if (f.metode) { args.push(f.metode); w.push(`p.metode = $${args.length}`); }
    if (pq.q) { args.push(likePattern(pq.q)); w.push(`(p.nomor ILIKE $${args.length} OR t.siswa_nama ILIKE $${args.length} OR t.no_induk ILIKE $${args.length} OR t.deskripsi ILIKE $${args.length})`); }
    // nomor kwitansi dihitung per tagihan, jadi untuk satu siswa cukup dari tagihannya sendiri
    if (req.scope === 'own' || f.siswa_id) {
      const milik = await db.query<{ id: string }>(`SELECT t.id FROM tagihan t JOIN siswa s ON s.id = t.siswa_id WHERE ${f.siswa_id ? 's.id' : 's.user_id'} = $1`, [f.siswa_id ?? actorOf(req).userId]);
      w.push(`p.tagihan_id = ANY($${args.push(milik.map((x) => x.id))}::uuid[])`);
    }
    // satu kali baca untuk jumlah dan urutannya; rincian hanya dibaca untuk halaman yang tampil
    const [c] = await db.query<{ n: number; ids: string[] }>(
      `WITH x AS MATERIALIZED (SELECT p.id, p.tanggal, p.created_at, p.nomor FROM (${KWITANSI_SQL}) p JOIN (${TAGIHAN_SQL}) t ON t.id = p.tagihan_id WHERE ${w.join(' AND ')})
       SELECT count(*)::int AS n, ARRAY(SELECT x.id FROM x ORDER BY x.tanggal DESC, x.created_at DESC, x.nomor DESC LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)})::text[] AS ids FROM x`, args);
    const induk = c!.ids.length ? (await db.query<{ id: string }>('SELECT DISTINCT tagihan_id AS id FROM pembayaran WHERE id = ANY($1::uuid[])', [c!.ids])).map((x) => x.id) : [];
    const items = induk.length ? await db.query(
      `SELECT p.*, t.siswa_nama, t.no_induk, t.deskripsi, t.jumlah AS total_tagihan FROM (${KWITANSI_SQL}) p JOIN (${TAGIHAN_SEDIKIT_SQL}) t ON t.id = p.tagihan_id
        WHERE p.tagihan_id = ANY($1::uuid[]) AND p.id = ANY($2::uuid[]) ORDER BY array_position($2::uuid[], p.id)`, [induk, c!.ids]) : [];
    res.json({ ...paged(items.map((x) => kwitansiUntukPembaca(x, req)), c!.n, pq), hari_ini: perSiswa(req) && !f.siswa_id });
  }));

  /** Kartu bayaran 12 bulan. Siswa membuka miliknya sendiri tanpa id; staf menyebut siswanya. */
  r.get(['/kartu', '/kartu/:siswaId'], authorize('tagihan', 'read'), h(async (req, res) => {
    const { tahun } = z.object({ tahun: z.coerce.number().int().min(2000).max(2100).optional() }).parse(req.query);
    let id = req.params.siswaId ? idSchema.parse(req.params.siswaId) : null;
    if (req.scope === 'own') {
      const [s] = await db.query<{ id: string }>('SELECT id FROM siswa WHERE user_id = $1', [actorOf(req).userId]);
      if (!s || (id && id !== s.id)) throw new AppError(404, 'NOT_FOUND', 'Siswa tidak ditemukan.');
      id = s.id;
    }
    if (!id) throw invalid('Pilih siswa terlebih dahulu.', 'siswa_id');
    if (req.scope !== 'own') {
      const args: unknown[] = [id];
      const b = batasSiswa(actorOf(req), req.scopes!, 's', args);
      if (!(await db.query(`SELECT 1 FROM siswa s WHERE s.id = $1 ${b ? `AND ${b}` : ''}`, args)).length) throw new AppError(404, 'NOT_FOUND', 'Siswa tidak ditemukan.');
    }
    const k = await kartuBayaran(db, id, tahun, { auth: actorOf(req), scopes: req.scopes! });
    res.json({ ...k, tagihan: k.tagihan.map((t) => untukPembaca(t, req)), ...hak(req) });
  }));

  const createSchema = z.discriminatedUnion('jenis', [
    z.object({ jenis: z.literal('course_fee'), siswa_id: idSchema, enrollment_id: idSchema, tipe: z.enum(TIPE_DAFTAR), /** tidak dipakai untuk paket privat */ periode: periodeSchema.optional() }),
    z.object({ jenis: z.literal('buku'), siswa_id: idSchema, items: z.array(z.object({ buku_id: idSchema, qty: z.coerce.number().int().min(1, 'Minimal 1').max(100) }))
      .min(1, 'Pilih minimal satu buku').max(20).refine((x) => new Set(x.map((i) => i.buku_id)).size === x.length, 'Ada buku yang dipilih dua kali') }),
    z.object({ jenis: z.literal('ujian'), siswa_id: idSchema, ujian_id: idSchema }),
    z.object({ jenis: z.literal('lainnya'), siswa_id: idSchema, keterangan: z.string({ error: 'Wajib diisi' }).trim().min(3, 'Minimal 3 karakter').max(150),
      jumlah: rupiah.refine((v) => v > 0, 'Harus lebih dari 0'), jatuh_tempo: tanggalId.optional(), program_id: z.number().int().positive().nullable().optional() }),
  ]);
  /** Dibayar lunas saat itu juga. `total` = angka yang dilihat staf, supaya perubahan harga tidak tercatat diam-diam. */
  const bayarSchema = z.object({ metode: metodeBayar, tanggal: tanggalBayar.optional(), total: rupiah }).optional();

  /** Program untuk tagihan lain-lain: yang dipilih, atau satu-satunya program aktif siswa itu yang boleh ditagih. null = untuk semua programnya. */
  async function programLainnya(tx: Db, req: Request, siswaId: string, pilihan?: number | null): Promise<number | null> {
    const args: unknown[] = [siswaId];
    const punya = (await tx.query<{ program_id: number }>(`SELECT DISTINCT e.program_id FROM enrollment e WHERE e.siswa_id = $1 AND e.status = 'active' ${enrDitagih(req, args)}`, args)).map((x) => x.program_id);
    if (pilihan != null) {
      if (!punya.includes(pilihan)) throw invalid('Siswa tidak aktif di program ini.', 'program_id');
      return pilihan;
    }
    if (punya.length === 1) return punya[0]!;
    if (can(actorOf(req).roles, 'tagihan', 'create') !== 'all') throw invalid('Pilih program untuk tagihan ini.', 'program_id');
    return null;
  }

  r.post('/tagihan', authorize('tagihan', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    const lama = req.body?.jenis === 'buku' && !req.body.items && req.body.buku_id; // satu buku tanpa daftar
    const b = createSchema.parse(lama ? { ...req.body, items: [{ buku_id: req.body.buku_id, qty: req.body.qty }] } : req.body);
    const bayar = bayarSchema.parse(req.body.bayar);
    if (bayar && !can(a.roles, 'pembayaran', 'create')) throw forbidden('Peran Anda tidak boleh mencatat pembayaran.');
    await cekSiswa(db, req, b.siswa_id);
    const ids = await db.transaction(async (tx) => {
      const [s] = await tx.query('SELECT 1 FROM siswa WHERE id = $1 AND status = $2', [b.siswa_id, 'active']);
      if (!s) throw invalid('Siswa tidak ditemukan atau tidak aktif.', 'siswa_id');
      const ids: string[] = [];
      if (b.jenis === 'course_fee') {
        const args: unknown[] = [b.enrollment_id, b.siswa_id];
        const [e] = await tx.query<any>(
          `SELECT e.id, e.siswa_id, e.program_id, e.level_id, e.gratis, p.name AS program, l.nama AS level
             FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
            WHERE e.id = $1 AND e.siswa_id = $2 AND e.status = 'active' ${enrDitagih(req, args)}`, args);
        if (!e) throw invalid('Program aktif siswa tidak ditemukan.', 'enrollment_id');
        if (b.tipe === PRIVAT) ids.push(await createPaketPrivat(tx, { enrollment: e, actor: a.userId }));
        else {
          if (!b.periode) throw invalid('Wajib diisi', 'periode');
          ids.push((await createCourseFee(tx, { enrollment: e, tipe: b.tipe, periode: b.periode, actor: a.userId }))!);
        }
      } else if (b.jenis === 'buku') {
        const buku = await tx.query<{ program_id: number | null }>('SELECT program_id FROM buku WHERE id = ANY($1::uuid[])', [b.items.map((x) => x.buku_id)]);
        if (buku.some((x) => !bolehProgram(a, 'tagihan', 'create', x.program_id))) throw invalid('Ada buku dari program yang tidak Anda pegang.', 'items');
        // urutan id yang tetap, supaya dua penjualan bersamaan tidak saling mengunci stok
        for (const x of [...b.items].sort((p, q) => p.buku_id.localeCompare(q.buku_id))) ids.push(await jualBuku(tx, b.siswa_id, x, a.userId));
      } else if (b.jenis === 'lainnya') {
        const daftar = await tanggalDaftar(tx, b.siswa_id);
        if (b.jatuh_tempo && b.jatuh_tempo < daftar) throw invalid(`Jatuh tempo tidak boleh sebelum siswa mendaftar (${daftar.split('-').reverse().join('/')}).`, 'jatuh_tempo');
        const [row] = await tx.query<{ id: string }>(
          `INSERT INTO tagihan (nomor, siswa_id, jenis, deskripsi, jumlah_kotor, jumlah, jatuh_tempo, created_by, program_id)
           VALUES ($1,$2,'lainnya',$3,$4::bigint,$4::bigint,COALESCE($5::date,(now() AT TIME ZONE 'Asia/Jakarta')::date + 7),$6,$7) RETURNING id`,
          [await nextNomor(tx), b.siswa_id, b.keterangan, b.jumlah, b.jatuh_tempo ?? null, a.userId, await programLainnya(tx, req, b.siswa_id, b.program_id)]);
        ids.push(row!.id);
      } else {
        const [u] = await tx.query<{ program_id: number }>('SELECT program_id FROM ujian WHERE id = $1', [b.ujian_id]);
        if (!u || !bolehProgram(a, 'tagihan', 'create', u.program_id)) throw invalid('Ujian tidak ditemukan.', 'ujian_id');
        const [p] = await tx.query('SELECT 1 FROM ujian_peserta WHERE ujian_id = $1 AND siswa_id = $2', [b.ujian_id, b.siswa_id]);
        if (!p) throw invalid('Siswa belum terdaftar sebagai peserta ujian ini.', 'ujian_id');
        const tid = await createUjianTagihan(tx, b.siswa_id, b.ujian_id, a.userId);
        if (!tid) throw conflict('Ujian ini gratis atau tagihannya sudah ada.', 'ujian_id');
        ids.push(tid);
      }
      for (const tid of ids) await audit(tx, { actorId: a.userId, action: 'tagihan_buat', entity: 'tagihan', entityId: tid, meta: { jenis: b.jenis, ...(b.jenis === 'lainnya' ? { jumlah: b.jumlah } : {}) }, ip: req.ip });
      if (bayar) {
        const baru = await tx.query<{ id: string; jumlah: number }>('SELECT id, jumlah::float8 AS jumlah FROM tagihan WHERE id = ANY($1::uuid[])', [ids]);
        const total = baru.reduce((n, t) => n + t.jumlah, 0);
        if (total !== bayar.total) throw conflict(`Totalnya sekarang Rp ${total.toLocaleString('id-ID')}. Muat ulang harganya, lalu coba lagi.`, 'total');
        for (const t of baru.filter((x) => x.jumlah > 0)) {
          await tx.query(`INSERT INTO pembayaran (tagihan_id, jumlah, metode, tanggal, dicatat_oleh) VALUES ($1,$2,$3,COALESCE($4::date,(now() AT TIME ZONE 'Asia/Jakarta')::date),$5)`,
            [t.id, t.jumlah, bayar.metode, bayar.tanggal ?? null, a.userId]);
          await audit(tx, { actorId: a.userId, action: 'pembayaran_catat', entity: 'tagihan', entityId: t.id, meta: { jumlah: t.jumlah, metode: bayar.metode }, ip: req.ip });
        }
      }
      return ids;
    });
    const kwitansi = bayar ? await db.query(
      `SELECT p.*, t.siswa_nama, t.no_induk, t.deskripsi, t.jumlah AS total_tagihan FROM (${KWITANSI_SQL}) p JOIN (${TAGIHAN_SEDIKIT_SQL}) t ON t.id = p.tagihan_id WHERE p.tagihan_id = ANY($1::uuid[]) ORDER BY t.nomor`, [ids]) : [];
    res.status(201).json({ id: ids[0], ids, kwitansi });
  }));

  /** Buat tagihan course fee bulanan untuk semua enrollment aktif yang periodenya belum tertagih dan tarifnya ada. */
  r.post('/tagihan/generate-bulanan', authorize('tagihan', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    // `cek`: ringkasan untuk popup konfirmasi, belum membuat tagihan
    const b = z.object({ periode: periodeSchema, cek: z.boolean().default(false) }).parse(req.body);
    const args: unknown[] = [];
    const milik = enrDitagih(req, args);
    const out = await db.transaction(async (tx) => {
      const { dibuat, dilewati, total } = await createCourseFeeBulanan(tx, { periode: b.periode, actor: a.userId, syarat: milik, args, cek: b.cek });
      if (b.cek) return { dibuat, dilewati, total };
      await audit(tx, { actorId: a.userId, action: 'tagihan_generate', entity: 'tagihan', meta: { periode: b.periode, dibuat, dilewati }, ip: req.ip });
      return { dibuat, dilewati };
    });
    // jumlahnya sama dengan jumlah siswa aktif
    res.json(tahuJumlahSiswa(a) ? { ...out, ada: out.dibuat > 0 } : { dibuat: null, dilewati: null, ...(b.cek ? { total: null } : {}), ada: out.dibuat > 0 });
  }));

  r.post('/tagihan/:id/pembayaran', authorize('pembayaran', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    const id = idSchema.parse(req.params.id);
    const b = z.object({
      jumlah: rupiah.refine((v) => v > 0, 'Harus lebih dari 0'),
      metode: metodeBayar,
      tanggal: tanggalBayar.optional(),
      catatan: z.string().trim().max(300).optional(),
    }).parse(req.body);
    const catat = await db.transaction(async (tx) => {
      await kunciTagihan(tx, id);
      await cekTagihan(tx, req, id, 'pembayaran');
      const [t] = await tx.query<{ sisa: number; batal: boolean }>(`SELECT t.sisa, t.batal FROM (${TAGIHAN_SEDIKIT_SQL}) t WHERE t.id = $1`, [id]);
      if (!t) throw new AppError(404, 'NOT_FOUND', 'Tagihan tidak ditemukan.');
      if (t.batal) throw conflict('Tagihan sudah dibatalkan.');
      await tolakBilaAdaKabar(tx, id);
      if (b.jumlah > t.sisa) throw invalid(`Melebihi sisa tagihan (Rp ${t.sisa.toLocaleString('id-ID')}).`, 'jumlah');
      const [p] = await tx.query<{ tanggal: string; tanggal_buku: string }>(`INSERT INTO pembayaran (tagihan_id, jumlah, metode, tanggal, catatan, dicatat_oleh) VALUES ($1,$2,$3,COALESCE($4::date,(now() AT TIME ZONE 'Asia/Jakarta')::date),$5,$6)
        RETURNING tanggal::text AS tanggal, tanggal_buku::text AS tanggal_buku`,
        [id, b.jumlah, b.metode, b.tanggal ?? null, b.catatan || null, a.userId]);
      await audit(tx, { actorId: a.userId, action: 'pembayaran_catat', entity: 'tagihan', entityId: id, meta: { jumlah: b.jumlah, metode: b.metode }, ip: req.ip });
      return p!;
    });
    res.status(201).json({ ok: true, ...catat });
  }));

  /** Diskon / beasiswa: nominal + alasan, hanya peran dengan hak keringanan. Mengganti diskon sebelumnya. */
  r.post('/tagihan/:id/diskon', authorize('tagihan', 'update'), h(async (req, res) => {
    keringananOnly(req);
    const id = idSchema.parse(req.params.id);
    const b = z.object({ diskon: rupiah, alasan: z.string().trim().max(300).default('') }).parse(req.body);
    await db.transaction(async (tx) => {
      await kunciTagihan(tx, id);
      await cekTagihan(tx, req, id, 'keringanan');
      await aturDiskon(tx, { id, diskon: b.diskon, alasan: b.alasan, actor: actorOf(req).userId, ip: req.ip });
    });
    res.status(204).end();
  }));

  /** Ubah jatuh tempo dan/atau nominal: hanya peran dengan hak keringanan, selama belum ada pembayaran, dengan alasan. Nilai lama dan baru masuk audit log. */
  r.patch('/tagihan/:id', authorize('tagihan', 'update'), h(async (req, res) => {
    keringananOnly(req);
    const id = idSchema.parse(req.params.id);
    const b = z.object({
      jatuh_tempo: tanggalId.optional(),
      jumlah_kotor: rupiah.refine((v) => v > 0, 'Harus lebih dari 0').optional(),
      /** pengguna sudah tahu tagihan gratis ini menjadi harus dibayar */
      jadi_ditagih: z.boolean().optional(),
      alasan: z.string({ error: (i) => (i.input === undefined ? 'Alasan wajib diisi' : undefined) }).trim().min(1, 'Alasan wajib diisi').max(300),
    }).parse(req.body);
    await db.transaction(async (tx) => {
      const [ada] = await tx.query<{ id: string }>('SELECT id FROM tagihan WHERE id = $1 FOR UPDATE', [id]);
      if (!ada) throw new AppError(404, 'NOT_FOUND', 'Tagihan tidak ditemukan.');
      await cekTagihan(tx, req, id, 'keringanan');
      const [t] = await tx.query<any>(`SELECT t.* FROM (${TAGIHAN_SEDIKIT_SQL}) t WHERE t.id = $1`, [id]);
      if (t.batal) throw conflict('Tagihan sudah dibatalkan.');
      if (t.dibayar > 0) throw conflict('Tagihan sudah memiliki pembayaran, tidak dapat diubah.');
      await tolakBilaAdaKabar(tx, id);
      const tempo = b.jatuh_tempo ?? t.jatuh_tempo, kotor = b.jumlah_kotor ?? t.jumlah_kotor;
      if (tempo === t.jatuh_tempo && kotor === t.jumlah_kotor) throw invalid('Belum ada yang diubah.', 'jatuh_tempo');
      const daftar = await tanggalDaftar(tx, t.siswa_id);
      if (tempo !== t.jatuh_tempo && tempo < daftar) throw invalid(`Jatuh tempo tidak boleh sebelum siswa mendaftar (${daftar.split('-').reverse().join('/')}).`, 'jatuh_tempo');
      if (kotor !== t.jumlah_kotor) {
        if ((t.periode_bulan ?? 1) > 1 || t.pertemuan) throw conflict('Nominal tagihan paket mengikuti menu Tarif. Batalkan lalu buat ulang bila salah.', 'jumlah_kotor');
        if (kotor < t.diskon) throw invalid(`Nominal tidak boleh lebih kecil dari diskonnya (Rp ${t.diskon.toLocaleString('id-ID')}).`, 'jumlah_kotor');
        if (t.jumlah === 0 && kotor > t.diskon && !b.jadi_ditagih) throw conflict(`Tagihan ini gratis. Dengan nominal baru, siswa harus membayar Rp ${(kotor - t.diskon).toLocaleString('id-ID')}.`, 'jadi_ditagih');
      }
      await tx.query('UPDATE tagihan SET jatuh_tempo = $2::date, jumlah_kotor = $3::bigint, jumlah = $3::bigint - diskon WHERE id = $1', [id, tempo, kotor]);
      await audit(tx, { actorId: actorOf(req).userId, action: 'tagihan_ubah', entity: 'tagihan', entityId: id, ip: req.ip,
        meta: { alasan: b.alasan, sebelum: { jatuh_tempo: t.jatuh_tempo, nominal: t.jumlah_kotor }, sesudah: { jatuh_tempo: tempo, nominal: kotor } } });
    });
    res.status(204).end();
  }));

  r.post('/tagihan/:id/batal', authorize('tagihan', 'update'), h(async (req, res) => {
    keringananOnly(req);
    const id = idSchema.parse(req.params.id);
    const b = z.object({ alasan: z.string().trim().min(1, 'Alasan wajib diisi').max(300) }).parse(req.body);
    await db.transaction(async (tx) => {
      await kunciTagihan(tx, id);
      await cekTagihan(tx, req, id, 'keringanan');
      const [t] = await tx.query<{ batal: boolean; dibayar: number; jenis: string; buku_id: string | null; qty: number }>(`SELECT t.batal, t.dibayar, t.jenis, t.buku_id, t.qty FROM (${TAGIHAN_SEDIKIT_SQL}) t WHERE t.id = $1`, [id]);
      if (!t) throw new AppError(404, 'NOT_FOUND', 'Tagihan tidak ditemukan.');
      if (t.batal) throw conflict('Tagihan sudah dibatalkan.');
      if (t.dibayar > 0) throw conflict('Tagihan sudah memiliki pembayaran, tidak dapat dibatalkan.');
      await tolakBilaAdaKabar(tx, id);
      await tx.query('UPDATE tagihan SET batal = true, batal_alasan = $2 WHERE id = $1', [id, b.alasan]);
      if (t.jenis === 'buku' && t.buku_id) await tx.query('UPDATE buku SET stok = stok + $2 WHERE id = $1', [t.buku_id, t.qty]);
      await audit(tx, { actorId: actorOf(req).userId, action: 'tagihan_batal', entity: 'tagihan', entityId: id, meta: { alasan: b.alasan }, ip: req.ip });
    });
    res.status(204).end();
  }));

  /** Sisa setelah sebagian uangnya dikembalikan tidak ditagih lagi, juga untuk paket yang tidak bisa diberi diskon biasa. */
  r.post('/tagihan/:id/tutup-sisa', authorize('tagihan', 'update'), h(async (req, res) => {
    keringananOnly(req);
    const id = idSchema.parse(req.params.id);
    const b = z.object({ alasan: z.string({ error: 'Alasan wajib diisi' }).trim().min(3, 'Minimal 3 karakter').max(200) }).parse(req.body);
    await db.transaction(async (tx) => {
      await kunciTagihan(tx, id);
      await cekTagihan(tx, req, id, 'keringanan');
      const [t] = await tx.query<any>(`SELECT t.*, ${ADA_UANG_KEMBALI} AS uang_kembali FROM (${TAGIHAN_SEDIKIT_SQL}) t WHERE t.id = $1`, [id]);
      if (t.batal || t.sisa <= 0) throw conflict('Tagihan ini tidak punya sisa.');
      if (!t.uang_kembali) throw conflict('Sisa hanya bisa ditutup setelah ada uang yang dikembalikan ke siswa.');
      if (t.dibayar <= 0) throw conflict('Semua uangnya sudah dikembalikan. Batalkan tagihannya.');
      await tolakBilaAdaKabar(tx, id);
      await tx.query('UPDATE tagihan SET diskon = diskon + $2::bigint, jumlah = jumlah - $2::bigint, diskon_alasan = $3 WHERE id = $1', [id, t.sisa, `${SISA_DITUTUP}: ${b.alasan}${t.diskon_alasan ? `. ${t.diskon_alasan}` : ''}`]);
      await audit(tx, { actorId: actorOf(req).userId, action: 'tagihan_tutup_sisa', entity: 'tagihan', entityId: id, meta: { sisa: t.sisa, alasan: b.alasan }, ip: req.ip });
    });
    res.status(204).end();
  }));

  /** Sisa uang paket privat enrollment `e` yang belum dibayar, atau null bila semua paketnya lunas. */
  const PAKET_BELUM_LUNAS = `(SELECT sum(t.sisa)::float8 FROM (${TAGIHAN_SEDIKIT_SQL}) t WHERE t.enrollment_id = e.id AND t.pertemuan IS NOT NULL AND NOT t.batal AND t.sisa > 0)`;

  /** Kelas privat milik siswa yang login: sisa pertemuan, dan harga paket berikutnya. */
  r.get('/privat', authorize('tagihan', 'read'), h(async (req, res) => {
    if (req.scope !== 'own') throw forbidden();
    const rows = await db.query<any>(
      `SELECT e.id, e.program_id, e.level_id, e.gratis, p.name AS program, l.nama AS level, ${privatDibeli('e')} AS dibeli, ${privatTerpakai('e')} AS terpakai, ${privatSisa('e')} AS sisa, ${PAKET_BELUM_LUNAS} AS belum_lunas
         FROM enrollment e JOIN siswa s ON s.id = e.siswa_id JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
        WHERE s.user_id = $1 AND e.privat AND e.status = 'active' ORDER BY p.id`, [actorOf(req).userId]);
    const items = [];
    for (const { program_id, level_id, gratis, ...e } of rows) {
      const harga = await findTarif(db, program_id, level_id, PRIVAT);
      items.push({ ...e, harga: gratis && harga !== null ? 0 : harga, bisa_beli: e.sisa <= PRIVAT_SISA_INGAT && e.belum_lunas === null && harga !== null });
    }
    res.json({ items });
  }));
  /** Siswa membeli paket berikutnya sendiri saat sisanya hampir habis: tagihannya dibuat, lalu dibayar seperti tagihan lain. */
  r.post('/privat/:eid/beli', authorize('tagihan', 'read'), h(async (req, res) => {
    if (req.scope !== 'own') throw forbidden();
    const eid = idSchema.parse(req.params.eid);
    const id = await db.transaction(async (tx) => {
      const [e] = await tx.query<Enr & { sisa: number }>(
        `SELECT e.id, e.siswa_id, e.program_id, e.level_id, e.gratis, e.privat, p.name AS program, l.nama AS level, ${privatSisa('e')} AS sisa FROM enrollment e JOIN siswa s ON s.id = e.siswa_id
           JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id WHERE e.id = $1 AND s.user_id = $2 AND s.status = 'active' AND e.privat AND e.status = 'active'`, [eid, actorOf(req).userId]);
      if (!e) throw new AppError(404, 'NOT_FOUND', 'Kelas privat tidak ditemukan.');
      if (e.sisa > PRIVAT_SISA_INGAT) throw conflict(`Paket Anda masih tersisa ${e.sisa} pertemuan.`);
      const tid = await createPaketPrivat(tx, { enrollment: e, actor: actorOf(req).userId });
      await audit(tx, { actorId: actorOf(req).userId, action: 'tagihan_buat', entity: 'tagihan', entityId: tid, meta: { jenis: 'course_fee', tipe: PRIVAT }, ip: req.ip });
      return tid;
    });
    res.status(201).json({ id });
  }));

  /**
   * Mengembalikan siswa privat di level biasa (dari sebelum privat menjadi level) ke kelas biasa. Jadwalnya dilepas karena kelas biasa memakai jadwal lain.
   * Selain itu, masuk dan keluar kelas privat dilakukan dengan mengganti level.
   */
  r.post('/enrollment/:eid/privat', authorize('tagihan', 'create'), h(async (req, res) => {
    const eid = idSchema.parse(req.params.eid);
    z.object({ privat: z.literal(false) }).parse(req.body);
    await cekEnrollment(req, eid);
    await db.transaction(async (tx) => {
      const [e] = await tx.query('UPDATE enrollment e SET privat = false FROM levels l WHERE e.id = $1 AND e.privat AND l.id = e.level_id AND NOT l.privat RETURNING e.id', [eid]);
      if (!e) throw conflict('Siswa ini sudah di kelas biasa, atau levelnya memang privat. Ubah levelnya saja.');
      await tx.query('DELETE FROM enrollment_jadwal WHERE enrollment_id = $1', [eid]);
      await audit(tx, { actorId: actorOf(req).userId, action: 'enrollment_privat', entity: 'enrollment', entityId: eid, meta: { privat: false }, ip: req.ip });
    });
    res.status(204).end();
  }));

  /** Halaman "Biaya siswa": per program aktif, level, tarif, diskon course fee, dan buku level itu. */
  r.get('/siswa/:id/biaya', authorize('tagihan', 'create'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    await cekSiswa(db, req, id);
    const args: unknown[] = [id];
    const enrs = await db.query<any>(
      `SELECT e.id, e.program_id, e.level_id, e.gratis, e.diskon_cf::float8 AS diskon, e.diskon_cf_alasan AS alasan, ${masihGratis('e')} AS masa_gratis, e.pertemuan_gratis, ${pertemuanSejakMulai('e')} AS hadir,
              e.privat, l.privat AS level_privat, ${privatDibeli('e')} AS privat_dibeli, ${privatTerpakai('e')} AS privat_terpakai, ${privatSisa('e')} AS privat_sisa, ${PAKET_BELUM_LUNAS} AS privat_belum_lunas, p.name AS program, l.nama AS level
         FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
        WHERE e.siswa_id = $1 AND e.status = 'active' ${enrDitagih(req, args)} ORDER BY p.id`, args);
    const items = [];
    for (const e of enrs) {
      const tarif = isPlacement(e.level) ? null : await findTarif(db, e.program_id, e.level_id, 'bulanan');
      const buku = isPlacement(e.level) ? [] : await Promise.all((await bukuUntuk(db, e.program_id, e.level_id)).map(async (b) => {
        const [t] = await db.query(`SELECT 1 FROM tagihan WHERE siswa_id = $1 AND buku_id = $2 AND jenis = 'buku' AND NOT batal LIMIT 1`, [id, b.id]);
        return { id: b.id, judul: b.judul, harga: b.harga_jual, ditagih: !!t };
      }));
      const levels = await db.query(`SELECT id, nama FROM levels WHERE program_id = $1 AND (status = 'approved' OR id = $2) ORDER BY urutan`, [e.program_id, e.level_id]);
      items.push({ ...e, placement: isPlacement(e.level), tarif, tarif_privat: isPlacement(e.level) ? null : await findTarif(db, e.program_id, e.level_id, PRIVAT), bayar_per_bulan: tarif === null ? null : e.gratis || e.masa_gratis ? 0 : Math.max(0, tarif - e.diskon), buku, levels });
    }
    res.json({ items, periode_default: defaultPeriode(), canDiskon: bolehKeringanan(req) });
  }));

  /** Diskon course fee melekat ke enrollment dan berlaku untuk tagihan course fee berikutnya (tidak mengubah tagihan yang sudah ada). */
  r.put('/enrollment/:eid/biaya', authorize('tagihan', 'create'), h(async (req, res) => {
    keringananOnly(req);
    const eid = idSchema.parse(req.params.eid);
    const b = z.object({ diskon: z.number().int().min(0).max(100_000_000), alasan: z.string().trim().max(200).optional() }).parse(req.body);
    if (b.diskon > 0 && !b.alasan) throw invalid('Alasan diskon wajib diisi.', 'alasan');
    const e = await cekEnrollment(req, eid, 'NOT e.privat');
    const tarif = await findTarif(db, e.program_id, e.level_id, 'bulanan');
    if (tarif !== null && b.diskon > tarif) throw invalid(`Diskon tidak boleh melebihi tarif bulanan (${tarif}).`, 'diskon');
    await db.query('UPDATE enrollment SET diskon_cf = $2::bigint, diskon_cf_alasan = $3 WHERE id = $1', [eid, b.diskon, b.diskon > 0 ? b.alasan : null]);
    await audit(db, { actorId: actorOf(req).userId, action: 'enrollment_diskon', entity: 'enrollment', entityId: eid, meta: b, ip: req.ip });
    res.status(204).end();
  }));

  /** Siswa melanjutkan program setelah pertemuan gratisnya: biaya kursus mulai ditagih dari bulan yang dipilih. */
  r.post('/enrollment/:eid/berbayar', authorize('tagihan', 'create'), h(async (req, res) => {
    const eid = idSchema.parse(req.params.eid);
    const b = z.object({ periode: periodeSchema, tipe: tipeSchema.default('bulanan') }).parse(req.body);
    await cekEnrollment(req, eid);
    const id = await db.transaction(async (tx) => {
      const [e] = await tx.query<Enr>(
        `UPDATE enrollment e SET berbayar_sejak = (now() AT TIME ZONE 'Asia/Jakarta')::date FROM programs p, levels l
          WHERE e.id = $1 AND ${masihGratis('e')} AND p.id = e.program_id AND l.id = e.level_id
          RETURNING e.id, e.siswa_id, e.program_id, e.level_id, e.gratis, p.name AS program, l.nama AS level`, [eid]);
      if (!e) throw conflict('Program ini sudah berbayar.');
      const tagihan = await createCourseFee(tx, { enrollment: e, tipe: b.tipe, periode: b.periode, actor: actorOf(req).userId });
      await audit(tx, { actorId: actorOf(req).userId, action: 'enrollment_berbayar', entity: 'enrollment', entityId: eid, meta: b, ip: req.ip });
      return tagihan;
    });
    res.status(201).json({ id });
  }));

  /** Buku level tujuan untuk dialog ganti level. `ditagih`: siswa sudah punya tagihan buku itu, jadi tidak ditagihkan lagi. */
  r.get('/enrollment/:eid/buku', authorize('tagihan', 'create'), h(async (req, res) => {
    const eid = idSchema.parse(req.params.eid);
    const levelId = idSchema.parse(req.query.level_id);
    const e = await cekEnrollment(req, eid);
    await assertLevelsValid(db, [{ program_id: e.program_id, level_id: levelId }]);
    const [lv] = await db.query<{ nama: string; privat: boolean }>('SELECT nama, privat FROM levels WHERE id = $1', [levelId]);
    const punya = new Set((await db.query<{ buku_id: string }>(`SELECT buku_id FROM tagihan WHERE siswa_id = $1 AND jenis = 'buku' AND NOT batal`, [e.siswa_id])).map((x) => x.buku_id));
    const items = isPlacement(lv!.nama) ? [] : await bukuUntuk(db, e.program_id, levelId);
    res.json({ privat: lv!.privat, harga_privat: lv!.privat ? await findTarif(db, e.program_id, levelId, PRIVAT) : null, items: items.map((b) => ({ id: b.id, judul: b.judul, harga: b.harga_jual, stok: b.stok, ditagih: punya.has(b.id) })) });
  }));

  /** Naik level / penetapan level setelah Placement Test: buku ditagihkan menurut pilihan staf (gratis perlu hak buku_gratis); course fee pertama dibuat bila belum ada. */
  r.post('/enrollment/:eid/level', authorize('tagihan', 'create'), h(async (req, res) => {
    const eid = idSchema.parse(req.params.eid);
    const b = z.object({ level_id: z.guid(), periode: periodeSchema.optional(), ...pilihanBukuSchema }).parse(req.body);
    if (b.buku?.some((x) => x.pilihan === 'gratis') && !can(actorOf(req).roles, 'buku_gratis', 'update')) throw forbidden('Buku gratis hanya boleh diberikan Front Office, Koordinator Program, Admin, atau SA.');
    const e = await cekEnrollment(req, eid);
    await assertLevelsValid(db, [{ program_id: e.program_id, level_id: b.level_id }]);
    const buku = periksaPilihanBuku(await bukuUntuk(db, e.program_id, b.level_id), b.buku ?? [], b.buku_alasan);
    const out = await db.transaction(async (tx) => {
      const r2 = await gantiLevel(tx, eid, b.level_id, { actor: actorOf(req).userId, periode: b.periode, buku, alasanGratis: b.buku_alasan });
      await audit(tx, { actorId: actorOf(req).userId, action: 'enrollment_level', entity: 'enrollment', entityId: eid, meta: { level_id: b.level_id, buku: b.buku, ...r2 }, ip: req.ip });
      return r2;
    });
    res.json(out);
  }));

  /** Buku untuk dijual ke satu siswa: buku level di setiap program aktifnya, lalu buku lain. `dibeli`: siswa sudah punya tagihan buku itu. */
  r.get('/siswa/:id/buku', authorize('tagihan', 'create'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    await cekSiswa(db, req, id);
    const punya = new Set((await db.query<{ buku_id: string }>(`SELECT buku_id FROM tagihan WHERE siswa_id = $1 AND jenis = 'buku' AND NOT batal`, [id])).map((x) => x.buku_id));
    const args: unknown[] = [id];
    const enr = await db.query<{ id: string; program_id: number; level_id: string; program: string; level: string }>(
      `SELECT e.id, e.program_id, e.level_id, p.name AS program, l.nama AS level FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
        WHERE e.siswa_id = $1 AND e.status = 'active' ${enrDitagih(req, args)} ORDER BY p.id`, args);
    const buku = (b: { id: string; judul: string; harga_jual: number; stok: number }) => ({ id: b.id, judul: b.judul, harga: b.harga_jual, stok: b.stok, dibeli: punya.has(b.id) });
    const program = [];
    for (const e of enr) program.push({ id: e.id, program: e.program, level: e.level, buku: isPlacement(e.level) ? [] : (await bukuUntuk(db, e.program_id, e.level_id)).map(buku) });
    const tampil = new Set(program.flatMap((p) => p.buku.map((b) => b.id)));
    const argsBuku: unknown[] = [];
    const bb = batas(actorOf(req), req.scopes!, argsBuku, { program: 'b.program_id' });
    const semua = await db.query<any>(
      `SELECT b.id, b.judul, b.harga_jual::float8 AS harga_jual, b.stok, concat_ws(' ', p.name, l.nama) AS untuk FROM buku b LEFT JOIN programs p ON p.id = b.program_id LEFT JOIN levels l ON l.id = b.level_id
        WHERE b.status = 'approved' AND b.harga_jual IS NOT NULL ${bb ? `AND ${bb}` : ''} ORDER BY p.id NULLS LAST, l.urutan NULLS FIRST, b.judul`, argsBuku);
    res.json({ program, lain: semua.filter((b) => !tampil.has(b.id)).map((b) => ({ ...buku(b), untuk: b.untuk })) });
  }));

  /** Daftar enrollment aktif siswa (untuk form buat tagihan). */
  r.get('/siswa/:id/enrollment', authorize('tagihan', 'create'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    await cekSiswa(db, req, id);
    const args: unknown[] = [id];
    const rows = await db.query<any>(
      `SELECT e.id, e.program_id, e.level_id, e.gratis, e.privat, e.diskon_cf::float8 AS diskon, p.name AS program, l.nama AS level FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
        WHERE e.siswa_id = $1 AND e.status = 'active' ${enrDitagih(req, args)} ORDER BY p.id`, args);
    const items = [];
    for (const { level_id, ...e } of rows) {
      const opsi: { tipe: string; bulan: number; harga: number }[] = [];
      if (!e.privat && !isPlacement(e.level)) for (const tipe of TIPE_BAYAR) {
        const harga = await findTarif(db, e.program_id, level_id, tipe);
        if (harga !== null) opsi.push({ tipe, bulan: BULAN[tipe], harga });
      }
      const tertagih = await db.query<{ periode_mulai: string; periode_bulan: number; bulan_dilewati: string[] | null }>(
        `SELECT periode_mulai::text AS periode_mulai, periode_bulan, bulan_dilewati::text[] AS bulan_dilewati FROM tagihan WHERE enrollment_id = $1 AND jenis = 'course_fee' AND NOT batal AND periode_mulai IS NOT NULL`, [e.id]);
      items.push({ ...e, opsi, harga_privat: e.privat ? await findTarif(db, e.program_id, level_id, PRIVAT) : null, tertagih: tertagih.flatMap(cakupan) });
    }
    res.json({ items, tanggal_daftar: await tanggalDaftar(db, id), cuti: [...await bulanCuti(db, id)].map((b) => b.slice(0, 7)) });
  }));

  return r;
}
