import { can } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { likePattern, offsetOf, paged, pageQuery } from '../../core/paging';
import { authorize } from '../../core/rbac';
import { klaimRoutes } from './klaim';
import { BULAN, createCourseFee, createUjianTagihan, nextNomor, TAGIHAN_SQL, type TarifTipe } from './service';

const idSchema = z.string().uuid();
const tipeSchema = z.enum(['bulanan', 'paket4', 'paket6']);
const periodeSchema = z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, 'Format periode YYYY-MM');
const rupiah = z.coerce.number({ invalid_type_error: 'Harus berupa angka' }).int('Harus bilangan bulat').min(0, 'Tidak boleh negatif').max(10_000_000_000);
const actorOf = (req: Request) => req.auth!;
/** Hanya Admin/SA: diskon, pembatalan, tarif. Staff boleh mencatat pembayaran dan membuat tagihan. */
const isAdmin = (req: Request) => actorOf(req).roles.some((r) => r === 'SA' || r === 'Admin');
const adminOnly = (req: Request) => { if (!isAdmin(req)) throw forbidden('Hanya Admin atau SA yang dapat melakukan ini.'); };

export function keuanganRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  /* ===================== TARIF ===================== */
  r.get('/tarif', authorize('tagihan', 'read'), h(async (req, res) => {
    if (req.scope === 'own') throw forbidden();
    const items = await db.query(
      `SELECT t.id, t.program_id, p.name AS program, t.level_id, l.nama AS level, t.tipe, t.harga::float8 AS harga
         FROM tarif t JOIN programs p ON p.id = t.program_id LEFT JOIN levels l ON l.id = t.level_id ORDER BY p.id, l.urutan NULLS FIRST, t.tipe`);
    res.json({ items, canWrite: isAdmin(req) });
  }));

  r.put('/tarif', authorize('tagihan', 'update'), h(async (req, res) => {
    adminOnly(req);
    const b = z.object({ program_id: z.coerce.number().int().positive(), level_id: idSchema.nullable().optional(), tipe: tipeSchema, harga: rupiah }).parse(req.body);
    const [prog] = await db.query('SELECT 1 FROM programs WHERE id = $1', [b.program_id]);
    if (!prog) throw invalid('Program tidak ditemukan.', 'program_id');
    if (b.level_id) {
      const [lv] = await db.query('SELECT 1 FROM levels WHERE id = $1 AND program_id = $2', [b.level_id, b.program_id]);
      if (!lv) throw invalid('Level bukan bagian dari program ini.', 'level_id');
    }
    const [row] = await db.query<{ id: string }>(
      `INSERT INTO tarif (program_id, level_id, tipe, harga, created_by) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (program_id, COALESCE(level_id, '00000000-0000-0000-0000-000000000000'::uuid), tipe) DO UPDATE SET harga = EXCLUDED.harga, updated_at = now(), created_by = EXCLUDED.created_by
       RETURNING id`, [b.program_id, b.level_id ?? null, b.tipe, b.harga, actorOf(req).userId]);
    await audit(db, { actorId: actorOf(req).userId, action: 'tarif_set', entity: 'tarif', entityId: row!.id, meta: b, ip: req.ip });
    res.status(204).end();
  }));

  r.delete('/tarif/:id', authorize('tagihan', 'update'), h(async (req, res) => {
    adminOnly(req);
    const id = idSchema.parse(req.params.id);
    await db.query('DELETE FROM tarif WHERE id = $1', [id]);
    await audit(db, { actorId: actorOf(req).userId, action: 'tarif_hapus', entity: 'tarif', entityId: id, ip: req.ip });
    res.status(204).end();
  }));

  /* ===================== TAGIHAN ===================== */
  r.get('/tagihan', authorize('tagihan', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const f = z.object({ status: z.enum(['belum_bayar', 'sebagian', 'lunas', 'batal', 'belum_lunas']).optional(), jenis: z.enum(['course_fee', 'buku', 'ujian']).optional(), siswa_id: idSchema.optional() }).parse(req.query);
    const args: unknown[] = [];
    const w: string[] = [];
    if (req.scope === 'own') { args.push(actorOf(req).userId); w.push(`t.siswa_user_id = $${args.length}`); }
    if (pq.q) { args.push(likePattern(pq.q)); w.push(`(t.nomor ILIKE $${args.length} OR t.siswa_nama ILIKE $${args.length} OR t.no_induk ILIKE $${args.length} OR t.deskripsi ILIKE $${args.length})`); }
    if (f.status === 'belum_lunas') w.push(`t.status IN ('belum_bayar','sebagian')`);
    else if (f.status) { args.push(f.status); w.push(`t.status = $${args.length}`); }
    if (f.jenis) { args.push(f.jenis); w.push(`t.jenis = $${args.length}`); }
    if (f.siswa_id) { args.push(f.siswa_id); w.push(`t.siswa_id = $${args.length}`); }
    const where = w.length ? `WHERE ${w.join(' AND ')}` : '';
    const [{ n, total_sisa }] = await db.query<{ n: number; total_sisa: number }>(
      `SELECT count(*)::int AS n, COALESCE(sum(CASE WHEN t.status IN ('belum_bayar','sebagian') THEN t.sisa END), 0)::float8 AS total_sisa FROM (${TAGIHAN_SQL}) t ${where}`, args) as any;
    const items = await db.query(
      `SELECT t.* FROM (${TAGIHAN_SQL}) t ${where} ORDER BY t.created_at DESC, t.nomor DESC LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    const ids = items.map((x: any) => x.id);
    const kl = ids.length ? await db.query<{ tagihan_id: string; status: string; alasan_tolak: string | null }>(
      `SELECT DISTINCT ON (tagihan_id) tagihan_id, status, alasan_tolak FROM pembayaran_klaim WHERE tagihan_id = ANY($1::uuid[]) ORDER BY tagihan_id, created_at DESC`, [ids]) : [];
    const klMap = new Map(kl.map((k) => [k.tagihan_id, k]));
    res.json({ ...paged(items.map(({ siswa_user_id: _u, ...x }: any) => ({ ...x, klaim_status: klMap.get(x.id)?.status ?? null, klaim_alasan: klMap.get(x.id)?.alasan_tolak ?? null })), n, pq), total_sisa, canWrite: !!can(actorOf(req).roles, 'tagihan', 'create'), isAdmin: isAdmin(req) });
  }));

  async function loadOne(req: Request, id: string) {
    const args: unknown[] = [id];
    let own = '';
    if (req.scope === 'own') { args.push(actorOf(req).userId); own = `AND t.siswa_user_id = $2`; }
    const [t] = await db.query<any>(`SELECT t.* FROM (${TAGIHAN_SQL}) t WHERE t.id = $1 ${own}`, args);
    if (!t) throw new AppError(404, 'NOT_FOUND', 'Tagihan tidak ditemukan.');
    delete t.siswa_user_id;
    return t;
  }

  klaimRoutes(db, r, loadOne);

  r.get('/tagihan/:id', authorize('tagihan', 'read'), h(async (req, res) => {
    const t = await loadOne(req, idSchema.parse(req.params.id));
    const pembayaran = await db.query(
      `SELECT p.id, p.jumlah::float8 AS jumlah, p.metode, p.tanggal::text AS tanggal, p.catatan, u.name AS dicatat_oleh
         FROM pembayaran p LEFT JOIN users u ON u.id = p.dicatat_oleh WHERE p.tagihan_id = $1 ORDER BY p.tanggal, p.created_at`, [t.id]);
    res.json({ ...t, pembayaran });
  }));

  const createSchema = z.discriminatedUnion('jenis', [
    z.object({ jenis: z.literal('course_fee'), siswa_id: idSchema, enrollment_id: idSchema, tipe: tipeSchema, periode: periodeSchema }),
    z.object({ jenis: z.literal('buku'), siswa_id: idSchema, buku_id: idSchema, qty: z.coerce.number().int().min(1, 'Minimal 1').max(100) }),
    z.object({ jenis: z.literal('ujian'), siswa_id: idSchema, ujian_id: idSchema }),
  ]);

  r.post('/tagihan', authorize('tagihan', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    const b = createSchema.parse(req.body);
    const id = await db.transaction(async (tx) => {
      const [s] = await tx.query('SELECT 1 FROM siswa WHERE id = $1 AND status = $2', [b.siswa_id, 'active']);
      if (!s) throw invalid('Siswa tidak ditemukan atau tidak aktif.', 'siswa_id');
      let tid: string | null;
      if (b.jenis === 'course_fee') {
        const [e] = await tx.query<any>(
          `SELECT e.id, e.siswa_id, e.program_id, e.level_id, e.gratis, p.name AS program, l.nama AS level
             FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
            WHERE e.id = $1 AND e.siswa_id = $2 AND e.status = 'active'`, [b.enrollment_id, b.siswa_id]);
        if (!e) throw invalid('Program aktif siswa tidak ditemukan.', 'enrollment_id');
        tid = await createCourseFee(tx, { enrollment: e, tipe: b.tipe as TarifTipe, periode: b.periode, actor: a.userId });
      } else if (b.jenis === 'buku') {
        const [bk] = await tx.query<{ judul: string; harga_jual: number }>(
          `UPDATE buku SET stok = stok - $2 WHERE id = $1 AND status = 'approved' AND stok >= $2 RETURNING judul, harga_jual::float8 AS harga_jual`, [b.buku_id, b.qty]);
        if (!bk) {
          const [ex] = await tx.query<{ stok: number; status: string }>('SELECT stok, status FROM buku WHERE id = $1', [b.buku_id]);
          if (!ex || ex.status !== 'approved') throw invalid('Buku tidak tersedia.', 'buku_id');
          throw conflict(`Stok tidak cukup (tersisa ${ex.stok}).`, 'qty');
        }
        const kotor = bk.harga_jual * b.qty;
        const nomor = await nextNomor(tx);
        const [row] = await tx.query<{ id: string }>(
          `INSERT INTO tagihan (nomor, siswa_id, jenis, buku_id, qty, deskripsi, jumlah_kotor, jumlah, jatuh_tempo, created_by)
           VALUES ($1,$2,'buku',$3,$4,$5,$6,$6,(now() AT TIME ZONE 'Asia/Jakarta')::date + 7,$7) RETURNING id`,
          [nomor, b.siswa_id, b.buku_id, b.qty, `Buku: ${bk.judul}${b.qty > 1 ? ` x${b.qty}` : ''}`, kotor, a.userId]);
        tid = row!.id;
      } else {
        const [p] = await tx.query('SELECT 1 FROM ujian_peserta WHERE ujian_id = $1 AND siswa_id = $2', [b.ujian_id, b.siswa_id]);
        if (!p) throw invalid('Siswa belum terdaftar sebagai peserta ujian ini.', 'ujian_id');
        tid = await createUjianTagihan(tx, b.siswa_id, b.ujian_id, a.userId);
        if (!tid) throw conflict('Ujian ini gratis atau tagihannya sudah ada.', 'ujian_id');
      }
      await audit(tx, { actorId: a.userId, action: 'tagihan_buat', entity: 'tagihan', entityId: tid, meta: { jenis: b.jenis }, ip: req.ip });
      return tid!;
    });
    res.status(201).json({ id });
  }));

  /** Buat tagihan course fee bulanan untuk semua enrollment aktif yang periodenya belum tertagih dan tarifnya ada. */
  r.post('/tagihan/generate-bulanan', authorize('tagihan', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    const b = z.object({ periode: periodeSchema }).parse(req.body);
    const out = await db.transaction(async (tx) => {
      const rows = await tx.query<any>(
        `SELECT e.id, e.siswa_id, e.program_id, e.level_id, e.gratis, p.name AS program, l.nama AS level
           FROM enrollment e JOIN siswa s ON s.id = e.siswa_id JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
          WHERE e.status = 'active' AND s.status = 'active' ORDER BY s.nama`);
      let dibuat = 0, dilewati = 0;
      for (const e of rows) (await createCourseFee(tx, { enrollment: e, tipe: 'bulanan', periode: b.periode, actor: a.userId, skipIfCovered: true })) ? dibuat++ : dilewati++;
      await audit(tx, { actorId: a.userId, action: 'tagihan_generate', entity: 'tagihan', meta: { periode: b.periode, dibuat, dilewati }, ip: req.ip });
      return { dibuat, dilewati };
    });
    res.json(out);
  }));

  r.post('/tagihan/:id/pembayaran', authorize('tagihan', 'update'), h(async (req, res) => {
    const a = actorOf(req);
    const id = idSchema.parse(req.params.id);
    const b = z.object({
      jumlah: rupiah.refine((v) => v > 0, 'Harus lebih dari 0'),
      metode: z.enum(['transfer', 'qris', 'tunai'], { errorMap: () => ({ message: 'Pilih metode pembayaran' }) }),
      tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal YYYY-MM-DD').optional(),
      catatan: z.string().trim().max(300).optional(),
    }).parse(req.body);
    await db.transaction(async (tx) => {
      const [t] = await tx.query<{ sisa: number; batal: boolean }>(`SELECT t.sisa, t.batal FROM (${TAGIHAN_SQL}) t WHERE t.id = $1`, [id]);
      if (!t) throw new AppError(404, 'NOT_FOUND', 'Tagihan tidak ditemukan.');
      if (t.batal) throw conflict('Tagihan sudah dibatalkan.');
      if (b.jumlah > t.sisa) throw invalid(`Melebihi sisa tagihan (Rp ${t.sisa.toLocaleString('id-ID')}).`, 'jumlah');
      await tx.query(`INSERT INTO pembayaran (tagihan_id, jumlah, metode, tanggal, catatan, dicatat_oleh) VALUES ($1,$2,$3,COALESCE($4::date,(now() AT TIME ZONE 'Asia/Jakarta')::date),$5,$6)`,
        [id, b.jumlah, b.metode, b.tanggal ?? null, b.catatan || null, a.userId]);
      await audit(tx, { actorId: a.userId, action: 'pembayaran_catat', entity: 'tagihan', entityId: id, meta: { jumlah: b.jumlah, metode: b.metode }, ip: req.ip });
    });
    res.status(201).json({ ok: true });
  }));

  /** Diskon / beasiswa: nominal + alasan, hanya Admin/SA. Mengganti diskon sebelumnya. */
  r.post('/tagihan/:id/diskon', authorize('tagihan', 'update'), h(async (req, res) => {
    adminOnly(req);
    const id = idSchema.parse(req.params.id);
    const b = z.object({ diskon: rupiah, alasan: z.string().trim().max(300).default('') }).parse(req.body);
    if (b.diskon > 0 && !b.alasan) throw invalid('Alasan diskon wajib diisi.', 'alasan');
    await db.transaction(async (tx) => {
      const [t] = await tx.query<{ jumlah_kotor: number; dibayar: number; batal: boolean }>(`SELECT t.jumlah_kotor, t.dibayar, t.batal FROM (${TAGIHAN_SQL}) t WHERE t.id = $1`, [id]);
      if (!t) throw new AppError(404, 'NOT_FOUND', 'Tagihan tidak ditemukan.');
      if (t.batal) throw conflict('Tagihan sudah dibatalkan.');
      if (b.diskon > t.jumlah_kotor) throw invalid('Diskon melebihi nilai tagihan.', 'diskon');
      if (t.jumlah_kotor - b.diskon < t.dibayar) throw invalid(`Tagihan akan lebih kecil dari yang sudah dibayar (Rp ${t.dibayar.toLocaleString('id-ID')}).`, 'diskon');
      await tx.query('UPDATE tagihan SET diskon = $2, diskon_alasan = $3, jumlah = jumlah_kotor - $2 WHERE id = $1', [id, b.diskon, b.diskon > 0 ? b.alasan : null]);
      await audit(tx, { actorId: actorOf(req).userId, action: 'tagihan_diskon', entity: 'tagihan', entityId: id, meta: { diskon: b.diskon, alasan: b.alasan }, ip: req.ip });
    });
    res.status(204).end();
  }));

  r.post('/tagihan/:id/batal', authorize('tagihan', 'update'), h(async (req, res) => {
    adminOnly(req);
    const id = idSchema.parse(req.params.id);
    const b = z.object({ alasan: z.string().trim().min(1, 'Alasan wajib diisi').max(300) }).parse(req.body);
    await db.transaction(async (tx) => {
      const [t] = await tx.query<{ batal: boolean; dibayar: number; jenis: string; buku_id: string | null; qty: number }>(`SELECT t.batal, t.dibayar, t.jenis, t.buku_id, t.qty FROM (${TAGIHAN_SQL}) t WHERE t.id = $1`, [id]);
      if (!t) throw new AppError(404, 'NOT_FOUND', 'Tagihan tidak ditemukan.');
      if (t.batal) throw conflict('Tagihan sudah dibatalkan.');
      if (t.dibayar > 0) throw conflict('Tagihan sudah memiliki pembayaran, tidak dapat dibatalkan.');
      await tx.query('UPDATE tagihan SET batal = true, batal_alasan = $2 WHERE id = $1', [id, b.alasan]);
      if (t.jenis === 'buku' && t.buku_id) await tx.query('UPDATE buku SET stok = stok + $2 WHERE id = $1', [t.buku_id, t.qty]);
      await audit(tx, { actorId: actorOf(req).userId, action: 'tagihan_batal', entity: 'tagihan', entityId: id, meta: { alasan: b.alasan }, ip: req.ip });
    });
    res.status(204).end();
  }));

  /** Daftar enrollment aktif siswa (untuk form buat tagihan). */
  r.get('/siswa/:id/enrollment', authorize('tagihan', 'create'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const items = await db.query(
      `SELECT e.id, e.gratis, p.name AS program, l.nama AS level FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
        WHERE e.siswa_id = $1 AND e.status = 'active' ORDER BY p.id`, [id]);
    res.json({ items });
  }));

  void BULAN;
  return r;
}
