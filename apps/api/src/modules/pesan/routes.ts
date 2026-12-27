import { approverPerProgram, can, canCreateRequest, canDecide, isApprover, scopesOf, type Module } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { ruteSetujuiSemua } from '../../core/massal';
import { likePattern, offsetOf, paged, pageQuery, tanpaJumlah } from '../../core/paging';
import { authorize } from '../../core/rbac';
import { batasSiswa, tahuJumlahSiswa } from '../../core/scope';
import { dispatchPesan, jangkauan, jangkauanPesan, programPenerima, resolvePenerima, targetSchema } from './service';

const idSchema = z.guid();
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

  /** Pesan `p` yang boleh dilihat. Koordinator Program: buatannya sendiri dan yang dikirim ke siswa programnya. */
  function batasPesan(req: Request, js: readonly ('umum' | 'tagihan')[], args: unknown[]): string {
    const a = actorOf(req);
    args.push(a.userId, a.program_ids);
    const milik = `p.created_by = $${args.length - 1}::uuid`, program = `p.program_ids && $${args.length}::smallint[]`;
    return `((${js.map((j) => { const sc = can(a.roles, moduleOf(j), 'read'); return `(p.jenis = '${j}'${sc === 'all' ? '' : sc === 'program' ? ` AND (${milik} OR ${program})` : ` AND ${milik}`})`; }).join(' OR ') || 'false'}) AND $${args.length - 1}::uuid IS NOT NULL AND $${args.length}::smallint[] IS NOT NULL)`;
  }
  /** Jumlah penerima sama dengan jumlah siswa (atau penunggak) di sasaran itu, jadi hanya untuk yang boleh mengetahuinya. */
  const tahu = (req: Request) => tahuJumlahSiswa(actorOf(req));
  const PROGRAM_LAIN = 'Pesan ini juga dikirim ke siswa di luar program Anda. Yang bisa memutuskan: Admin, SA, atau (untuk pesan) Principal.';
  /** Koordinator Program hanya memutuskan pesan yang seluruh penerimanya di programnya. */
  const programDipegang = (req: Request, jenis: 'umum' | 'tagihan', ids: number[]) =>
    !approverPerProgram(actorOf(req).roles, objekOf(jenis)) || (ids.length > 0 && ids.every((x) => actorOf(req).program_ids.includes(x)));
  const bolehPutus = (req: Request, p: { jenis: 'umum' | 'tagihan'; created_by: string | null; program_ids: number[] }) =>
    canDecide({ id: actorOf(req).userId, roles: actorOf(req).roles }, objekOf(p.jenis), p.created_by ?? '').allowed && programDipegang(req, p.jenis, p.program_ids);

  r.get('/', h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const f = z.object({ jenis: z.enum(['umum', 'tagihan']).optional(), status: z.enum(['pending', 'rejected', 'cancelled', 'terkirim']).optional() }).parse(req.query);
    const roles = actorOf(req).roles;
    const js = visibleJenis(req, f.jenis);
    if (!js.length || (roles.length === 1 && roles[0] === 'Siswa')) throw forbidden();
    const args: unknown[] = [];
    const w = [batasPesan(req, js, args)];
    if (f.status) { args.push(f.status); w.push(`p.status = $${args.length}`); }
    if (pq.q) { args.push(likePattern(pq.q)); w.push(`(p.judul ILIKE $${args.length} OR p.isi ILIKE $${args.length})`); }
    const from = `FROM pesan p LEFT JOIN users u ON u.id = p.created_by WHERE ${w.join(' AND ')}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args) as any;
    const items = await db.query<any>(
      `SELECT p.id, p.jenis, p.program_ids, p.judul, p.kanal, p.status, p.created_at, p.sent_at, p.jumlah_siswa, p.created_by, u.name AS pembuat ${from} ORDER BY ${f.status === 'pending' ? 'p.created_at' : 'p.created_at DESC'}, p.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json({ ...paged(items.map(({ program_ids, ...x }) => ({ ...x, jumlah_siswa: tahu(req) ? x.jumlah_siswa : null, boleh: x.status === 'pending' && bolehPutus(req, { ...x, program_ids }) })), n, pq), me: actorOf(req).userId,
      canCreate: { umum: !!can(roles, 'pesan', 'create') && (roles.includes('SA') || canCreateRequest(roles, 'pesan')), tagihan: !!can(roles, 'blast_tagihan', 'create') && (roles.includes('SA') || canCreateRequest(roles, 'blast_tagihan')) },
      canDecide: js.some((j) => isApprover(roles, objekOf(j))) });
  }));

  async function loadPesan(req: Request, id: string) {
    const args: unknown[] = [id];
    const [p] = await db.query<any>(`SELECT p.*, u.name AS pembuat FROM pesan p LEFT JOIN users u ON u.id = p.created_by WHERE p.id = $1 AND ${batasPesan(req, visibleJenis(req), args)}`, args);
    if (!p) throw new AppError(404, 'NOT_FOUND', 'Pesan tidak ditemukan.');
    return p;
  }

  // pesan dan pengingat tagihan punya halaman sendiri, jadi daftarnya per jenis
  ruteSetujuiSemua(r, '', {
    izin: [(req, _res, next) => next(isApprover(actorOf(req).roles, 'pesan') || isApprover(actorOf(req).roles, 'blast_tagihan') ? undefined : forbidden())],
    daftar: async (req) => {
      const jenis = z.enum(['umum', 'tagihan']).parse(req.query.jenis);
      const args: unknown[] = [];
      const b = batasPesan(req, visibleJenis(req, jenis), args);
      const rows = await db.query<{ id: string; judul: string; pembuat: string | null; created_by: string | null; program_ids: number[] }>(
        `SELECT p.id, p.judul, p.created_by, p.program_ids, u.name AS pembuat FROM pesan p LEFT JOIN users u ON u.id = p.created_by WHERE p.status = 'pending' AND ${b} ORDER BY p.created_at, p.id`, args);
      return rows.map((p) => ({ id: p.id, judul: p.judul, ket: `dibuat ${p.pembuat ?? '-'}`, boleh: bolehPutus(req, { ...p, jenis }) }));
    },
    setujui: (req, id) => putuskan(req, id, { decision: 'approve' }),
  });

  r.get('/:id', h(async (req, res) => {
    const p = await loadPesan(req, idSchema.parse(req.params.id));
    const [ring] = await db.query<{ terkirim: number; gagal: number }>(`SELECT count(*) FILTER (WHERE status='terkirim')::int AS terkirim, count(*) FILTER (WHERE status='gagal')::int AS gagal FROM pesan_penerima WHERE pesan_id = $1`, [p.id]);
    const { batas: _b, program_ids, ...x } = p;
    res.json({ ...x, jumlah_siswa: tahu(req) ? x.jumlah_siswa : null, ringkasan: tahu(req) ? ring : null, boleh: p.status === 'pending' && bolehPutus(req, { ...x, program_ids }) });
  }));

  r.get('/:id/penerima', h(async (req, res) => {
    const p = await loadPesan(req, idSchema.parse(req.params.id));
    const pq = pageQuery.parse(req.query);
    const args: unknown[] = [p.id];
    const w = [batasSiswa(actorOf(req), scopesOf(actorOf(req).roles, 'siswa', 'read'), 's', args) ?? 'true'];
    if (pq.q) { args.push(likePattern(pq.q)); w.push(`(s.nama ILIKE $${args.length} OR s.no_induk ILIKE $${args.length})`); }
    const from = `FROM pesan_penerima x JOIN siswa s ON s.id = x.siswa_id WHERE x.pesan_id = $1 AND ${w.join(' AND ')}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args) as any;
    const items = await db.query(`SELECT x.id, s.nama, s.no_induk, x.kanal, x.untuk, x.status, x.error ${from} ORDER BY s.nama, x.kanal LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    const hal = paged(items, n, pq);
    res.json(tahu(req) ? hal : tanpaJumlah(hal));
  }));

  /** Pratinjau jumlah dan contoh penerima sebelum diajukan. */
  r.post('/preview', h(async (req, res) => {
    const b = createSchema.parse(req.body);
    assertMayCreate(req, b.jenis);
    const list = await resolvePenerima(db, b.jenis, b.target, jangkauan(actorOf(req), b.jenis));
    if (!tahu(req)) return res.json({ jumlah: null, ada: list.length > 0, contoh: [] });
    res.json({ jumlah: list.length, ada: list.length > 0, contoh: list.slice(0, 5).map((p) => ({ nama: p.nama, no_induk: p.no_induk, total_sisa: p.total_sisa })) });
  }));

  r.post('/', h(async (req, res) => {
    const a = actorOf(req);
    const b = createSchema.parse(req.body);
    assertMayCreate(req, b.jenis);
    if (b.jenis === 'tagihan' && b.target.tipe === 'siswa' && !b.target.siswa_ids?.length) throw invalid('Pilih minimal satu siswa.', 'target');
    const j = jangkauan(a, b.jenis);
    const list = await resolvePenerima(db, b.jenis, b.target, j);
    if (!list.length) throw invalid(b.jenis === 'tagihan' ? 'Tidak ada siswa dengan tagihan belum lunas pada target ini.' : 'Tidak ada penerima pada target ini.', 'target');
    const [row] = await db.query<{ id: string }>(
      `INSERT INTO pesan (jenis, judul, isi, kanal, target, batas, program_ids, created_by) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8) RETURNING id`,
      [b.jenis, b.judul, b.isi, b.kanal, JSON.stringify(b.target), j && JSON.stringify(j), await programPenerima(db, b.jenis, b.target, j, list.map((x) => x.id)), a.userId]);
    await audit(db, { actorId: a.userId, action: 'pesan_ajukan', entity: 'pesan', entityId: row!.id, meta: { jenis: b.jenis, penerima: list.length }, ip: req.ip });
    res.status(201).json({ id: row!.id, penerima: tahu(req) ? list.length : null });
  }));

  async function putuskan(req: Request, id: string, b: { decision: 'approve' | 'reject'; reason?: string }) {
    const a = actorOf(req);
    const p = await loadPesan(req, id);
    const chk = canDecide({ id: a.userId, roles: a.roles }, objekOf(p.jenis), p.created_by);
    if (!chk.allowed) throw forbidden(chk.reason === 'SELF_APPROVAL' ? 'Anda tidak dapat menyetujui pesan buatan sendiri.' : p.jenis === 'umum' ? 'Pesan disetujui Koordinator Program, Principal, Admin, atau SA.' : 'Pengingat tagihan disetujui Koordinator Program, Admin, atau SA.');
    return db.transaction(async (tx) => {
      // dikunci agar dua persetujuan bersamaan tidak mengirim pesan dua kali
      const [kini] = await tx.query<{ status: string }>('SELECT status FROM pesan WHERE id = $1 FOR UPDATE', [id]);
      if (kini?.status !== 'pending') throw conflict('Pesan ini sudah diproses.');
      if (approverPerProgram(a.roles, objekOf(p.jenis))) {
        // penerimanya dihitung ulang: siswa program lain bisa saja baru masuk sasaran setelah pesan dibuat
        const j = jangkauanPesan(p), t = targetSchema.parse(p.target);
        const kiniIds = await programPenerima(tx, p.jenis, t, j, (await resolvePenerima(tx, p.jenis, t, j)).map((x) => x.id));
        if (!programDipegang(req, p.jenis, kiniIds.length ? kiniIds : p.program_ids)) throw forbidden(PROGRAM_LAIN);
      }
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

  return r;
}
