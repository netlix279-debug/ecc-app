import { can, canCreateRequest, canDecide, type Module } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { ruteSetujuiSemua } from '../../core/massal';
import { likePattern, offsetOf, paged, pageQuery } from '../../core/paging';
import { authorize } from '../../core/rbac';
import { dispatchPesan, resolvePenerima, targetSchema, type Target } from './service';

const idSchema = z.string().uuid();
const actorOf = (req: Request) => req.auth!;
const moduleOf = (jenis: 'umum' | 'tagihan'): Module => (jenis === 'umum' ? 'pesan' : 'blast_tagihan');
const objekOf = (jenis: 'umum' | 'tagihan') => (jenis === 'umum' ? 'pesan' : 'blast_tagihan') as 'pesan' | 'blast_tagihan';

const createSchema = z.object({
  jenis: z.enum(['umum', 'tagihan']),
  judul: z.string().trim().min(1, 'Judul wajib diisi').max(150),
  isi: z.string().trim().min(1, 'Isi pesan wajib diisi').max(2000, 'Maksimal 2000 karakter'),
  kanal: z.array(z.enum(['inapp'])).min(1, 'Pilih minimal satu kanal').max(1),
  target: targetSchema,
});

export function pesanRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  /** Role Guru murni (tanpa role lain yang punya jangkauan luas) hanya boleh menjangkau siswa kelasnya. */
  const batasGuru = (req: Request) => {
    const roles = actorOf(req).roles;
    const luas = roles.some((x) => x === 'SA' || x === 'Admin' || x === 'Staff' || x === 'Principal');
    return !luas && roles.includes('Guru') ? actorOf(req).userId : null;
  };
  function assertMayCreate(req: Request, jenis: 'umum' | 'tagihan') {
    const a = actorOf(req);
    const sc = can(a.roles, moduleOf(jenis), 'create');
    const ok = sc && (a.roles.includes('SA') || canCreateRequest(a.roles, objekOf(jenis)));
    if (!ok || sc === 'own' && jenis === 'tagihan') throw forbidden();
  }

  /* ---------- inbox siswa ---------- */
  r.get('/inbox', authorize('pesan', 'read'), h(async (req, res) => {
    if (!actorOf(req).roles.includes('Siswa')) throw forbidden();
    const pq = pageQuery.parse(req.query);
    const from = `FROM pesan_penerima x JOIN pesan p ON p.id = x.pesan_id JOIN siswa s ON s.id = x.siswa_id WHERE s.user_id = $1 AND x.kanal = 'inapp' AND x.status = 'terkirim'`;
    const [{ n, belum }] = await db.query<{ n: number; belum: number }>(`SELECT count(*)::int AS n, count(*) FILTER (WHERE x.dibaca_at IS NULL)::int AS belum ${from}`, [actorOf(req).userId]) as any;
    const items = await db.query(`SELECT x.id, p.judul, x.isi, p.jenis, x.sent_at, x.dibaca_at ${from} ORDER BY x.sent_at DESC LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, [actorOf(req).userId]);
    res.json({ ...paged(items, n, pq), belum_dibaca: belum });
  }));

  r.post('/inbox/:id/baca', authorize('pesan', 'read'), h(async (req, res) => {
    if (!actorOf(req).roles.includes('Siswa')) throw forbidden();
    await db.query(`UPDATE pesan_penerima x SET dibaca_at = COALESCE(dibaca_at, now()) FROM siswa s WHERE x.id = $1 AND s.id = x.siswa_id AND s.user_id = $2`, [idSchema.parse(req.params.id), actorOf(req).userId]);
    res.status(204).end();
  }));

  /* ---------- daftar & detail (staf) ---------- */
  function visibleJenis(req: Request, jenisQ?: string) {
    const roles = actorOf(req).roles;
    const js = (['umum', 'tagihan'] as const).filter((j) => { const sc = can(roles, moduleOf(j), 'read'); return sc && sc !== 'own' || (sc === 'own' && j === 'umum' && !roles.includes('Siswa')); });
    return jenisQ ? js.filter((j) => j === jenisQ) : js;
  }

  r.get('/', h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const f = z.object({ jenis: z.enum(['umum', 'tagihan']).optional(), status: z.enum(['pending', 'rejected', 'cancelled', 'terkirim']).optional() }).parse(req.query);
    const roles = actorOf(req).roles;
    const js = visibleJenis(req, f.jenis);
    if (!js.length || (roles.length === 1 && roles[0] === 'Siswa')) throw forbidden();
    const args: unknown[] = [actorOf(req).userId];
    const w = [`$1::uuid IS NOT NULL`, `(${js.map((j) => `(p.jenis = '${j}'${can(roles, moduleOf(j), 'read') === 'own' ? ' AND p.created_by = $1' : ''})`).join(' OR ')})`];
    if (f.status) { args.push(f.status); w.push(`p.status = $${args.length}`); }
    if (pq.q) { args.push(likePattern(pq.q)); w.push(`(p.judul ILIKE $${args.length} OR p.isi ILIKE $${args.length})`); }
    const from = `FROM pesan p LEFT JOIN users u ON u.id = p.created_by WHERE ${w.join(' AND ')}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args) as any;
    const items = await db.query(
      `SELECT p.id, p.jenis, p.judul, p.kanal, p.status, p.created_at, p.sent_at, p.jumlah_siswa, p.created_by, u.name AS pembuat ${from} ORDER BY p.created_at DESC LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json({ ...paged(items, n, pq), me: actorOf(req).userId,
      canCreate: { umum: !!can(roles, 'pesan', 'create') && (roles.includes('SA') || canCreateRequest(roles, 'pesan')), tagihan: !!can(roles, 'blast_tagihan', 'create') && (roles.includes('SA') || canCreateRequest(roles, 'blast_tagihan')) },
      canDecide: roles.some((x) => x === 'SA' || x === 'Admin') });
  }));

  async function loadPesan(req: Request, id: string) {
    const [p] = await db.query<any>(`SELECT p.*, u.name AS pembuat FROM pesan p LEFT JOIN users u ON u.id = p.created_by WHERE p.id = $1`, [id]);
    if (!p || !visibleJenis(req).includes(p.jenis)) throw new AppError(404, 'NOT_FOUND', 'Pesan tidak ditemukan.');
    const roles = actorOf(req).roles;
    if (can(roles, moduleOf(p.jenis), 'read') === 'own' && p.created_by !== actorOf(req).userId) throw new AppError(404, 'NOT_FOUND', 'Pesan tidak ditemukan.');
    return p;
  }

  // pesan dan pengingat tagihan punya halaman sendiri, jadi daftarnya per jenis
  ruteSetujuiSemua(r, '', {
    izin: [(req, _res, next) => next(actorOf(req).roles.some((x) => x === 'SA' || x === 'Admin') ? undefined : forbidden())],
    daftar: async (req) => {
      const a = actorOf(req);
      const jenis = z.enum(['umum', 'tagihan']).parse(req.query.jenis);
      const rows = await db.query<{ id: string; judul: string; pembuat: string | null; created_by: string | null }>(
        `SELECT p.id, p.judul, p.created_by, u.name AS pembuat FROM pesan p LEFT JOIN users u ON u.id = p.created_by WHERE p.status = 'pending' AND p.jenis = $1 ORDER BY p.created_at, p.id`, [jenis]);
      return rows.map((p) => ({ id: p.id, judul: p.judul, ket: `dibuat ${p.pembuat ?? '-'}`, boleh: canDecide({ id: a.userId, roles: a.roles }, objekOf(jenis), p.created_by ?? '').allowed }));
    },
    setujui: (req, id) => putuskan(req, id, { decision: 'approve' }),
  });

  r.get('/:id', h(async (req, res) => {
    const p = await loadPesan(req, idSchema.parse(req.params.id));
    const [ring] = await db.query<{ terkirim: number; gagal: number }>(`SELECT count(*) FILTER (WHERE status='terkirim')::int AS terkirim, count(*) FILTER (WHERE status='gagal')::int AS gagal FROM pesan_penerima WHERE pesan_id = $1`, [p.id]);
    res.json({ ...p, ringkasan: ring });
  }));

  r.get('/:id/penerima', h(async (req, res) => {
    const p = await loadPesan(req, idSchema.parse(req.params.id));
    const pq = pageQuery.parse(req.query);
    const args: unknown[] = [p.id];
    let w = '';
    if (pq.q) { args.push(likePattern(pq.q)); w = `AND (s.nama ILIKE $2 OR s.no_induk ILIKE $2)`; }
    const from = `FROM pesan_penerima x JOIN siswa s ON s.id = x.siswa_id WHERE x.pesan_id = $1 ${w}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args) as any;
    const items = await db.query(`SELECT x.id, s.nama, s.no_induk, x.kanal, x.untuk, x.status, x.error ${from} ORDER BY s.nama, x.kanal LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json(paged(items, n, pq));
  }));

  /** Pratinjau jumlah dan contoh penerima sebelum diajukan. */
  r.post('/preview', h(async (req, res) => {
    const b = createSchema.parse(req.body);
    assertMayCreate(req, b.jenis);
    const list = await resolvePenerima(db, b.jenis, b.target, batasGuru(req));
    res.json({ jumlah: list.length, contoh: list.slice(0, 5).map((p) => ({ nama: p.nama, no_induk: p.no_induk, total_sisa: p.total_sisa })) });
  }));

  r.post('/', h(async (req, res) => {
    const a = actorOf(req);
    const b = createSchema.parse(req.body);
    assertMayCreate(req, b.jenis);
    if (b.jenis === 'tagihan' && b.target.tipe === 'siswa' && !b.target.siswa_ids?.length) throw invalid('Pilih minimal satu siswa.', 'target');
    const list = await resolvePenerima(db, b.jenis, b.target, batasGuru(req));
    if (!list.length) throw invalid(b.jenis === 'tagihan' ? 'Tidak ada siswa dengan tagihan belum lunas pada target ini.' : 'Tidak ada penerima pada target ini.', 'target');
    const [row] = await db.query<{ id: string }>(
      `INSERT INTO pesan (jenis, judul, isi, kanal, target, batas_guru_user_id, created_by) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7) RETURNING id`,
      [b.jenis, b.judul, b.isi, b.kanal, JSON.stringify(b.target), batasGuru(req), a.userId]);
    await audit(db, { actorId: a.userId, action: 'pesan_ajukan', entity: 'pesan', entityId: row!.id, meta: { jenis: b.jenis, penerima: list.length }, ip: req.ip });
    res.status(201).json({ id: row!.id, penerima: list.length });
  }));

  async function putuskan(req: Request, id: string, b: { decision: 'approve' | 'reject'; reason?: string }) {
    const a = actorOf(req);
    const p = await loadPesan(req, id);
    const chk = canDecide({ id: a.userId, roles: a.roles }, objekOf(p.jenis), p.created_by);
    if (!chk.allowed) throw forbidden(chk.reason === 'SELF_APPROVAL' ? 'Anda tidak dapat menyetujui pesan buatan sendiri.' : 'Hanya Admin atau SA yang dapat menyetujui.');
    return db.transaction(async (tx) => {
      // dikunci agar dua persetujuan bersamaan tidak mengirim pesan dua kali
      const [kini] = await tx.query<{ status: string }>('SELECT status FROM pesan WHERE id = $1 FOR UPDATE', [id]);
      if (kini?.status !== 'pending') throw conflict('Pesan ini sudah diproses.');
      if (b.decision === 'reject') {
        if (!b.reason) throw invalid('Alasan penolakan wajib diisi.', 'reason');
        await tx.query(`UPDATE pesan SET status = 'rejected', reason = $2, decided_by = $3, decided_at = now() WHERE id = $1`, [id, b.reason, a.userId]);
        await audit(tx, { actorId: a.userId, action: 'pesan_tolak', entity: 'pesan', entityId: id, ip: req.ip });
        return null;
      }
      await tx.query(`UPDATE pesan SET decided_by = $2, decided_at = now() WHERE id = $1`, [id, a.userId]);
      const hasil = await dispatchPesan(tx, p);
      await audit(tx, { actorId: a.userId, action: 'pesan_setujui', entity: 'pesan', entityId: id, meta: hasil, ip: req.ip });
      return hasil;
    });
  }

  r.post('/:id/decide', h(async (req, res) => {
    const out = await putuskan(req, idSchema.parse(req.params.id), z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(300).optional() }).parse(req.body));
    if (!out) return res.status(204).end();
    res.json(out);
  }));

  r.post('/:id/cancel', h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const p = await loadPesan(req, id);
    if (p.status !== 'pending') throw conflict('Hanya pesan yang menunggu yang dapat dibatalkan.');
    if (p.created_by !== actorOf(req).userId && !actorOf(req).roles.some((x) => x === 'SA' || x === 'Admin')) throw forbidden('Hanya pembuat yang dapat membatalkan.');
    await db.query(`UPDATE pesan SET status = 'cancelled' WHERE id = $1`, [id]);
    res.status(204).end();
  }));

  void (null as unknown as Target);
  return r;
}
