import { canCreateRequest, canDecide, can, type Role } from '@ecc/shared';
import { Router, type Request, type RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { likePattern, offsetOf, paged, pageQuery } from '../../core/paging';
import { authorize } from '../../core/rbac';
import {
  ageOn, assertLevelsValid, biodataShape, createSiswa, emailTaken, getSetting, hashOptional, newKode, programPick, validateBiodata, type Biodata,
} from './service';

const MAX_BUKTI = 2 * 1024 * 1024;
const buktiSchema = z.object({ nama: z.string().trim().min(1).max(120), tipe: z.enum(['image/jpeg', 'image/png', 'application/pdf']), data: z.string().min(10) });
const idSchema = z.string().uuid();

/** Memeriksa isi file (bukan sekadar tipe yang diklaim) agar yang tersimpan benar-benar JPG, PNG, atau PDF. */
function decodeBukti(b: z.infer<typeof buktiSchema>) {
  const buf = Buffer.from(b.data, 'base64');
  if (buf.length === 0 || buf.length > MAX_BUKTI) throw invalid('Ukuran bukti bayar maksimal 2 MB.', 'bukti');
  const magic = { 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'application/pdf': [0x25, 0x50, 0x44, 0x46] }[b.tipe];
  if (!magic.every((v, i) => buf[i] === v)) throw invalid('Isi file tidak sesuai tipe (JPG, PNG, atau PDF).', 'bukti');
  return buf;
}

const createSchema = z.object({
  ...biodataShape,
  programs: z.array(programPick).min(1).max(3),
  password: z.string().min(8).max(72).optional(),
  bukti: buktiSchema.optional(),
});

async function insertRegistrasi(db: Db, input: z.infer<typeof createSchema>, requestedBy: string | null, ip?: string) {
  const { programs, password, bukti, ...bio } = input;
  validateBiodata(bio as Biodata);
  if (ageOn(bio.tgl_lahir) >= 18 && !bio.hp) throw invalid('Wajib diisi untuk pendaftar dewasa (agar admin bisa menghubungi).', 'hp');
  await assertLevelsValid(db, programs);
  if (await emailTaken(db, bio.email)) throw conflict('Email sudah terdaftar atau sedang diproses.', 'email');
  const biaya = Number(await getSetting(db, 'biaya_registrasi')) || 0;
  const kode = newKode();
  const passwordHash = await hashOptional(password);
  const buf = bukti ? decodeBukti(bukti) : null;
  return db.transaction(async (tx) => {
    const [r] = await tx.query<{ id: string }>(
      `INSERT INTO registrasi (kode, nama, tgl_lahir, jenis_kelamin, alamat, hp, email, sekolah, wali_nama, wali_hp, wali_hubungan, password_hash, biaya,
                               bukti_nama, bukti_tipe, bukti_data, requested_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
      [kode, bio.nama, bio.tgl_lahir, bio.jenis_kelamin, bio.alamat, bio.hp, bio.email, bio.sekolah, bio.wali_nama, bio.wali_hp, bio.wali_hubungan,
       passwordHash, biaya, bukti?.nama ?? null, bukti?.tipe ?? null, buf, requestedBy],
    );
    for (const p of programs) await tx.query('INSERT INTO registrasi_program (registrasi_id, program_id, level_id) VALUES ($1,$2,$3)', [r!.id, p.program_id, p.level_id]);
    await audit(tx, { actorId: requestedBy, action: 'registrasi_submit', entity: 'registrasi', entityId: r!.id, meta: { kode }, ip });
    return { id: r!.id, kode, biaya };
  });
}

/* ================= publik (tanpa login) ================= */
export function publicRoutes(db: Db) {
  const r = Router();
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

  r.get('/info', h(async (_req, res) => {
    res.json({
      programs: await db.query('SELECT id, code, name FROM programs ORDER BY id'),
      levels: await db.query(`SELECT id, program_id, nama FROM levels WHERE status = 'approved' ORDER BY program_id, urutan`),
      biaya_registrasi: Number(await getSetting(db, 'biaya_registrasi')) || 0,
      info_pembayaran: await getSetting(db, 'info_pembayaran'),
      kontak_wa: await getSetting(db, 'kontak_wa'),
    });
  }));

  r.post('/registrasi', limiter, h(async (req, res) => {
    const input = createSchema.parse(req.body);
    if (!input.password) throw invalid('Wajib diisi', 'password');
    if (req.body?.setuju !== true) throw invalid('Anda harus menyetujui penggunaan data pribadi.', 'setuju');
    const out = await insertRegistrasi(db, input, null, req.ip);
    res.status(201).json({ kode: out.kode, biaya: out.biaya });
  }));

  const statusSchema = z.object({ kode: z.string().trim().min(5).max(30), email: z.string().trim().toLowerCase().email() });
  async function findOwn(kode: string, email: string) {
    const [row] = await db.query<{ id: string; status: string; nama: string; reason: string | null; biaya: number; dibebaskan: boolean; has_bukti: boolean }>(
      `SELECT id, status, nama, reason, biaya::float8 AS biaya, dibebaskan, bukti_data IS NOT NULL AS has_bukti FROM registrasi WHERE upper(kode) = upper($1) AND lower(email) = $2`, [kode, email]);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Kode atau email tidak cocok.');
    return row;
  }
  r.post('/registrasi/status', limiter, h(async (req, res) => {
    const b = statusSchema.parse(req.body);
    const { id: _id, ...row } = await findOwn(b.kode, b.email);
    res.json(row);
  }));
  r.post('/registrasi/bukti', limiter, h(async (req, res) => {
    const b = statusSchema.extend({ bukti: buktiSchema }).parse(req.body);
    const row = await findOwn(b.kode, b.email);
    if (row.status !== 'pending' && row.status !== 'needs_revision') throw conflict('Pendaftaran ini sudah diputuskan.');
    const buf = decodeBukti(b.bukti);
    await db.query(`UPDATE registrasi SET bukti_nama = $2, bukti_tipe = $3, bukti_data = $4, status = 'pending' WHERE id = $1`, [row.id, b.bukti.nama, b.bukti.tipe, buf]);
    await audit(db, { action: 'registrasi_bukti', entity: 'registrasi', entityId: row.id, ip: req.ip });
    res.status(204).end();
  }));
  return r;
}

/* ================= portal ================= */
const actorOf = (req: Request) => req.auth!;
const mayCreate = (roles: readonly Role[]) => roles.includes('SA') || canCreateRequest(roles, 'registrasi_siswa');
/** Admin/SA adalah verifikator pembayaran sekaligus pendaftar di loket, jadi boleh menyetujui pendaftaran buatannya sendiri. Staff tetap tidak boleh. */
const canSelfApprove = (roles: readonly Role[]) => roles.includes('SA') || roles.includes('Admin');

const LIST_COLS = `r.id, r.kode, r.status, r.nama, r.email, r.hp, r.tgl_lahir::text AS tgl_lahir, r.biaya::float8 AS biaya, r.dibebaskan,
  r.bukti_data IS NOT NULL AS has_bukti, r.requested_by, ru.name AS requested_by_name, r.reason, r.created_at, r.decided_at, r.siswa_id`;

export function registrasiRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));
  // Hanya SA, Admin, Staff. Peran Siswa punya U@own di modul siswa, jadi harus dikecualikan secara eksplisit:
  // data pendaftaran (nama, kontak, bukti bayar) milik orang lain.
  const staffOnly: RequestHandler = (req, _res, next) =>
    (req.auth?.roles.some((x) => x === 'SA' || x === 'Admin' || x === 'Staff') ? next() : next(forbidden('Anda tidak memiliki akses.')));
  const canView: RequestHandler[] = [authorize('siswa', 'update'), staffOnly];

  r.get('/', ...canView, h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const status = z.enum(['pending', 'approved', 'rejected', 'needs_revision', 'cancelled', 'all']).default('all').parse(req.query.status);
    const args: unknown[] = [];
    const w: string[] = [];
    if (status !== 'all') { args.push(status); w.push(`r.status = $${args.length}`); }
    if (pq.q) { args.push(likePattern(pq.q)); w.push(`(r.nama ILIKE $${args.length} OR r.email ILIKE $${args.length} OR r.kode ILIKE $${args.length} OR coalesce(r.hp,'') ILIKE $${args.length})`); }
    const from = `FROM registrasi r LEFT JOIN users ru ON ru.id = r.requested_by ${w.length ? 'WHERE ' + w.join(' AND ') : ''}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args);
    const items = await db.query(`SELECT ${LIST_COLS} ${from} ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json({ ...paged(items, n!, pq), canCreate: mayCreate(actorOf(req).roles) });
  }));

  r.get('/:id', ...canView, h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const [row] = await db.query(
      `SELECT ${LIST_COLS}, r.jenis_kelamin, r.alamat, r.sekolah, r.wali_nama, r.wali_hp, r.wali_hubungan, r.bukti_nama, r.bukti_tipe
         FROM registrasi r LEFT JOIN users ru ON ru.id = r.requested_by WHERE r.id = $1`, [id]);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Pendaftaran tidak ditemukan.');
    const programs = await db.query(
      `SELECT rp.program_id, p.name AS program, rp.level_id, l.nama AS level FROM registrasi_program rp
         JOIN programs p ON p.id = rp.program_id JOIN levels l ON l.id = rp.level_id WHERE rp.registrasi_id = $1 ORDER BY rp.program_id`, [id]);
    res.json({ item: row, programs });
  }));

  r.get('/:id/bukti', ...canView, h(async (req, res) => {
    const [row] = await db.query<{ bukti_tipe: string | null; bukti_data: Buffer | null; bukti_nama: string | null }>(
      'SELECT bukti_tipe, bukti_data, bukti_nama FROM registrasi WHERE id = $1', [idSchema.parse(req.params.id)]);
    if (!row?.bukti_data) throw new AppError(404, 'NOT_FOUND', 'Bukti bayar belum diunggah.');
    res.set({ 'Content-Type': row.bukti_tipe!, 'Content-Disposition': `inline; filename="bukti-bayar"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    res.send(Buffer.from(row.bukti_data));
  }));

  r.post('/', authorize('siswa', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    if (!mayCreate(a.roles)) throw forbidden('Peran Anda tidak boleh membuat pendaftaran.');
    const out = await insertRegistrasi(db, createSchema.parse(req.body), a.userId, req.ip);
    res.status(201).json(out);
  }));

  r.post('/:id/bukti', ...canView, h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const b = buktiSchema.parse(req.body);
    const [row] = await db.query<{ status: string }>('SELECT status FROM registrasi WHERE id = $1', [id]);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Pendaftaran tidak ditemukan.');
    if (row.status !== 'pending' && row.status !== 'needs_revision') throw conflict('Pendaftaran ini sudah diputuskan.');
    await db.query(`UPDATE registrasi SET bukti_nama = $2, bukti_tipe = $3, bukti_data = $4, status = 'pending' WHERE id = $1`, [id, b.nama, b.tipe, decodeBukti(b)]);
    await audit(db, { actorId: actorOf(req).userId, action: 'registrasi_bukti', entity: 'registrasi', entityId: id, ip: req.ip });
    res.status(204).end();
  }));

  r.post('/:id/decide', ...canView, h(async (req, res) => {
    const a = actorOf(req);
    const id = idSchema.parse(req.params.id);
    const b = z.object({ decision: z.enum(['approve', 'reject', 'revise']), reason: z.string().trim().max(500).optional(), waive: z.boolean().optional() }).parse(req.body);
    if (b.decision !== 'approve' && !b.reason) throw new AppError(400, 'VALIDATION', 'Alasan wajib diisi untuk penolakan atau permintaan revisi.');
    await db.transaction(async (tx) => {
      const [reg] = await tx.query<any>('SELECT * FROM registrasi WHERE id = $1', [id]);
      if (!reg) throw new AppError(404, 'NOT_FOUND', 'Pendaftaran tidak ditemukan.');
      if (reg.status !== 'pending') throw conflict('Pendaftaran ini sudah diputuskan atau perlu revisi dari pendaftar.');
      const chk = canDecide({ id: a.userId, roles: a.roles }, 'registrasi_siswa', reg.requested_by ?? '');
      const selfOk = chk.reason === 'SELF_APPROVAL' && canSelfApprove(a.roles);
      if (!chk.allowed && !selfOk) throw forbidden(chk.reason === 'SELF_APPROVAL' ? 'Anda tidak boleh menyetujui pendaftaran buatan sendiri.' : 'Hanya Admin atau SA yang boleh memutuskan pendaftaran.');
      if (b.decision === 'approve') {
        const bebas = reg.dibebaskan || b.waive === true;
        // pembayaran diverifikasi sebelum approval: wajib ada bukti kecuali dibebaskan atau biaya 0
        if (!bebas && Number(reg.biaya) > 0 && !reg.bukti_data) throw conflict('Bukti pembayaran belum ada. Minta pendaftar mengunggah bukti, atau bebaskan biaya.');
        const picks = await tx.query<{ program_id: number; level_id: string }>('SELECT program_id, level_id FROM registrasi_program WHERE registrasi_id = $1', [id]);
        await assertLevelsValid(tx, picks);
        const bio: Biodata = {
          nama: reg.nama, tgl_lahir: reg.tgl_lahir instanceof Date ? reg.tgl_lahir.toISOString().slice(0, 10) : String(reg.tgl_lahir).slice(0, 10),
          jenis_kelamin: reg.jenis_kelamin, alamat: reg.alamat, hp: reg.hp, email: reg.email, sekolah: reg.sekolah,
          wali_nama: reg.wali_nama, wali_hp: reg.wali_hp, wali_hubungan: reg.wali_hubungan,
        };
        const siswaId = await createSiswa(tx, bio, picks, { passwordHash: reg.password_hash, actorId: a.userId, ip: req.ip });
        await tx.query(
          `UPDATE registrasi SET status = 'approved', siswa_id = $2, decided_by = $3, decided_at = now(), password_hash = NULL,
                  dibebaskan = $4, dibebaskan_oleh = CASE WHEN $4 AND NOT dibebaskan THEN $3 ELSE dibebaskan_oleh END, reason = $5 WHERE id = $1`,
          [id, siswaId, a.userId, bebas, b.reason ?? null]);
      } else {
        const st = b.decision === 'reject' ? 'rejected' : 'needs_revision';
        await tx.query(`UPDATE registrasi SET status = $2, decided_by = $3, decided_at = now(), reason = $4 ${st === 'rejected' ? ', password_hash = NULL' : ''} WHERE id = $1`, [id, st, a.userId, b.reason]);
      }
      await audit(tx, { actorId: a.userId, action: `registrasi_${b.decision}`, entity: 'registrasi', entityId: id, ip: req.ip });
    });
    res.status(204).end();
  }));

  r.post('/:id/cancel', ...canView, h(async (req, res) => {
    const a = actorOf(req);
    const id = idSchema.parse(req.params.id);
    const [reg] = await db.query<{ status: string; requested_by: string | null }>('SELECT status, requested_by FROM registrasi WHERE id = $1', [id]);
    if (!reg) throw new AppError(404, 'NOT_FOUND', 'Pendaftaran tidak ditemukan.');
    if (reg.status !== 'pending' && reg.status !== 'needs_revision') throw conflict('Pendaftaran ini sudah diputuskan.');
    if (reg.requested_by !== a.userId) throw forbidden('Hanya pembuat pendaftaran yang bisa membatalkannya.');
    await db.query(`UPDATE registrasi SET status = 'cancelled', decided_at = now(), password_hash = NULL WHERE id = $1`, [id]);
    await audit(db, { actorId: a.userId, action: 'registrasi_cancel', entity: 'registrasi', entityId: id, ip: req.ip });
    res.status(204).end();
  }));

  // pengaturan biaya & info pembayaran: Admin/SA
  r.get('/settings/all', ...canView, h(async (_req, res) => {
    res.json({ biaya_registrasi: Number(await getSetting(db, 'biaya_registrasi')) || 0, info_pembayaran: await getSetting(db, 'info_pembayaran'), kontak_wa: await getSetting(db, 'kontak_wa') });
  }));
  r.put('/settings/all', authorize('access', 'update'), h(async (req, res) => {
    const b = z.object({ biaya_registrasi: z.number().int().min(0).max(100_000_000), info_pembayaran: z.string().trim().max(1000), kontak_wa: z.string().trim().regex(/^(\+?\d{8,15})?$/, 'Isi nomor saja, contoh 6281234567890').optional() }).parse(req.body);
    for (const [k, v] of Object.entries({ biaya_registrasi: String(b.biaya_registrasi), info_pembayaran: b.info_pembayaran, ...(b.kontak_wa !== undefined ? { kontak_wa: b.kontak_wa.replace(/^\+/, '') } : {}) }))
      await db.query(`INSERT INTO settings (key, value, updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now(), updated_by = $3`, [k, v, actorOf(req).userId]);
    await audit(db, { actorId: actorOf(req).userId, action: 'settings_update', entity: 'settings', meta: { keys: ['biaya_registrasi', 'info_pembayaran', 'kontak_wa'] }, ip: req.ip });
    res.status(204).end();
  }));
  void can;
  return r;
}
