import { approverPerProgram, bulanBebasCuti, canCreateRequest, canDecide, CUTI_MAKS_BULAN, isApprover, scopesOf } from '@ecc/shared';
import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { ruteSetujuiSemua } from '../../core/massal';
import { likePattern, offsetOf, paged, pageQuery } from '../../core/paging';
import type { AuthContext } from '../../core/rbac';
import { batasSiswa, batasTagihan } from '../../core/scope';
import { tanggalId } from '../../core/validators';
import { TAGIHAN_SEDIKIT_SQL, todayJakarta } from '../keuangan/service';
import { batalkanCuti, batasCuti, CUTI_SQL, dampakCuti, kelasTerdampak, kunciSiswa, masukLagi, periksaMulai, pilihanKembali, setujuiCuti, type CutiSiswa } from './service';
import { tambahBulan } from './tagihan';

const idSchema = z.guid();
const alasan = z.string({ error: 'Wajib diisi' }).trim().min(3, 'Minimal 3 karakter').max(300);
const keputusan = z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(300).optional() });
type Keputusan = z.infer<typeof keputusan>;
/** Mulai cuti paling jauh (bulan), supaya pengajuan tidak dibuat untuk rencana yang belum pasti. */
const MAKS_DEPAN = 3;
const MAKS_HARI_PEGAWAI = 366;
const tidakAda = () => new AppError(404, 'NOT_FOUND', 'Pengajuan cuti tidak ditemukan.');

/** Koordinator Program: hanya cuti guru yang mengajar di programnya. Orang yang juga memegang peran lain diputuskan HR & Keuangan, Principal, Admin, atau SA. `u` = pemohon. */
const GURU_SAJA = `NOT EXISTS (SELECT 1 FROM user_roles ur JOIN roles ro ON ro.id = ur.role_id WHERE ur.user_id = c.user_id AND ro.code NOT IN ('Guru','KoorLevel'))`;
const guruDi = (kolom: 'program' | 'level', p: string) => (kolom === 'program'
  ? `EXISTS (SELECT 1 FROM guru g WHERE g.user_id = c.user_id AND (g.program_ids::int[] && ${p}::int[] OR EXISTS (SELECT 1 FROM jadwal j WHERE j.guru_id = g.id AND j.program_id = ANY(${p}::int[]))))`
  : `EXISTS (SELECT 1 FROM guru g JOIN jadwal j ON j.guru_id = g.id WHERE g.user_id = c.user_id AND j.level_id = ANY(${p}::uuid[]))`);
/** Cuti pegawai `c` yang boleh diputuskan. */
export function batasPutusPegawai(auth: AuthContext, args: unknown[]) {
  if (!approverPerProgram(auth.roles, 'cuti_pegawai')) return isApprover(auth.roles, 'cuti_pegawai') ? 'true' : 'false';
  args.push(auth.program_ids);
  return `(${guruDi('program', `$${args.length}`)} AND ${GURU_SAJA})`;
}

export function cutiRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));
  const punya = (req: Request, ...x: string[]) => req.auth!.roles.some((p) => x.includes(p));
  const isAdmin = (req: Request) => punya(req, 'SA', 'Admin');
  const izin = (boleh: (req: Request) => boolean): RequestHandler => (req, _res, next) => next(boleh(req) ? undefined : forbidden());
  const lihatSiswa = izin((req) => punya(req, 'SA', 'Admin', 'Principal', 'KoorProgram', 'KoorLevel', 'FrontOffice', 'Staff'));
  const lihatPegawai = izin((req) => punya(req, 'SA', 'Admin', 'Principal', 'HRKeuangan', 'KoorProgram', 'KoorLevel', 'Staff'));
  const penyetuju = (objek: 'cuti_siswa' | 'cuti_pegawai') => izin((req) => isApprover(req.auth!.roles, objek));

  /** Siswa `s` yang boleh dilihat (read) atau diurus cutinya (update). Siswa di dua program cukup diputuskan salah satu Koordinator Program (keputusan pemilik). */
  const batasS = (req: Request, aksi: 'read' | 'update', args: unknown[]) => batasSiswa(req.auth!, scopesOf(req.auth!.roles, 'siswa', aksi).filter((x) => x !== 'own'), 's', args) ?? 'true';

  /* ================= siswa ================= */
  async function siswaSaya(req: Request) {
    const [s] = canCreateRequest(req.auth!.roles, 'cuti_siswa') ? await db.query<{ id: string }>(`SELECT id FROM siswa WHERE user_id = $1 AND status = 'active'`, [req.auth!.userId]) : [];
    if (!s) throw forbidden('Akun ini tidak terhubung ke data siswa.');
    return s.id;
  }
  const lengkap = <T extends CutiSiswa>(c: T) => ({ ...c, batas: batasCuti(c), pilihan_kembali: pilihanKembali(c), bisa_batal: c.status === 'pending' || (c.status === 'approved' && !c.tanggal_kembali && todayJakarta() < c.tanggal_mulai) });
  const DETAIL_SQL = CUTI_SQL.replace(' FROM cuti_siswa c', ', c.alasan, c.reason, c.created_at FROM cuti_siswa c');

  r.get('/siswa/saya', h(async (req, res) => {
    const siswaId = await siswaSaya(req);
    const items = (await db.query<CutiSiswa>(`${DETAIL_SQL} WHERE c.siswa_id = $1 ORDER BY c.created_at DESC LIMIT 20`, [siswaId])).map(lengkap);
    const kini = todayJakarta();
    const setelah = items.filter((c) => c.status === 'approved' && c.tanggal_kembali).map((c) => tambahBulan(c.tanggal_kembali!, 1));
    res.json({ items, mulai_min: [kini, ...setelah].sort().at(-1), mulai_maks: tambahBulan(kini, MAKS_DEPAN), maks_bulan: CUTI_MAKS_BULAN });
  }));

  r.post('/siswa', h(async (req, res) => {
    const siswaId = await siswaSaya(req);
    const b = z.object({
      tanggal_mulai: tanggalId,
      lama: z.number().int().min(1, 'Minimal 1 bulan').max(CUTI_MAKS_BULAN, `Paling lama ${CUTI_MAKS_BULAN} bulan`), alasan,
    }).parse(req.body);
    if (b.tanggal_mulai < todayJakarta()) throw invalid('Tanggal mulai sudah lewat.', 'tanggal_mulai');
    if (b.tanggal_mulai > tambahBulan(todayJakarta(), MAKS_DEPAN)) throw invalid(`Paling jauh ${MAKS_DEPAN} bulan ke depan.`, 'tanggal_mulai');
    const c = { tanggal_mulai: b.tanggal_mulai, bulan_mulai: bulanBebasCuti(b.tanggal_mulai) };
    const id = await db.transaction(async (tx) => {
      await kunciSiswa(tx, siswaId);
      const [p] = await tx.query(`SELECT 1 FROM cuti_siswa WHERE siswa_id = $1 AND status = 'pending'`, [siswaId]);
      if (p) throw conflict('Masih ada pengajuan cuti yang menunggu. Batalkan dulu atau tunggu hasilnya.');
      await periksaMulai(tx, siswaId, c);
      const [row] = await tx.query<{ id: string }>('INSERT INTO cuti_siswa (siswa_id, tanggal_mulai, bulan_mulai, lama, alasan, requested_by) VALUES ($1,$2::date,$3::date,$4,$5,$6) RETURNING id', [siswaId, c.tanggal_mulai, c.bulan_mulai, b.lama, b.alasan, req.auth!.userId]);
      await audit(tx, { actorId: req.auth!.userId, action: 'cuti_siswa_ajukan', entity: 'siswa', entityId: siswaId, meta: { ...c, lama: b.lama }, ip: req.ip });
      return row!.id;
    });
    res.status(201).json({ id });
  }));

  r.get('/siswa', lihatSiswa, h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const status = z.enum(['pending', 'berjalan', 'lewat', 'rejected', 'all']).default('pending').parse(req.query.status);
    const args: unknown[] = [];
    let w = { pending: `c.status = 'pending'`, berjalan: `c.status = 'approved' AND c.tanggal_kembali IS NULL AND c.nonaktif_at IS NULL`, lewat: 'c.nonaktif_at IS NOT NULL AND c.daftar_ulang_at IS NULL', rejected: `c.status = 'rejected'`, all: 'true' }[status];
    if (pq.q) { args.push(likePattern(pq.q)); w += ` AND (s.nama ILIKE $1 OR s.no_induk ILIKE $1)`; }
    w = `(${w}) AND ${batasS(req, 'read', args)}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM cuti_siswa c JOIN siswa s ON s.id = c.siswa_id WHERE ${w}`, args) as [{ n: number }];
    // tunggakan hanya untuk yang boleh melihat tagihan; koordinator hanya tagihan programnya
    const uang = scopesOf(req.auth!.roles, 'tagihan', 'read');
    const bt = uang.length ? batasTagihan(req.auth!, uang, args) : null;
    const tunggakan = uang.length ? `(SELECT coalesce(sum(t.sisa), 0)::float8 FROM (${TAGIHAN_SEDIKIT_SQL}) t WHERE t.siswa_id = s.id AND NOT t.batal ${bt ? `AND ${bt}` : ''})` : 'NULL::float8';
    const items = await db.query<CutiSiswa>(
      `${DETAIL_SQL.replace(' FROM cuti_siswa c', `, s.nama, s.no_induk, s.hp, s.wali_hp, u.name AS diputuskan_oleh,
          (SELECT string_agg(p.name || ' - ' || l.nama, ', ' ORDER BY p.id) FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id WHERE e.siswa_id = s.id AND e.status = 'active') AS program,
          ${tunggakan} AS belum_dibayar
        FROM cuti_siswa c`)} JOIN siswa s ON s.id = c.siswa_id LEFT JOIN users u ON u.id = c.decided_by WHERE ${w}
        ORDER BY ${status === 'pending' ? 'c.created_at' : 'c.tanggal_mulai DESC, c.created_at DESC'}, c.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    const lengkapi = [];
    // alasannya sering soal kesehatan atau keluarga, jadi hanya untuk yang memutuskan; yang lain cukup tanggalnya
    const putus = isApprover(req.auth!.roles, 'cuti_siswa');
    for (const c of items as (CutiSiswa & { alasan: string | null; reason: string | null; hp: string | null })[]) lengkapi.push({ ...lengkap(c), alasan: putus ? c.alasan : null, reason: putus ? c.reason : null, hp: mengurus(req) ? c.hp : null, dampak: c.status === 'pending' && uang.length ? await dampakCuti(db, c) : [] });
    res.json({ ...paged(lengkapi, n, pq), canDecide: putus, canManage: mengurus(req) });
  }));

  /** Membatalkan dan mencatat masuk lagi atas nama siswa: yang mengurus data siswa. */
  const mengurus = (req: Request) => scopesOf(req.auth!.roles, 'siswa', 'update').some((x) => x === 'all' || x === 'program');
  /** Membaca satu cuti sambil mengunci siswanya. Siswa hanya cutinya sendiri; yang mengurus data siswa sesuai cakupannya. */
  async function ambil(tx: Db, req: Request, id: string) {
    const args: unknown[] = [id, req.auth!.userId];
    const boleh = mengurus(req) ? batasS(req, 'update', args) : 'false';
    const [x] = await tx.query<{ siswa_id: string }>(`SELECT c.siswa_id FROM cuti_siswa c JOIN siswa s ON s.id = c.siswa_id WHERE c.id = $1 AND (s.user_id = $2::uuid OR ${boleh})`, args);
    if (!x) throw tidakAda();
    await kunciSiswa(tx, x.siswa_id);
    return (await tx.query<CutiSiswa & { requested_by: string | null }>(`${CUTI_SQL.replace(' FROM cuti_siswa c', ', c.requested_by FROM cuti_siswa c')} WHERE c.id = $1`, [id]))[0]!;
  }

  async function putuskanSiswa(req: Request, id: string, b: Keputusan) {
    const a = req.auth!;
    await db.transaction(async (tx) => {
      const c = await ambil(tx, req, id);
      if (c.status !== 'pending') throw conflict('Pengajuan ini sudah diproses.');
      if (!canDecide({ id: a.userId, roles: a.roles }, 'cuti_siswa', c.requested_by ?? '').allowed) throw forbidden('Cuti siswa diputuskan Koordinator Program, Admin, atau SA.');
      if (b.decision === 'reject') {
        if (!b.reason) throw invalid('Alasan penolakan wajib diisi.', 'reason');
        await tx.query(`UPDATE cuti_siswa SET status = 'rejected', reason = $2, decided_by = $3, decided_at = now() WHERE id = $1`, [id, b.reason, a.userId]);
      } else {
        const [s] = await tx.query<{ status: string }>('SELECT status FROM siswa WHERE id = $1', [c.siswa_id]);
        if (s!.status !== 'active') throw conflict('Siswa ini nonaktif.');
        await setujuiCuti(tx, c, a.userId);
      }
      await audit(tx, { actorId: a.userId, action: `cuti_siswa_${b.decision}`, entity: 'siswa', entityId: c.siswa_id, meta: { tanggal_mulai: c.tanggal_mulai, bulan_mulai: c.bulan_mulai, lama: c.lama }, ip: req.ip });
    });
  }

  r.post('/siswa/:id/decide', penyetuju('cuti_siswa'), h(async (req, res) => {
    await putuskanSiswa(req, idSchema.parse(req.params.id), keputusan.parse(req.body));
    res.status(204).end();
  }));

  ruteSetujuiSemua(r, '/siswa', {
    izin: [penyetuju('cuti_siswa')],
    daftar: async (req) => {
      const a = req.auth!;
      const args: unknown[] = [];
      const rows = await db.query<{ id: string; nama: string; no_induk: string; mulai: string; lama: number; requested_by: string | null }>(
        `SELECT c.id, s.nama, s.no_induk, c.tanggal_mulai::text AS mulai, c.lama, c.requested_by FROM cuti_siswa c JOIN siswa s ON s.id = c.siswa_id WHERE c.status = 'pending' AND ${batasS(req, 'update', args)} ORDER BY c.created_at, c.id`, args);
      return rows.map((c) => ({ id: c.id, judul: `${c.nama} (${c.no_induk})`, ket: `mulai ${c.mulai}, bebas biaya ${c.lama} bulan`, boleh: canDecide({ id: a.userId, roles: a.roles }, 'cuti_siswa', c.requested_by ?? '').allowed }));
    },
    setujui: (req, id) => putuskanSiswa(req, id, { decision: 'approve' }),
  });

  r.post('/siswa/:id/batal', h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    await db.transaction(async (tx) => {
      const c = await ambil(tx, req, id);
      if (c.status === 'cancelled') throw conflict('Cuti ini sudah dibatalkan.');
      if (c.status === 'rejected') throw conflict('Pengajuan cuti ini sudah ditolak, jadi tidak perlu dibatalkan.');
      if (!lengkap(c).bisa_batal) throw conflict('Cuti yang sudah berjalan tidak bisa dibatalkan. Pakai Masuk lagi.');
      await batalkanCuti(tx, c, req.auth!.userId);
      await audit(tx, { actorId: req.auth!.userId, action: 'cuti_siswa_batal', entity: 'siswa', entityId: c.siswa_id, ip: req.ip });
    });
    res.status(204).end();
  }));

  /** Dinyatakan siswa sendiri atau staf. Tanpa ini siswa tetap dianggap cuti sampai batasnya. */
  r.post('/siswa/:id/kembali', h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const { tanggal } = z.object({ tanggal: tanggalId }).parse(req.body);
    const tagihan = await db.transaction(async (tx) => {
      const c = await ambil(tx, req, id);
      const n = await masukLagi(tx, c, tanggal, req.auth!.userId);
      await audit(tx, { actorId: req.auth!.userId, action: 'cuti_siswa_kembali', entity: 'siswa', entityId: c.siswa_id, meta: { tanggal }, ip: req.ip });
      return n;
    });
    res.json({ tagihan });
  }));

  /* ================= guru dan staf ================= */
  const PEGAWAI = `SELECT c.id, c.user_id, c.tanggal_mulai::text AS tanggal_mulai, c.tanggal_selesai::text AS tanggal_selesai, c.alasan, c.status, c.reason, c.created_at, u.name AS nama, d.name AS diputuskan_oleh,
      EXISTS (SELECT 1 FROM user_roles ur JOIN roles ro ON ro.id = ur.role_id WHERE ur.user_id = u.id AND ro.code = 'Guru') AS guru
    FROM cuti_pegawai c JOIN users u ON u.id = c.user_id LEFT JOIN users d ON d.id = c.decided_by`;
  interface Pegawai { id: string; user_id: string; tanggal_mulai: string; tanggal_selesai: string; alasan: string | null; status: string; guru: boolean }
  const denganKelas = async (items: Pegawai[]) => {
    const out = [];
    for (const c of items) out.push({ ...c, kelas: c.guru && ['pending', 'approved'].includes(c.status) ? await kelasTerdampak(db, c.user_id, c.tanggal_mulai, c.tanggal_selesai) : [] });
    return out;
  };

  r.get('/pegawai/saya', h(async (req, res) => {
    if (!canCreateRequest(req.auth!.roles, 'cuti_pegawai')) throw forbidden();
    res.json({ items: await denganKelas(await db.query<Pegawai>(`${PEGAWAI} WHERE c.user_id = $1 ORDER BY c.created_at DESC LIMIT 30`, [req.auth!.userId])) });
  }));

  r.post('/pegawai', h(async (req, res) => {
    const a = req.auth!;
    if (!canCreateRequest(a.roles, 'cuti_pegawai')) throw forbidden('Pengajuan ini untuk guru dan staf.');
    const b = z.object({ tanggal_mulai: tanggalId, tanggal_selesai: tanggalId, alasan }).parse(req.body);
    if (b.tanggal_mulai < todayJakarta()) throw invalid('Tanggal mulai sudah lewat.', 'tanggal_mulai');
    if (b.tanggal_selesai < b.tanggal_mulai) throw invalid('Tanggal selesai tidak boleh sebelum tanggal mulai.', 'tanggal_selesai');
    if ((Date.parse(b.tanggal_selesai) - Date.parse(b.tanggal_mulai)) / 864e5 >= MAKS_HARI_PEGAWAI) throw invalid('Paling lama satu tahun.', 'tanggal_selesai');
    const id = await db.transaction(async (tx) => {
      await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [a.userId]);
      const ada = await tx.query<{ status: string }>(`SELECT status FROM cuti_pegawai WHERE user_id = $1 AND (status = 'pending' OR (status = 'approved' AND tanggal_mulai <= $3::date AND tanggal_selesai >= $2::date))`, [a.userId, b.tanggal_mulai, b.tanggal_selesai]);
      if (ada.some((x) => x.status === 'pending')) throw conflict('Masih ada pengajuan cuti yang menunggu. Batalkan dulu atau tunggu hasilnya.');
      if (ada.length) throw invalid('Anda sudah punya cuti yang disetujui pada tanggal itu.', 'tanggal_mulai');
      const [row] = await tx.query<{ id: string }>('INSERT INTO cuti_pegawai (user_id, tanggal_mulai, tanggal_selesai, alasan) VALUES ($1,$2::date,$3::date,$4) RETURNING id', [a.userId, b.tanggal_mulai, b.tanggal_selesai, b.alasan]);
      await audit(tx, { actorId: a.userId, action: 'cuti_pegawai_ajukan', entity: 'cuti_pegawai', entityId: row!.id, meta: { dari: b.tanggal_mulai, sampai: b.tanggal_selesai }, ip: req.ip });
      return row!.id;
    });
    res.status(201).json({ id });
  }));

  /**
   * Admin, SA, Principal, dan HR & Keuangan melihat semua. Koordinator Program: cuti guru di programnya. Staff dan Koordinator Level hanya cuti guru yang disetujui,
   * tanpa alasannya, supaya tahu kelas mana yang perlu guru pengganti.
   */
  r.get('/pegawai', lihatPegawai, h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const status = z.enum(['pending', 'approved', 'rejected', 'all']).default('pending').parse(req.query.status);
    const a = req.auth!;
    const args: unknown[] = [];
    const w: string[] = [];
    const putus = isApprover(a.roles, 'cuti_pegawai');
    if (putus) w.push(batasPutusPegawai(req.auth!, args));
    else {
      w.push(`c.status = 'approved' AND EXISTS (SELECT 1 FROM guru g WHERE g.user_id = c.user_id)`);
      if (!punya(req, 'Staff')) { args.push(a.level_ids); w.push(guruDi('level', `$${args.length}`)); }
    }
    // "disetujui" = yang masih perlu diketahui, bukan arsip
    if (status === 'approved') w.push(`c.status = 'approved' AND c.tanggal_selesai >= (now() AT TIME ZONE 'Asia/Jakarta')::date`);
    else if (status !== 'all') { args.push(status); w.push(`c.status = $${args.length}`); }
    if (pq.q) { args.push(likePattern(pq.q)); w.push(`u.name ILIKE $${args.length}`); }
    const where = w.length ? `WHERE ${w.join(' AND ')}` : '';
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM cuti_pegawai c JOIN users u ON u.id = c.user_id ${where}`, args) as [{ n: number }];
    const items = await db.query<Pegawai>(`${PEGAWAI} ${where} ORDER BY ${status === 'pending' ? 'c.created_at' : status === 'approved' ? 'c.tanggal_mulai, c.created_at' : 'c.tanggal_mulai DESC, c.created_at DESC'}, c.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json({ ...paged(await denganKelas(putus ? items : items.map((x) => ({ ...x, alasan: null }))), n, pq), canDecide: putus, canCancel: isAdmin(req) });
  }));

  async function putuskanPegawai(req: Request, id: string, b: Keputusan) {
    const a = req.auth!;
    await db.transaction(async (tx) => {
      const args: unknown[] = [id];
      const [c] = await tx.query<{ user_id: string; status: string; lewat: boolean }>(`SELECT c.user_id, c.status, c.tanggal_selesai < (now() AT TIME ZONE 'Asia/Jakarta')::date AS lewat FROM cuti_pegawai c WHERE c.id = $1 AND ${batasPutusPegawai(req.auth!, args)} FOR UPDATE`, args);
      if (!c) throw tidakAda();
      const chk = canDecide({ id: a.userId, roles: a.roles }, 'cuti_pegawai', c.user_id);
      if (!chk.allowed) throw forbidden(chk.reason === 'SELF_APPROVAL' ? 'Anda tidak boleh menyetujui cuti sendiri.' : 'Cuti ini diputuskan Koordinator Program, HR & Keuangan, Principal, Admin, atau SA.');
      if (c.status !== 'pending') throw conflict('Pengajuan ini sudah diproses.');
      if (b.decision === 'reject' && !b.reason) throw invalid('Alasan penolakan wajib diisi.', 'reason');
      if (b.decision === 'approve' && c.lewat) throw conflict('Tanggal cutinya sudah lewat.');
      await tx.query('UPDATE cuti_pegawai SET status = $2, reason = $3, decided_by = $4, decided_at = now() WHERE id = $1', [id, b.decision === 'approve' ? 'approved' : 'rejected', b.reason ?? null, a.userId]);
      await audit(tx, { actorId: a.userId, action: `cuti_pegawai_${b.decision}`, entity: 'cuti_pegawai', entityId: id, meta: { alasan: b.reason }, ip: req.ip });
    });
  }

  r.post('/pegawai/:id/decide', penyetuju('cuti_pegawai'), h(async (req, res) => {
    await putuskanPegawai(req, idSchema.parse(req.params.id), keputusan.parse(req.body));
    res.status(204).end();
  }));

  ruteSetujuiSemua(r, '/pegawai', {
    izin: [penyetuju('cuti_pegawai')],
    daftar: async (req) => {
      const a = req.auth!;
      const args: unknown[] = [];
      const rows = await db.query<{ id: string; nama: string; dari: string; sampai: string; user_id: string }>(
        `SELECT c.id, u.name AS nama, c.tanggal_mulai::text AS dari, c.tanggal_selesai::text AS sampai, c.user_id FROM cuti_pegawai c JOIN users u ON u.id = c.user_id WHERE c.status = 'pending' AND ${batasPutusPegawai(req.auth!, args)} ORDER BY c.created_at, c.id`, args);
      return rows.map((c) => ({ id: c.id, judul: c.nama, ket: c.dari === c.sampai ? c.dari : `${c.dari} s.d. ${c.sampai}`, boleh: canDecide({ id: a.userId, roles: a.roles }, 'cuti_pegawai', c.user_id).allowed }));
    },
    setujui: (req, id) => putuskanPegawai(req, id, { decision: 'approve' }),
  });

  /** Pemohon: selama menunggu atau sebelum mulai. Admin/SA: sampai cutinya selesai. Guru pengganti yang sudah ditunjuk tidak ikut berubah. */
  r.post('/pegawai/:id/batal', h(async (req, res) => {
    const a = req.auth!;
    const id = idSchema.parse(req.params.id);
    await db.transaction(async (tx) => {
      const [c] = await tx.query<{ user_id: string; status: string; mulai: string; selesai: string }>('SELECT user_id, status, tanggal_mulai::text AS mulai, tanggal_selesai::text AS selesai FROM cuti_pegawai WHERE id = $1 FOR UPDATE', [id]);
      if (!c || (c.user_id !== a.userId && !isAdmin(req))) throw tidakAda();
      const kini = todayJakarta();
      if (c.status !== 'pending' && !(c.status === 'approved' && (isAdmin(req) ? kini <= c.selesai : kini < c.mulai))) throw conflict('Cuti ini sudah berjalan atau sudah diputuskan, jadi tidak bisa dibatalkan.');
      await tx.query(`UPDATE cuti_pegawai SET status = 'cancelled' WHERE id = $1`, [id]);
      await audit(tx, { actorId: a.userId, action: 'cuti_pegawai_batal', entity: 'cuti_pegawai', entityId: id, ip: req.ip });
    });
    res.status(204).end();
  }));
  return r;
}
