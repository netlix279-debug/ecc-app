import { approverPerProgram, can, canDecide, isApprover, scopesOf } from '@ecc/shared';
import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { ruteSetujuiSemua } from '../../core/massal';
import { likePattern, offsetOf, paged, pageQuery } from '../../core/paging';
import { authorize, type AuthContext } from '../../core/rbac';
import { batas, bolehProgram } from '../../core/scope';

const idSchema = z.guid();
const alasanTeks = z.string().trim().max(200, 'Maksimal 200 karakter');

const OPNAME_SQL = `SELECT o.id, o.program_id, pr.name AS program, o.status, o.alasan, o.created_at, ub.name AS dibuat_oleh_nama,
    o.diajukan_oleh, ua.name AS diajukan_oleh_nama, o.diajukan_at, up.name AS diputus_oleh_nama, o.diputus_at,
    (SELECT count(*)::int FROM opname_buku_item i WHERE i.opname_id = o.id) AS dihitung,
    (SELECT count(*)::int FROM opname_buku_item i WHERE i.opname_id = o.id AND i.stok_fisik <> i.stok_sistem) AS beda,
    (SELECT COALESCE(sum(i.stok_fisik - i.stok_sistem), 0)::int FROM opname_buku_item i WHERE i.opname_id = o.id AND i.stok_fisik > i.stok_sistem) AS lebih,
    (SELECT COALESCE(sum(i.stok_sistem - i.stok_fisik), 0)::int FROM opname_buku_item i WHERE i.opname_id = o.id AND i.stok_fisik < i.stok_sistem) AS kurang,
    (SELECT count(*)::int FROM buku b WHERE b.program_id = o.program_id AND b.status = 'approved') AS judul
  FROM opname_buku o JOIN programs pr ON pr.id = o.program_id LEFT JOIN users ub ON ub.id = o.dibuat_oleh LEFT JOIN users ua ON ua.id = o.diajukan_oleh LEFT JOIN users up ON up.id = o.diputus_oleh`;

interface Opname { id: string; program_id: number; program: string; status: string; diajukan_oleh: string | null; dihitung: number; beda: number; lebih: number; kurang: number }

/** Menghitung buku di rak: dihitung per judul, diajukan, lalu selisihnya diterapkan ke stok setelah disetujui. */
export function opnameRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));
  const actorOf = (req: Request) => req.auth!;

  const putusan = (a: AuthContext, o: Pick<Opname, 'program_id' | 'diajukan_oleh'>) =>
    (approverPerProgram(a.roles, 'stok_opname') && !a.program_ids.includes(o.program_id) ? { allowed: false } as ReturnType<typeof canDecide>
      : canDecide({ id: a.userId, roles: a.roles }, 'stok_opname', o.diajukan_oleh ?? ''));
  const hak = (a: AuthContext, o: Opname) => {
    const tulis = bolehProgram(a, 'stok_opname', 'update', o.program_id);
    return { boleh_hitung: tulis && o.status === 'draft', boleh_batal: tulis && ['draft', 'pending'].includes(o.status), boleh_putus: o.status === 'pending' && putusan(a, o).allowed };
  };
  /** Opname yang boleh dibaca akun ini. `kunci` menahan barisnya, supaya menghitung, mengajukan, dan memutuskan tidak bertabrakan. */
  async function muat(d: Db, a: AuthContext, id: string, kunci = false): Promise<Opname> {
    if (kunci) await d.query('SELECT 1 FROM opname_buku WHERE id = $1 FOR UPDATE', [id]);
    const args: unknown[] = [id];
    const b = batas(a, scopesOf(a.roles, 'stok_opname', 'read'), args, { program: 'o.program_id' });
    const [o] = await d.query<Opname>(`${OPNAME_SQL} WHERE o.id = $1 ${b ? `AND ${b}` : ''}`, args);
    if (!o) throw new AppError(404, 'NOT_FOUND', 'Stock opname tidak ditemukan.');
    return o;
  }
  async function muatTulis(tx: Db, a: AuthContext, id: string) {
    const o = await muat(tx, a, id, true);
    if (!bolehProgram(a, 'stok_opname', 'update', o.program_id)) throw forbidden();
    return o;
  }

  r.get('/', authorize('stok_opname', 'read'), h(async (req, res) => {
    const a = actorOf(req), pq = pageQuery.parse(req.query);
    const f = z.object({ status: z.enum(['draft', 'pending', 'selesai', 'batal']).optional() }).parse(req.query);
    const args: unknown[] = [], w = ['true'];
    const b = batas(a, scopesOf(a.roles, 'stok_opname', 'read'), args, { program: 'o.program_id' });
    if (b) w.push(b);
    if (f.status) w.push(`o.status = $${args.push(f.status)}`);
    if (pq.q) w.push(`pr.name ILIKE $${args.push(likePattern(pq.q))}`);
    const [c] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM opname_buku o JOIN programs pr ON pr.id = o.program_id WHERE ${w.join(' AND ')}`, args);
    const items = await db.query<Opname>(`${OPNAME_SQL} WHERE ${w.join(' AND ')} ORDER BY CASE o.status WHEN 'pending' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, o.created_at DESC LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json({ ...paged(items.map((o) => ({ ...o, ...hak(a, o) })), c!.n, pq), canCreate: !!can(a.roles, 'stok_opname', 'create') });
  }));

  async function putuskan(req: Request, id: string, b: { decision: 'approve' | 'reject'; reason?: string }) {
    const a = actorOf(req);
    if (b.decision === 'reject' && !b.reason) throw invalid('Tulis yang perlu dihitung ulang.', 'reason');
    await db.transaction(async (tx) => {
      const o = await muat(tx, a, id, true);
      if (o.status !== 'pending') throw conflict('Stock opname ini sudah diproses.');
      const chk = putusan(a, o);
      if (!chk.allowed) throw forbidden(chk.reason === 'SELF_APPROVAL' ? 'Hitungan Anda sendiri harus disetujui orang lain.' : 'Peran Anda tidak berwenang memutuskan stock opname ini.');
      if (b.decision === 'approve') {
        // urutan id yang tetap, supaya tidak saling mengunci dengan penjualan yang bersamaan
        const beda = await tx.query<{ buku_id: string; judul: string; d: number }>(
          `SELECT i.buku_id, b.judul, i.stok_fisik - i.stok_sistem AS d FROM opname_buku_item i JOIN buku b ON b.id = i.buku_id WHERE i.opname_id = $1 AND i.stok_fisik <> i.stok_sistem ORDER BY i.buku_id`, [id]);
        for (const x of beda) {
          const [ok] = await tx.query('UPDATE buku SET stok = stok + $2::int, updated_at = now() WHERE id = $1 AND stok + $2::int >= 0 RETURNING id', [x.buku_id, x.d]);
          if (!ok) throw conflict(`Stok ${x.judul} sudah berubah sejak dihitung, sehingga hasilnya di bawah 0. Kembalikan stock opname ini dan minta judul itu dihitung ulang.`);
        }
      }
      await tx.query('UPDATE opname_buku SET status = $2, alasan = $3, diputus_oleh = $4, diputus_at = now() WHERE id = $1', [id, b.decision === 'approve' ? 'selesai' : 'draft', b.decision === 'approve' ? null : b.reason, a.userId]);
      await audit(tx, { actorId: a.userId, action: b.decision === 'approve' ? 'opname_setujui' : 'opname_kembalikan', entity: 'stok_opname', entityId: id, meta: { program: o.program, beda: o.beda, lebih: o.lebih, kurang: o.kurang, alasan: b.reason }, ip: req.ip });
    });
  }
  const penyetuju: RequestHandler = (req, _res, next) => next(isApprover(actorOf(req).roles, 'stok_opname') ? undefined : forbidden('Stock opname disetujui Koordinator Program, Principal, Admin, atau SA.'));
  ruteSetujuiSemua(r, '', {
    izin: [penyetuju],
    daftar: async (req) => {
      const a = actorOf(req), args: unknown[] = [];
      const b = batas(a, scopesOf(a.roles, 'stok_opname', 'read'), args, { program: 'o.program_id' });
      const rows = await db.query<Opname>(`${OPNAME_SQL} WHERE o.status = 'pending' ${b ? `AND ${b}` : ''} ORDER BY o.diajukan_at, o.id`, args);
      return rows.map((o) => ({ id: o.id, judul: o.program, ket: `${o.beda} judul berbeda, lebih ${o.lebih} dan kurang ${o.kurang} buku`, boleh: putusan(a, o).allowed }));
    },
    setujui: (req, id) => putuskan(req, id, { decision: 'approve' }),
  });

  r.post('/', authorize('stok_opname', 'create'), h(async (req, res) => {
    const a = actorOf(req), { program_id } = z.object({ program_id: z.number({ error: 'Pilih program' }).int().positive() }).parse(req.body);
    if (!bolehProgram(a, 'stok_opname', 'create', program_id)) throw invalid('Pilih program yang Anda pegang', 'program_id');
    const [p] = await db.query<{ name: string; n: number }>(`SELECT name, (SELECT count(*)::int FROM buku b WHERE b.program_id = p.id AND b.status = 'approved') AS n FROM programs p WHERE id = $1`, [program_id]);
    if (!p) throw invalid('Program tidak ditemukan.', 'program_id');
    if (!p.n) throw invalid('Program ini belum punya buku aktif.', 'program_id');
    const id = await db.transaction(async (tx) => {
      const [o] = await tx.query<{ id: string }>(`INSERT INTO opname_buku (program_id, dibuat_oleh) VALUES ($1, $2) ON CONFLICT (program_id) WHERE status IN ('draft','pending') DO NOTHING RETURNING id`, [program_id, a.userId]);
      if (!o) throw conflict(`Stock opname ${p.name} masih berjalan. Selesaikan atau batalkan dulu yang itu.`, 'program_id');
      await audit(tx, { actorId: a.userId, action: 'opname_mulai', entity: 'stok_opname', entityId: o.id, meta: { program: p.name }, ip: req.ip });
      return o.id;
    });
    res.status(201).json({ id });
  }));

  const ITEM_SQL = `SELECT b.id AS buku_id, b.judul, l.nama AS level, i.stok_sistem, i.stok_fisik, i.stok_fisik - i.stok_sistem AS selisih, i.alasan, u.name AS dihitung_oleh, i.dihitung_at
    FROM buku b LEFT JOIN levels l ON l.id = b.level_id LEFT JOIN opname_buku_item i ON i.buku_id = b.id AND i.opname_id = $1 LEFT JOIN users u ON u.id = i.dihitung_oleh`;
  r.get('/:id', authorize('stok_opname', 'read'), h(async (req, res) => {
    const a = actorOf(req), o = await muat(db, a, idSchema.parse(req.params.id)), h = hak(a, o);
    // selagi dihitung semua judul tampil; sesudahnya hanya yang memang dihitung
    const [items, [tunggu]] = await Promise.all([
      db.query(`${ITEM_SQL} WHERE i.buku_id IS NOT NULL ${o.status === 'draft' ? `OR (b.program_id = $2 AND b.status = 'approved')` : 'AND $2::int IS NOT NULL'} ORDER BY l.urutan NULLS LAST, l.nama, b.judul, b.id`, [o.id, o.program_id]),
      db.query<{ n: number }>(`SELECT count(*)::int AS n FROM pembelian_buku x JOIN pengeluaran p ON p.id = x.pengeluaran_id WHERE p.program_id = $1 AND p.status IN ('approved','paid') AND x.ditutup_at IS NULL
        AND (SELECT sum(qty) FROM pembelian_buku_item WHERE pembelian_id = x.id) > (SELECT COALESCE(sum(k.qty), 0) FROM penerimaan_buku_item k JOIN penerimaan_buku t ON t.id = k.penerimaan_id WHERE t.pembelian_id = x.id AND t.dibatalkan_at IS NULL)`, [o.program_id]),
    ]);
    res.json({ ...o, ...h, items, pembelian_ditunggu: o.status === 'draft' ? tunggu!.n : 0 });
  }));

  /** Hasil hitung satu judul, tersimpan langsung. Stok di aplikasi dicatat pada saat yang sama, jadi penjualan sebelum atau sesudahnya tidak menjadi selisih palsu. */
  r.put('/:id/item/:buku', authorize('stok_opname', 'update'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id), buku = idSchema.parse(req.params.buku);
    const b = z.object({ stok_fisik: z.number({ error: 'Isi dengan angka' }).int('Harus bilangan bulat').min(0, 'Minimal 0').max(100_000, 'Maksimal 100.000').nullable().optional(), alasan: alasanTeks.optional() }).parse(req.body);
    const item = await db.transaction(async (tx) => {
      const o = await muatTulis(tx, a, id);
      if (o.status !== 'draft') throw conflict('Stock opname ini sudah diajukan, jadi hitungannya tidak bisa diubah.');
      const [k] = await tx.query<{ stok: number; judul: string }>(`SELECT stok, judul FROM buku WHERE id = $1 AND program_id = $2 AND status = 'approved' FOR SHARE`, [buku, o.program_id]);
      if (!k) throw new AppError(404, 'NOT_FOUND', 'Buku ini tidak ada di program yang dihitung.');
      if (b.stok_fisik === null) await tx.query('DELETE FROM opname_buku_item WHERE opname_id = $1 AND buku_id = $2', [id, buku]);
      else if (b.stok_fisik !== undefined) {
        // selisih yang sama tidak boleh diterapkan dua kali
        const [lain] = await tx.query(`SELECT 1 FROM approval_requests WHERE entity_type = 'buku' AND entity_id = $1 AND status = 'pending' AND payload_after ? 'stok'
          UNION ALL SELECT 1 FROM opname_buku_item i JOIN opname_buku x ON x.id = i.opname_id WHERE i.buku_id = $1 AND x.id <> $2 AND x.status IN ('draft','pending')`, [buku, id]);
        if (lain) throw conflict(`Perubahan stok ${k.judul} masih menunggu persetujuan. Putuskan dulu yang itu.`);
        await tx.query(`INSERT INTO opname_buku_item (opname_id, buku_id, stok_sistem, stok_fisik, dihitung_oleh) VALUES ($1,$2,$3,$4,$5)
          ON CONFLICT (opname_id, buku_id) DO UPDATE SET stok_sistem = excluded.stok_sistem, stok_fisik = excluded.stok_fisik, dihitung_oleh = excluded.dihitung_oleh, dihitung_at = excluded.dihitung_at,
            alasan = CASE WHEN excluded.stok_fisik = excluded.stok_sistem THEN NULL ELSE opname_buku_item.alasan END`, [id, buku, k.stok, b.stok_fisik, a.userId]);
      }
      if (b.alasan !== undefined) {
        const [ok] = await tx.query('UPDATE opname_buku_item SET alasan = $3 WHERE opname_id = $1 AND buku_id = $2 AND stok_fisik <> stok_sistem RETURNING 1', [id, buku, b.alasan || null]);
        if (!ok) throw conflict('Alasan hanya untuk judul yang jumlahnya berbeda.');
      }
      return (await tx.query(`${ITEM_SQL} WHERE b.id = $2`, [id, buku]))[0];
    });
    res.json({ item });
  }));

  /** `alasan` mengisi semua selisih yang alasannya masih kosong. Bila semua cocok, langsung selesai karena tidak ada stok yang berubah. */
  r.post('/:id/ajukan', authorize('stok_opname', 'update'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id), b = z.object({ alasan: alasanTeks.optional() }).parse(req.body ?? {});
    const status = await db.transaction(async (tx) => {
      const o = await muatTulis(tx, a, id);
      if (o.status !== 'draft') throw conflict('Stock opname ini sudah diajukan.');
      if (!o.dihitung) throw conflict('Belum ada buku yang dihitung.');
      if (b.alasan) await tx.query('UPDATE opname_buku_item SET alasan = $2 WHERE opname_id = $1 AND stok_fisik <> stok_sistem AND alasan IS NULL', [id, b.alasan]);
      const [k] = await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM opname_buku_item WHERE opname_id = $1 AND stok_fisik <> stok_sistem AND alasan IS NULL', [id]);
      if (k!.n) throw invalid(`${k!.n} judul berbeda belum ada alasannya.`, 'alasan');
      const s = o.beda ? 'pending' : 'selesai';
      await tx.query('UPDATE opname_buku SET status = $2, alasan = NULL, diajukan_oleh = $3, diajukan_at = now(), diputus_oleh = NULL, diputus_at = NULL WHERE id = $1', [id, s, a.userId]);
      await audit(tx, { actorId: a.userId, action: 'opname_ajukan', entity: 'stok_opname', entityId: id, meta: { program: o.program, dihitung: o.dihitung, beda: o.beda, lebih: o.lebih, kurang: o.kurang }, ip: req.ip });
      return s;
    });
    res.json({ status });
  }));

  r.post('/:id/decide', penyetuju, h(async (req, res) => {
    await putuskan(req, idSchema.parse(req.params.id), z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(300).optional() }).parse(req.body));
    res.status(204).end();
  }));

  r.post('/:id/cancel', authorize('stok_opname', 'update'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    await db.transaction(async (tx) => {
      const o = await muatTulis(tx, a, id);
      if (!['draft', 'pending'].includes(o.status)) throw conflict('Stock opname ini sudah selesai.');
      await tx.query(`UPDATE opname_buku SET status = 'batal', diputus_oleh = $2, diputus_at = now() WHERE id = $1`, [id, a.userId]);
      await audit(tx, { actorId: a.userId, action: 'opname_batal', entity: 'stok_opname', entityId: id, meta: { program: o.program, dihitung: o.dihitung }, ip: req.ip });
    });
    res.status(204).end();
  }));
  return r;
}
