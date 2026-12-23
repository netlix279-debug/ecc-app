import { WALI_HUBUNGAN } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { likePattern, offsetOf, paged, pageQuery } from '../../core/paging';
import { authorize } from '../../core/rbac';
import { siswaScopeSql } from '../../core/scope';
import { parseSebagian } from '../../core/validators';
import { assertLevelsValid, biodataSchema, emailTaken, validateBiodata } from './service';
import { gantiLevel } from '../keuangan/service';
import { jadwalUntuk, setJadwal } from './jadwal';

const idSchema = z.guid();
const COLS = `s.id, s.no_induk, s.nama, s.tgl_lahir::text AS tgl_lahir, s.jenis_kelamin, s.alamat, s.hp, s.email, s.sekolah, s.wali_nama, s.wali_hp, s.wali_hubungan, s.status, s.user_id IS NOT NULL AS punya_akun, s.created_at`;
const actorOf = (req: Request) => req.auth!;

export function siswaRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  /** Memuat satu siswa sesuai scope pemanggil; di luar scope dianggap tidak ada. */
  async function load(req: Request, id: string) {
    const args: unknown[] = [id];
    const scope = siswaScopeSql(req, 's', args);
    const [row] = await db.query<any>(`SELECT ${COLS} FROM siswa s WHERE s.id = $1 ${scope ? 'AND ' + scope : ''}`, args);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Siswa tidak ditemukan.');
    return row;
  }

  r.get('/', authorize('siswa', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const status = z.enum(['active', 'inactive', 'all']).default('all').parse(req.query.status);
    const args: unknown[] = [];
    const w: string[] = [];
    const sc = siswaScopeSql(req, 's', args);
    if (sc) w.push(sc);
    if (status !== 'all') { args.push(status); w.push(`s.status = $${args.length}`); }
    if (pq.q) { args.push(likePattern(pq.q)); w.push(`(s.nama ILIKE $${args.length} OR s.no_induk ILIKE $${args.length} OR s.email ILIKE $${args.length} OR coalesce(s.hp,'') ILIKE $${args.length})`); }
    const from = `FROM siswa s ${w.length ? 'WHERE ' + w.join(' AND ') : ''}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args);
    const items = await db.query(
      `SELECT ${COLS}, (SELECT string_agg(p.name || ' - ' || l.nama, ', ' ORDER BY p.id) FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
                         WHERE e.siswa_id = s.id AND e.status = 'active') AS program_aktif
         ${from} ORDER BY s.nama, s.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json({ ...paged(items, n!, pq), canWrite: req.scope === 'all' && !!(await canUpdate(req)) });
  }));

  const canUpdate = async (req: Request) => (['SA', 'Admin', 'Staff'] as const).some((x) => req.auth!.roles.includes(x));

  r.get('/:id', authorize('siswa', 'read'), h(async (req, res) => {
    const item = await load(req, idSchema.parse(req.params.id));
    const enrollments = await db.query(
      `SELECT e.id, e.program_id, p.name AS program, e.level_id, l.nama AS level, e.status, e.gratis, e.mulai::text AS mulai
         FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id WHERE e.siswa_id = $1 ORDER BY e.status, p.id`, [item.id]);
    res.json({ item, enrollments });
  }));

  function needWrite(req: Request) {
    if (req.scope !== 'all') throw forbidden('Perubahan data siswa oleh siswa sendiri perlu diajukan dan disetujui dulu.');
  }

  const isAdmin = (req: Request) => actorOf(req).roles.some((x) => x === 'SA' || x === 'Admin');
  /** Program gratis = diskon penuh, jadi aturannya sama dengan diskon: hanya Admin/SA dan dengan alasan (tercatat di audit log). */
  function cekGratis(req: Request, b: { gratis?: boolean; alasan?: string }) {
    if (b.gratis === undefined) return;
    if (!isAdmin(req)) throw forbidden('Hanya Admin atau SA yang dapat mengubah program gratis.');
    if (b.gratis && !b.alasan) throw invalid('Alasan program digratiskan wajib diisi.', 'alasan');
  }
  const alasan = z.string().trim().max(200).optional();

  r.patch('/:id', authorize('siswa', 'update'), h(async (req, res) => {
    needWrite(req);
    const id = idSchema.parse(req.params.id);
    const cur = await load(req, id);
    const patch = parseSebagian(biodataSchema.strict(), req.body);
    const legacy = (WALI_HUBUNGAN as readonly string[]).includes(cur.wali_hubungan) ? cur.wali_hubungan : null; // data lama (teks bebas) dianggap kosong
    const merged = biodataSchema.parse({ ...cur, wali_hubungan: legacy, ...patch });
    validateBiodata(merged, merged.tgl_lahir === cur.tgl_lahir);
    const gantiEmail = !!patch.email && patch.email !== cur.email.toLowerCase();
    if (gantiEmail && !isAdmin(req)) throw invalid('Email dipakai siswa untuk masuk. Hanya Admin atau SA yang dapat mengubahnya.', 'email');
    if (gantiEmail && patch.email && (await emailTaken(db, patch.email, id))) throw conflict('Email sudah dipakai.', 'email');
    const cols = Object.keys(patch);
    if (!cols.length) throw new AppError(400, 'VALIDATION', 'Tidak ada perubahan.');
    await db.transaction(async (tx) => {
      await tx.query(`UPDATE siswa SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`, [id, ...cols.map((c) => (merged as any)[c])]);
      // nama dan email akun login ikut disamakan
      if (cur.punya_akun && (patch.nama || patch.email))
        await tx.query(`UPDATE users SET name = coalesce($2, name), email = coalesce($3, email), updated_at = now() WHERE id = (SELECT user_id FROM siswa WHERE id = $1)`, [id, patch.nama ?? null, patch.email ?? null]);
      await audit(tx, { actorId: actorOf(req).userId, action: 'siswa_update', entity: 'siswa', entityId: id, meta: { fields: cols }, ip: req.ip });
    });
    res.status(204).end();
  }));

  r.post('/:id/status', authorize('siswa', 'update'), h(async (req, res) => {
    needWrite(req);
    if (!isAdmin(req)) throw forbidden('Hanya Admin atau SA yang boleh mengubah status siswa.');
    const id = idSchema.parse(req.params.id);
    const { status } = z.object({ status: z.enum(['active', 'inactive']) }).parse(req.body);
    await load(req, id);
    await db.transaction(async (tx) => {
      await tx.query('UPDATE siswa SET status = $2, updated_at = now() WHERE id = $1', [id, status]);
      // akun login ikut dinonaktifkan dan sesi berjalan dicabut
      await tx.query(`UPDATE users SET status = $2, updated_at = now() WHERE id = (SELECT user_id FROM siswa WHERE id = $1) AND status <> 'pending'`, [id, status]);
      if (status === 'inactive')
        await tx.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = (SELECT user_id FROM siswa WHERE id = $1) AND revoked_at IS NULL`, [id]);
      await audit(tx, { actorId: actorOf(req).userId, action: `siswa_${status}`, entity: 'siswa', entityId: id, ip: req.ip });
    });
    res.status(204).end();
  }));

  r.post('/:id/enrollments', authorize('siswa', 'update'), h(async (req, res) => {
    needWrite(req);
    const id = idSchema.parse(req.params.id);
    await load(req, id);
    const b = z.object({ program_id: z.number().int().positive(), level_id: z.guid(), gratis: z.boolean().optional(), alasan }).parse(req.body);
    cekGratis(req, b);
    await assertLevelsValid(db, [b]);
    const [dup] = await db.query(`SELECT 1 FROM enrollment WHERE siswa_id = $1 AND program_id = $2 AND status = 'active'`, [id, b.program_id]);
    if (dup) throw conflict('Siswa sudah aktif di program ini. Ubah levelnya saja.');
    const [e] = await db.query<{ id: string }>('INSERT INTO enrollment (siswa_id, program_id, level_id, gratis) VALUES ($1,$2,$3,$4) RETURNING id', [id, b.program_id, b.level_id, b.gratis ?? false]);
    await audit(db, { actorId: actorOf(req).userId, action: 'enrollment_create', entity: 'enrollment', entityId: e!.id, meta: b.gratis ? { gratis: true, alasan: b.alasan } : {}, ip: req.ip });
    res.status(201).json({ id: e!.id });
  }));

  /** Jadwal yang diikuti siswa untuk satu program aktif, beserta pilihan jadwal di levelnya. */
  async function enrollmentAktif(eid: string) {
    const [e] = await db.query<{ program_id: number; level_id: string }>(`SELECT program_id, level_id FROM enrollment WHERE id = $1 AND status = 'active'`, [eid]);
    if (!e) throw new AppError(404, 'NOT_FOUND', 'Program aktif siswa tidak ditemukan.');
    return e;
  }
  r.get('/enrollments/:eid/jadwal', authorize('siswa', 'update'), h(async (req, res) => {
    needWrite(req);
    const eid = idSchema.parse(req.params.eid);
    const e = await enrollmentAktif(eid);
    const opsi = await jadwalUntuk(db, e.program_id, e.level_id);
    const dipilih = (await db.query<{ jadwal_id: string }>('SELECT jadwal_id FROM enrollment_jadwal WHERE enrollment_id = $1', [eid])).map((x) => x.jadwal_id);
    res.json({ opsi, dipilih: dipilih.filter((id) => opsi.some((o) => o.id === id)) });
  }));
  r.put('/enrollments/:eid/jadwal', authorize('siswa', 'update'), h(async (req, res) => {
    needWrite(req);
    const eid = idSchema.parse(req.params.eid);
    const b = z.object({ jadwal_ids: z.array(z.guid()).max(10) }).parse(req.body);
    await enrollmentAktif(eid);
    await db.transaction(async (tx) => {
      await setJadwal(tx, eid, b.jadwal_ids);
      await audit(tx, { actorId: actorOf(req).userId, action: 'enrollment_jadwal', entity: 'enrollment', entityId: eid, meta: b, ip: req.ip });
    });
    res.status(204).end();
  }));

  r.patch('/enrollments/:eid', authorize('siswa', 'update'), h(async (req, res) => {
    needWrite(req);
    const eid = idSchema.parse(req.params.eid);
    const b = z.object({ level_id: z.guid().optional(), status: z.enum(['active', 'selesai', 'berhenti']).optional(), gratis: z.boolean().optional(), alasan }).strict().parse(req.body);
    cekGratis(req, b);
    const [cur] = await db.query<{ program_id: number; status: string; siswa_id: string }>('SELECT program_id, status, siswa_id FROM enrollment WHERE id = $1', [eid]);
    if (!cur) throw new AppError(404, 'NOT_FOUND', 'Enrollment tidak ditemukan.');
    if (b.level_id) await assertLevelsValid(db, [{ program_id: cur.program_id, level_id: b.level_id }]);
    if (b.status === 'active' && cur.status !== 'active') {
      const [dup] = await db.query(`SELECT 1 FROM enrollment WHERE siswa_id = $1 AND program_id = $2 AND status = 'active'`, [cur.siswa_id, cur.program_id]);
      if (dup) throw conflict('Siswa sudah punya enrollment aktif di program ini.');
    }
    const { level_id: levelId, alasan: _alasan, ...rest } = b;
    const cols = Object.keys(rest);
    const [before] = await db.query<{ level_id: string }>('SELECT level_id FROM enrollment WHERE id = $1', [eid]);
    const gantiLv = !!levelId && levelId !== before!.level_id;
    if (!cols.length && !gantiLv) throw new AppError(400, 'VALIDATION', 'Tidak ada perubahan.');
    const out = await db.transaction(async (tx) => {
      if (cols.length) await tx.query(`UPDATE enrollment SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [eid, ...cols.map((c) => (rest as any)[c])]);
      const r = gantiLv ? await gantiLevel(tx, eid, levelId!, { actor: actorOf(req).userId }) : null;
      await audit(tx, { actorId: actorOf(req).userId, action: 'enrollment_update', entity: 'enrollment', entityId: eid, meta: b, ip: req.ip });
      return r;
    });
    if (out) res.json(out); else res.status(204).end();
  }));
  return r;
}
