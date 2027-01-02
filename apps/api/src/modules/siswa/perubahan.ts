import { canCreateRequest, canDecide, isApprover, scopesOf } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { ruteSetujuiSemua } from '../../core/massal';
import { offsetOf, paged, pageQuery } from '../../core/paging';
import { parseSebagian } from '../../core/validators';
import { batasSiswa } from '../../core/scope';
import { namaResmi } from '../sekolah/service';
import { biodataShape, ageOn, validateBiodata, biodataSchema } from './service';
import { WALI_HUBUNGAN } from '@ecc/shared';

const idSchema = z.guid();
const actorOf = (req: Request) => req.auth!;
/** Email tidak boleh diubah sendiri oleh siswa (terikat akun login). */
const { email: _email, ...editable } = biodataShape;
const patchSchema = z.object(editable).strict();
const COLS = ['nama', 'tgl_lahir', 'jenis_kelamin', 'alamat', 'hp', 'sekolah', 'kelas_sekolah', 'asal_info', 'tujuan_kursus', 'wali_nama', 'wali_hp', 'wali_hubungan'] as const;
const LABEL: Record<string, string> = { nama: 'nama', tgl_lahir: 'tanggal lahir', jenis_kelamin: 'jenis kelamin', alamat: 'alamat', hp: 'no. HP', sekolah: 'sekolah', kelas_sekolah: 'kelas di sekolah', asal_info: 'tahu ECC dari', tujuan_kursus: 'tujuan kursus', wali_nama: 'nama wali', wali_hp: 'HP wali', wali_hubungan: 'hubungan wali' };

export function perubahanRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));
  const isStaff = (req: Request) => scopesOf(actorOf(req).roles, 'siswa', 'update').some((x) => x === 'all' || x === 'program');
  const penyetuju = (req: Request) => isApprover(actorOf(req).roles, 'ubah_data_siswa');
  /** Siswa `s` yang datanya diurus pengguna ini. Siswa di dua program cukup diputuskan salah satu Koordinator Program (keputusan pemilik). */
  const batasnya = (req: Request, args: unknown[]) => batasSiswa(actorOf(req), scopesOf(actorOf(req).roles, 'siswa', 'update').filter((x) => x !== 'own'), 's', args) ?? 'true';

  async function mySiswa(req: Request) {
    const [s] = await db.query<any>(`SELECT id, ${COLS.join(', ')}, tgl_lahir::text AS tgl_lahir, email, (SELECT u.email FROM users u WHERE u.id = siswa.user_id) AS email_masuk, setuju_promosi FROM siswa WHERE user_id = $1 AND status = 'active'`, [actorOf(req).userId]);
    if (!s) throw forbidden('Akun ini tidak terhubung ke data siswa.');
    return s;
  }

  /** Data milik sendiri + pengajuan yang sedang menunggu (untuk halaman profil siswa). */
  r.get('/saya', h(async (req, res) => {
    if (!canCreateRequest(actorOf(req).roles, 'ubah_data_siswa')) throw forbidden();
    const s = await mySiswa(req);
    const [pending] = await db.query(`SELECT id, payload, created_at FROM siswa_perubahan WHERE siswa_id = $1 AND status = 'pending'`, [s.id]);
    const [last] = await db.query(`SELECT status, reason, decided_at FROM siswa_perubahan WHERE siswa_id = $1 AND status IN ('approved','rejected') ORDER BY decided_at DESC LIMIT 1`, [s.id]);
    res.json({ siswa: s, pending: pending ?? null, terakhir: last ?? null });
  }));

  r.post('/', h(async (req, res) => {
    const a = actorOf(req);
    if (!canCreateRequest(a.roles, 'ubah_data_siswa')) throw forbidden();
    const s = await mySiswa(req);
    const patch = parseSebagian(patchSchema, req.body);
    if (patch.sekolah) patch.sekolah = await namaResmi(db, patch.sekolah as string);
    const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => String((s as any)[k] ?? '') !== String(v ?? '')));
    if (!Object.keys(changed).length) throw invalid('Tidak ada perubahan dari data saat ini.');
    const legacy = (WALI_HUBUNGAN as readonly string[]).includes(s.wali_hubungan) ? s.wali_hubungan : null;
    validateBiodata(biodataSchema.parse({ ...s, wali_hubungan: legacy, ...changed }), !('tgl_lahir' in changed));
    const [dup] = await db.query('SELECT 1 FROM siswa_perubahan WHERE siswa_id = $1 AND status = $2', [s.id, 'pending']);
    if (dup) throw conflict('Masih ada pengajuan yang menunggu persetujuan. Batalkan dulu atau tunggu hasilnya.');
    const [row] = await db.query<{ id: string }>(`INSERT INTO siswa_perubahan (siswa_id, payload, requested_by) VALUES ($1,$2::jsonb,$3) RETURNING id`, [s.id, JSON.stringify(changed), a.userId]);
    await audit(db, { actorId: a.userId, action: 'siswa_ubah_ajukan', entity: 'siswa', entityId: s.id, meta: { fields: Object.keys(changed) }, ip: req.ip });
    res.status(201).json({ id: row!.id });
  }));

  r.post('/:id/cancel', h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const rows = await db.query(`UPDATE siswa_perubahan SET status = 'cancelled' WHERE id = $1 AND requested_by = $2 AND status = 'pending' RETURNING id`, [id, actorOf(req).userId]);
    if (!rows.length) throw new AppError(404, 'NOT_FOUND', 'Pengajuan tidak ditemukan.');
    res.status(204).end();
  }));

  r.get('/', h(async (req, res) => {
    if (!isStaff(req)) throw forbidden();
    const pq = pageQuery.parse(req.query);
    const status = z.enum(['pending', 'approved', 'rejected', 'cancelled', 'all']).default('pending').parse(req.query.status);
    const args: unknown[] = [];
    let w = `WHERE ${batasnya(req, args)}`;
    if (status !== 'all') { args.push(status); w += ` AND c.status = $${args.length}`; }
    if (pq.q) { args.push(`%${pq.q.replace(/[\\%_]/g, '\\$&')}%`); w += ` AND (s.nama ILIKE $${args.length} OR s.no_induk ILIKE $${args.length})`; }
    const from = `FROM siswa_perubahan c JOIN siswa s ON s.id = c.siswa_id ${w}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args) as any;
    const items = await db.query(
      `SELECT c.id, c.status, c.payload, c.reason, c.created_at, c.decided_at, s.id AS siswa_id, s.nama, s.no_induk,
              (SELECT row_to_json(t) FROM (SELECT ${COLS.map((k) => `s.${k}`).join(', ')}) t) AS sebelum ${from} ORDER BY ${status === 'pending' ? 'c.created_at' : 'c.created_at DESC'}, c.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json({ ...paged(items, n, pq), canDecide: penyetuju(req) });
  }));

  async function putuskan(req: Request, id: string, b: { decision: 'approve' | 'reject'; reason?: string }) {
    const a = actorOf(req);
    await db.transaction(async (tx) => {
      const [c] = await tx.query<any>(`SELECT * FROM siswa_perubahan WHERE id = $1 FOR UPDATE`, [id]);
      const args: unknown[] = [c?.siswa_id ?? null];
      if (!c || !(await tx.query(`SELECT 1 FROM siswa s WHERE s.id = $1::uuid AND ${batasnya(req, args)}`, args)).length) throw new AppError(404, 'NOT_FOUND', 'Pengajuan tidak ditemukan.');
      if (c.status !== 'pending') throw conflict('Pengajuan ini sudah diproses.');
      const chk = canDecide({ id: a.userId, roles: a.roles }, 'ubah_data_siswa', c.requested_by);
      if (!chk.allowed) throw forbidden('Pengajuan ini diputuskan Koordinator Program, Admin, atau SA.');
      if (b.decision === 'reject') {
        if (!b.reason) throw invalid('Alasan penolakan wajib diisi.', 'reason');
        await tx.query(`UPDATE siswa_perubahan SET status = 'rejected', reason = $2, decided_by = $3, decided_at = now() WHERE id = $1`, [id, b.reason, a.userId]);
        return;
      }
      const [s] = await tx.query<any>(`SELECT ${COLS.join(', ')}, tgl_lahir::text AS tgl_lahir, email, user_id FROM siswa WHERE id = $1`, [c.siswa_id]);
      const legacy = (WALI_HUBUNGAN as readonly string[]).includes(s.wali_hubungan) ? s.wali_hubungan : null;
      const merged = biodataSchema.parse({ ...s, wali_hubungan: legacy, ...c.payload });
      validateBiodata(merged, !('tgl_lahir' in c.payload));
      const cols = Object.keys(c.payload) as string[];
      await tx.query(`UPDATE siswa SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`, [c.siswa_id, ...cols.map((k) => (merged as any)[k])]);
      if (c.payload.nama && s.user_id) await tx.query(`UPDATE users SET name = $2, updated_at = now() WHERE id = $1`, [s.user_id, c.payload.nama]);
      await tx.query(`UPDATE siswa_perubahan SET status = 'approved', decided_by = $2, decided_at = now() WHERE id = $1`, [id, a.userId]);
      await audit(tx, { actorId: a.userId, action: 'siswa_ubah_setujui', entity: 'siswa', entityId: c.siswa_id, meta: { fields: cols }, ip: req.ip });
    });
  }

  r.post('/:id/decide', h(async (req, res) => {
    await putuskan(req, idSchema.parse(req.params.id), z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(300).optional() }).parse(req.body));
    res.status(204).end();
  }));

  ruteSetujuiSemua(r, '', {
    izin: [(req, _res, next) => next(penyetuju(req) ? undefined : forbidden())],
    daftar: async (req) => {
      const a = actorOf(req);
      const args: unknown[] = [];
      const rows = await db.query<{ id: string; nama: string; no_induk: string; requested_by: string | null; payload: Record<string, string | null> }>(
        `SELECT c.id, s.nama, s.no_induk, c.requested_by, c.payload FROM siswa_perubahan c JOIN siswa s ON s.id = c.siswa_id WHERE c.status = 'pending' AND ${batasnya(req, args)} ORDER BY c.created_at, c.id`, args);
      return rows.map((c) => ({ id: c.id, judul: `${c.nama} (${c.no_induk})`, ket: Object.entries(c.payload).map(([k, v]) => `${LABEL[k] ?? k} menjadi ${v || 'kosong'}`).join(', '),
        boleh: canDecide({ id: a.userId, roles: a.roles }, 'ubah_data_siswa', c.requested_by ?? '').allowed }));
    },
    setujui: (req, id) => putuskan(req, id, { decision: 'approve' }),
  });

  void ageOn;
  return r;
}
