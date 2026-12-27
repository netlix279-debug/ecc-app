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
import { batas, batasSiswa, bolehProgram } from '../../core/scope';

const idSchema = z.guid();
const actorOf = (req: Request) => req.auth!;

export interface Snapshot {
  komponen: { nama: string; bobot: number; nilai: number | null }[];
  lengkap: boolean;
  absensi: { hadir: number; izin: number; sakit: number; alpa: number; total: number; persen: number | null };
  ujian: { nama: string; jenis: string; tanggal: string; nilai: number }[];
}

/** Isi raport saat ini untuk beberapa siswa sekaligus: nilai per komponen, rata-rata berbobot (hanya bila semua komponen terisi), rekap absensi, dan hasil ujian. */
export async function buildSnapshots(db: Db, siswaIds: string[], programId: number, levelId: string): Promise<Map<string, { snapshot: Snapshot; rata: number | null }>> {
  const komponenSemua = await db.query<{ siswa_id: string; nama: string; bobot: number; nilai: number | null }>(
    `SELECT x.id AS siswa_id, k.nama, k.bobot::float8 AS bobot, n.nilai::float8 AS nilai FROM unnest($1::uuid[]) x(id) CROSS JOIN komponen_nilai k
       LEFT JOIN nilai n ON n.komponen_id = k.id AND n.siswa_id = x.id WHERE k.level_id = $2 ORDER BY k.urutan, k.nama`, [siswaIds, levelId]);
  const absensiSemua = await db.query<{ siswa_id: string; hadir: number; izin: number; sakit: number; alpa: number }>(
    `SELECT a.siswa_id, count(*) FILTER (WHERE a.status='hadir')::int AS hadir, count(*) FILTER (WHERE a.status='izin')::int AS izin,
            count(*) FILTER (WHERE a.status='sakit')::int AS sakit, count(*) FILTER (WHERE a.status='alpa')::int AS alpa
       FROM absensi a JOIN jadwal j ON j.id = a.jadwal_id WHERE a.siswa_id = ANY($1::uuid[]) AND j.program_id = $2 AND j.level_id = $3 GROUP BY a.siswa_id`, [siswaIds, programId, levelId]);
  const ujianSemua = await db.query<{ siswa_id: string; nama: string; jenis: string; tanggal: string; nilai: number }>(
    `SELECT x.siswa_id, u.nama, u.jenis, u.tanggal::text AS tanggal, x.nilai::float8 AS nilai FROM ujian_peserta x JOIN ujian u ON u.id = x.ujian_id
      WHERE x.siswa_id = ANY($1::uuid[]) AND u.program_id = $2 AND (u.level_id IS NULL OR u.level_id = $3) AND x.nilai IS NOT NULL ORDER BY u.tanggal, u.nama`, [siswaIds, programId, levelId]);
  const per = <T extends { siswa_id: string }>(rows: T[]) => {
    const m = new Map<string, Omit<T, 'siswa_id'>[]>();
    for (const { siswa_id, ...x } of rows) { const l = m.get(siswa_id); if (l) l.push(x); else m.set(siswa_id, [x]); }
    return m;
  };
  const k = per(komponenSemua), a = per(absensiSemua), u = per(ujianSemua);
  return new Map(siswaIds.map((id) => [id, susunRaport(k.get(id) ?? [], a.get(id)?.[0] ?? { hadir: 0, izin: 0, sakit: 0, alpa: 0 }, u.get(id) ?? [])]));
}
export const buildSnapshot = async (db: Db, siswaId: string, programId: number, levelId: string) => (await buildSnapshots(db, [siswaId], programId, levelId)).get(siswaId)!;

function susunRaport(komponen: Snapshot['komponen'], a: Pick<Snapshot['absensi'], 'hadir' | 'izin' | 'sakit' | 'alpa'>, ujian: Snapshot['ujian']): { snapshot: Snapshot; rata: number | null } {
  const lengkap = komponen.length > 0 && komponen.every((k) => k.nilai !== null);
  const rata = lengkap ? Math.round((komponen.reduce((s, k) => s + k.bobot * (k.nilai as number), 0) / komponen.reduce((s, k) => s + k.bobot, 0)) * 100) / 100 : null;
  const total = a.hadir + a.izin + a.sakit + a.alpa;
  return { snapshot: { komponen, lengkap, absensi: { ...a, total, persen: total ? Math.round((a.hadir / total) * 1000) / 10 : null }, ujian }, rata };
}

export function raportRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  const BASE = `FROM raport rp JOIN siswa s ON s.id = rp.siswa_id JOIN programs p ON p.id = rp.program_id JOIN levels l ON l.id = rp.level_id`;
  const COLS = `rp.id, rp.siswa_id, s.nama AS siswa_nama, s.no_induk, p.name AS program, l.nama AS level, rp.periode, rp.status, rp.rata_rata::float8 AS rata_rata, rp.created_at, rp.diterbitkan_at`;

  /** Batasan baris menurut cakupan: siswa hanya raport terbit miliknya, guru hanya raport program dan level yang diajarnya kepada siswa itu, koordinator program atau levelnya. */
  function scopeWhere(req: Request, args: unknown[]) {
    const scopes = req.scopes!;
    if (scopes.includes('all')) return [];
    const boleh = [batas(actorOf(req), scopes, args, { program: 'rp.program_id', level: 'rp.level_id', own: (p) => `(s.user_id = ${p} AND rp.status = 'terbit')` })!];
    if (scopes.includes('kelas')) boleh.push(batasSiswa(actorOf(req), ['kelas'], 's', args, 'e.program_id = rp.program_id AND e.level_id = rp.level_id')!);
    return [`(${boleh.join(' OR ')})`];
  }

  r.get('/', authorize('raport', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const f = z.object({ status: z.enum(['draft', 'terbit']).optional(), program_id: z.coerce.number().int().optional(), level_id: idSchema.optional() }).parse(req.query);
    const args: unknown[] = [];
    const w = scopeWhere(req, args);
    if (pq.q) { args.push(likePattern(pq.q)); w.push(`(s.nama ILIKE $${args.length} OR s.no_induk ILIKE $${args.length} OR rp.periode ILIKE $${args.length})`); }
    if (f.status) { args.push(f.status); w.push(`rp.status = $${args.length}`); }
    if (f.program_id) { args.push(f.program_id); w.push(`rp.program_id = $${args.length}`); }
    if (f.level_id) { args.push(f.level_id); w.push(`rp.level_id = $${args.length}`); }
    const where = w.length ? `WHERE ${w.join(' AND ')}` : '';
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${BASE} ${where}`, args) as any;
    const items = await db.query(`SELECT ${COLS} ${BASE} ${where} ORDER BY (rp.status = 'draft') DESC, rp.created_at DESC, s.nama, rp.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    const roles = actorOf(req).roles;
    res.json({ ...paged(items, n, pq), canGenerate: !!can(roles, 'raport', 'create'), canPublish: !!can(roles, 'raport', 'approve'), canEdit: !!can(roles, 'raport', 'update') });
  }));

  async function load(req: Request, id: string) {
    const args: unknown[] = [id];
    const w = ['rp.id = $1', ...scopeWhere(req, args)];
    const [row] = await db.query<any>(`SELECT ${COLS}, rp.snapshot, rp.catatan, rp.program_id, rp.level_id ${BASE} WHERE ${w.join(' AND ')}`, args);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Raport tidak ditemukan.');
    return row;
  }

  r.get('/:id', authorize('raport', 'read'), h(async (req, res) => { res.json(await load(req, idSchema.parse(req.params.id))); }));

  /** Membuat draft raport untuk semua siswa aktif di program+level (atau satu siswa). Yang sudah ada dilewati. */
  r.post('/generate', authorize('raport', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    const b = z.object({ program_id: z.coerce.number().int().positive(), level_id: idSchema, periode: z.string().trim().min(1, 'Periode wajib diisi').max(80), siswa_id: idSchema.optional() }).parse(req.body);
    const [lv] = await db.query('SELECT 1 FROM levels WHERE id = $1 AND program_id = $2', [b.level_id, b.program_id]);
    if (!lv) throw invalid('Level bukan bagian dari program ini.', 'level_id');
    if (!bolehProgram(a, 'raport', 'create', b.program_id)) throw invalid('Program ini di luar yang Anda pegang.', 'program_id');
    const out = await db.transaction(async (tx) => {
      const args: unknown[] = [b.program_id, b.level_id];
      let only = '';
      if (b.siswa_id) { args.push(b.siswa_id); only = `AND s.id = $3`; }
      const rows = await tx.query<{ id: string }>(
        `SELECT s.id FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE e.program_id = $1 AND e.level_id = $2 AND e.status = 'active' AND s.status = 'active' ${only} ORDER BY s.nama`, args);
      const isi = await buildSnapshots(tx, rows.map((s) => s.id), b.program_id, b.level_id);
      const dibuat = (await tx.query(
        `INSERT INTO raport (siswa_id, program_id, level_id, periode, snapshot, rata_rata, created_by)
         SELECT x.id, $1, $2, $3, x.snapshot, x.rata, $4 FROM jsonb_to_recordset($5::jsonb) AS x(id uuid, snapshot jsonb, rata numeric) ON CONFLICT DO NOTHING RETURNING id`,
        [b.program_id, b.level_id, b.periode, a.userId, JSON.stringify([...isi].map(([id, x]) => ({ id, ...x })))])).length;
      await audit(tx, { actorId: a.userId, action: 'raport_generate', entity: 'raport', meta: { ...b, dibuat }, ip: req.ip });
      return { dibuat, dilewati: rows.length - dibuat };
    });
    res.json(out);
  }));

  /** Hitung ulang nilai/absensi untuk draft (mis. setelah nilai diperbaiki). */
  r.post('/:id/refresh', authorize('raport', 'create'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const rp = await load(req, id);
    if (rp.status !== 'draft') throw conflict('Raport yang sudah terbit tidak dapat diubah.');
    const { snapshot, rata } = await buildSnapshot(db, rp.siswa_id, rp.program_id, rp.level_id);
    await db.query('UPDATE raport SET snapshot = $2::jsonb, rata_rata = $3 WHERE id = $1', [id, JSON.stringify(snapshot), rata]);
    res.status(204).end();
  }));

  r.patch('/:id', authorize('raport', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const b = z.object({ catatan: z.string().trim().max(1000).nullable() }).parse(req.body);
    const rp = await load(req, id);
    if (rp.status !== 'draft') throw conflict('Raport yang sudah terbit tidak dapat diubah.');
    await db.query('UPDATE raport SET catatan = $2 WHERE id = $1', [id, b.catatan || null]);
    await audit(db, { actorId: actorOf(req).userId, action: 'raport_catatan', entity: 'raport', entityId: id, ip: req.ip });
    res.status(204).end();
  }));

  r.post('/:id/terbit', authorize('raport', 'approve'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const rp = await load(req, id);
    if (rp.status !== 'draft') throw conflict('Raport sudah terbit.');
    const { snapshot, rata } = await buildSnapshot(db, rp.siswa_id, rp.program_id, rp.level_id);
    if (!snapshot.lengkap) throw conflict('Nilai belum lengkap: semua komponen nilai harus terisi sebelum raport diterbitkan.');
    await db.query(`UPDATE raport SET status = 'terbit', snapshot = $2::jsonb, rata_rata = $3, diterbitkan_oleh = $4, diterbitkan_at = now() WHERE id = $1`, [id, JSON.stringify(snapshot), rata, actorOf(req).userId]);
    await audit(db, { actorId: actorOf(req).userId, action: 'raport_terbit', entity: 'raport', entityId: id, ip: req.ip });
    res.status(204).end();
  }));

  r.delete('/:id', authorize('raport', 'delete'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const rp = await load(req, id);
    if (rp.status !== 'draft') throw conflict('Raport yang sudah terbit tidak dapat dihapus.');
    await db.query('DELETE FROM raport WHERE id = $1', [id]);
    await audit(db, { actorId: actorOf(req).userId, action: 'raport_hapus', entity: 'raport', entityId: id, ip: req.ip });
    res.status(204).end();
  }));

  void forbidden;
  return r;
}
