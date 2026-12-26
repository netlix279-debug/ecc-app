import { can, isApprover } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { authenticate } from '../../core/authenticate';
import { audit } from '../../core/audit';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden } from '../../core/errors';
import { h } from '../../core/http';
import { idMassal } from '../../core/massal';
import { likePattern, offsetOf, paged, pageQuery, pageQueryPanjang } from '../../core/paging';
import { authorize } from '../../core/rbac';
import { parseSebagian, passwordBaru, periksaPassword } from '../../core/validators';
import { insertUser } from '../access/service';
import { BUKAN_PENGGANTI_LAMA, ENTITIES, type EntityKey } from '../approval/entities';
import {
  approveMany, cancelRequest, createEntity, decide, getEntity, lihatEntity, listApprovable, listEntities, listRequests, mayWrite, sanitize, submitEntity, toggleActive, updateEntity,
} from '../approval/engine';

const idSchema = z.guid();
const actorOf = (req: Request) => req.auth!;

export function masterRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  /** Koordinator Program hanya memilih dari program yang dipegangnya. */
  r.get('/programs', h(async (req, res) => {
    const a = actorOf(req);
    const punya = can(a.roles, 'level', 'read') === 'program' ? a.program_ids : null;
    res.json({ programs: await db.query('SELECT id, code, name FROM programs WHERE $1::int[] IS NULL OR id = ANY($1) ORDER BY id', [punya]) });
  }));

  /* ---------- ruang (CRUD sederhana, tanpa approval) ---------- */
  const ruangSchema = z.object({
    kode: z.string().trim().min(1).max(30),
    nama: z.string().trim().max(100).nullable().default(null),
    kapasitas: z.number().int().min(1).max(500).nullable().default(null),
    aktif: z.boolean().default(true),
  });
  r.get('/ruang', authorize('ruang', 'read'), h(async (req, res) => {
    const pq = pageQueryPanjang.parse(req.query);
    const args: unknown[] = pq.q ? [likePattern(pq.q)] : [];
    const w = pq.q ? `WHERE kode ILIKE $1 OR coalesce(nama, '') ILIKE $1` : '';
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ruang ${w}`, args);
    const items = await db.query(`SELECT id, kode, nama, kapasitas, aktif FROM ruang ${w} ORDER BY lower(kode) LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json(paged(items, n!, pq));
  }));
  r.post('/ruang', authorize('ruang', 'create'), h(async (req, res) => {
    const d = ruangSchema.parse(req.body);
    const [row] = await db.query<{ id: string }>('INSERT INTO ruang (kode, nama, kapasitas, aktif) VALUES ($1,$2,$3,$4) RETURNING id', [d.kode, d.nama, d.kapasitas, d.aktif]);
    await audit(db, { actorId: actorOf(req).userId, action: 'ruang_create', entity: 'ruang', entityId: row!.id, ip: req.ip });
    res.status(201).json({ id: row!.id });
  }));
  r.patch('/ruang/:id', authorize('ruang', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const d = parseSebagian(ruangSchema, req.body);
    const cols = Object.keys(d);
    if (!cols.length) throw new AppError(400, 'VALIDATION', 'Tidak ada perubahan.');
    if (d.aktif === false) {
      const [n] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM jadwal WHERE ruang_id = $1 AND status IN ('approved','pending') AND ${BUKAN_PENGGANTI_LAMA}`, [id]);
      if (n!.n > 0) throw conflict('Ruang masih dipakai jadwal aktif.');
    }
    const rows = await db.query(`UPDATE ruang SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING id`, [id, ...cols.map((c) => (d as any)[c])]);
    if (!rows.length) throw new AppError(404, 'NOT_FOUND', 'Ruang tidak ditemukan.');
    await audit(db, { actorId: actorOf(req).userId, action: 'ruang_update', entity: 'ruang', entityId: id, ip: req.ip });
    res.status(204).end();
  }));

  /** Isi dropdown guru: hanya nama, karena daftar gurunya sendiri dibatasi per halaman. */
  r.get('/guru/pilihan', authorize('guru', 'read'), h(async (req, res) => {
    const { items } = await listEntities(db, ENTITIES.guru, actorOf(req), { q: '', page: 1, pageSize: 500 });
    res.json({ items: items.map(({ id, nama, status }) => ({ id, nama, status })) });
  }));

  /* ---------- level, buku, guru, jadwal ---------- */
  for (const key of Object.keys(ENTITIES) as EntityKey[]) {
    const def = ENTITIES[key];
    const base = `/${key}`;
    r.get(base, authorize(def.module, 'read'), h(async (req, res) => {
      const out = await listEntities(db, def, actorOf(req), (key === 'level' || key === 'jadwal' ? pageQueryPanjang : pageQuery).parse(req.query));
      res.json({ ...out, canWrite: mayWrite(actorOf(req).roles, def) });
    }));
    r.get(`${base}/:id`, authorize(def.module, 'read'), h(async (req, res) => {
      const a = actorOf(req);
      const row = await lihatEntity(db, def, a, idSchema.parse(req.params.id));
      if (row.status !== 'approved' && !mayWrite(a.roles, def) && !isApprover(a.roles, def.type)) throw new AppError(404, 'NOT_FOUND', `${def.label} tidak ditemukan.`);
      res.json({ item: sanitize(def, a, row) });
    }));
    r.post(base, authorize(def.module, 'create'), h(async (req, res) => {
      const submit = req.query.submit === '1' || req.query.submit === 'true';
      const id = await createEntity(db, def, actorOf(req), req.body, submit, req.ip);
      res.status(201).json({ id });
    }));
    r.patch(`${base}/:id`, authorize(def.module, 'update'), h(async (req, res) => {
      const result = await updateEntity(db, def, actorOf(req), idSchema.parse(req.params.id), z.record(z.string(), z.unknown()).parse(req.body), req.ip);
      res.status(result === 'updated' ? 200 : 202).json({ result });
    }));
    r.post(`${base}/:id/submit`, authorize(def.module, 'create'), h(async (req, res) => {
      await submitEntity(db, def, actorOf(req), idSchema.parse(req.params.id), req.ip);
      res.status(204).end();
    }));
    r.post(`${base}/:id/deactivate`, authorize(def.module, 'update'), h(async (req, res) => {
      await toggleActive(db, def, actorOf(req), idSchema.parse(req.params.id), 'deactivate', req.ip);
      res.status(202).json({ result: 'change_requested' });
    }));
    r.post(`${base}/:id/activate`, authorize(def.module, 'update'), h(async (req, res) => {
      await toggleActive(db, def, actorOf(req), idSchema.parse(req.params.id), 'activate', req.ip);
      res.status(202).json({ result: 'change_requested' });
    }));
  }

  /* ---------- akun login untuk guru lama yang belum punya akun (guru baru otomatis punya) ---------- */
  r.post('/guru/:id/account', authorize('access', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    const { password } = z.object({ password: passwordBaru }).parse(req.body);
    periksaPassword(password, ['Guru'], 'password');
    const g = await getEntity(db, ENTITIES.guru, idSchema.parse(req.params.id));
    if (g.status !== 'approved') throw conflict('Guru harus sudah disetujui.');
    if (g.user_id) throw conflict('Guru ini sudah punya akun.');
    const userId = await db.transaction(async (tx) => {
      const uid = await insertUser(tx, { name: g.nama as string, email: g.email as string, password, roles: ['Guru'], gantiPassword: true });
      await tx.query('UPDATE guru SET user_id = $2 WHERE id = $1', [g.id, uid]);
      await audit(tx, { actorId: a.userId, action: 'guru_account_create', entity: 'guru', entityId: g.id as string, ip: req.ip });
      return uid;
    });
    res.status(201).json({ userId });
  }));

  return r;
}

export function approvalRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));
  const jenisSchema = z.enum(Object.keys(ENTITIES) as [EntityKey, ...EntityKey[]]).optional();
  r.get('/', h(async (req, res) => {
    const view = z.enum(['pending', 'mine', 'history']).default('pending').parse(req.query.view);
    res.json(await listRequests(db, actorOf(req), view, pageQuery.parse(req.query), jenisSchema.parse(req.query.jenis)));
  }));
  r.get('/bisa-disetujui', h(async (req, res) => {
    res.json(await listApprovable(db, actorOf(req), jenisSchema.parse(req.query.jenis)));
  }));
  r.post('/setujui-banyak', h(async (req, res) => {
    const { ids } = idMassal.parse(req.body);
    res.json(await approveMany(db, actorOf(req), ids, req.ip));
  }));
  r.post('/:id/decide', h(async (req, res) => {
    const b = z.object({ decision: z.enum(['approve', 'reject', 'revise']), reason: z.string().trim().max(500).optional(),
      harga_jual: z.number().int().min(0).max(2_000_000_000).optional(), harga_beli: z.number().int().min(0).max(2_000_000_000).optional() }).parse(req.body);
    await decide(db, actorOf(req), idSchema.parse(req.params.id), b.decision, b.reason, req.ip, b);
    res.status(204).end();
  }));
  r.post('/:id/cancel', h(async (req, res) => {
    await cancelRequest(db, actorOf(req), idSchema.parse(req.params.id), req.ip);
    res.status(204).end();
  }));
  return r;
}
