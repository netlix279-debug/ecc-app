import { can, scopesOf, WALI_HUBUNGAN, type Role } from '@ecc/shared';
import { pertemuanSejakMulai } from '../keuangan/coding';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { likePattern, MAKS_UNDUH, offsetOf, paged, pageQuery, tanpaJumlah } from '../../core/paging';
import { authorize } from '../../core/rbac';
import { batas, bolehProgram, siswaLengkap, siswaScopeSql, tahuJumlahSiswa } from '../../core/scope';
import { assertLevelsValid, biodataSchema, emailTaken, siswaHarusAktif, validateBiodata } from './service';
import { batalkanMendatang, tagihanMendatang, cekTarifPrivat, gantiLevel, jatahGratis, levelPrivat, masihGratis, privatHampirHabis } from '../keuangan/service';
import { namaResmi } from '../sekolah/service';
import { daftarUlangBilaPerlu } from '../cuti/service';
import { metodeBayar, parseSebagian } from '../../core/validators';
import { jadwalUntuk, sedangCuti, setJadwal } from './jadwal';

const idSchema = z.guid();
const COLS = `s.id, s.no_induk, s.nama, s.tgl_lahir::text AS tgl_lahir, s.jenis_kelamin, s.alamat, s.hp, s.email, s.sekolah, s.wali_nama, s.wali_hp, s.wali_hubungan, s.kelas_sekolah, s.asal_info, s.tujuan_kursus, s.setuju_promosi, s.setuju_promosi_at, s.status, date_part('year', age((now() AT TIME ZONE 'Asia/Jakarta')::date, s.tgl_lahir))::int AS umur, s.user_id IS NOT NULL AS punya_akun, s.created_at,
  ${sedangCuti('s.id', `(now() AT TIME ZONE 'Asia/Jakarta')`)} AS cuti, EXISTS (SELECT 1 FROM cuti_siswa x WHERE x.siswa_id = s.id AND x.nonaktif_at IS NOT NULL AND x.daftar_ulang_at IS NULL) AS perlu_daftar_ulang`;
/** Yang diperlukan untuk mengajar dan menghubungi wali. Guru dan Koordinator Level hanya menerima ini. */
const RINGKAS = ['id', 'no_induk', 'nama', 'umur', 'kelas_sekolah', 'tujuan_kursus', 'wali_nama', 'wali_hp', 'status', 'cuti', 'program_aktif'];
const biodataUntuk = ({ lengkap, ...x }: any) => (lengkap ? x : Object.fromEntries(Object.entries(x).filter(([k]) => RINGKAS.includes(k))));
const actorOf = (req: Request) => req.auth!;
/** Boleh mengubah data siswa lain; siswa sendiri hanya lewat pengajuan. */
const mengubah = (roles: readonly Role[]) => scopesOf(roles, 'siswa', 'update').some((x) => x === 'all' || x === 'program');

export function siswaRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  /** Memuat satu siswa sesuai scope pemanggil; di luar scope dianggap tidak ada. */
  async function load(req: Request, id: string) {
    const args: unknown[] = [id];
    const scope = siswaScopeSql(req, 's', args);
    const [row] = await db.query<any>(`SELECT ${COLS}, ${siswaLengkap(actorOf(req), req.scopes!, 's', args)} AS lengkap FROM siswa s WHERE s.id = $1 ${scope ? 'AND ' + scope : ''}`, args);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Siswa tidak ditemukan.');
    return row;
  }

  /** Program siswa yang ditampilkan: koordinator hanya melihat program atau level yang dipegangnya, bukan program lain yang juga diikuti siswa itu. */
  const enrTampil = (req: Request, args: unknown[]) => {
    const s = req.scopes!;
    const b = s.includes('kelas') || s.includes('own') ? null : batas(actorOf(req), s, args, { program: 'e.program_id', level: 'e.level_id' });
    return b ? `AND ${b}` : '';
  };

  r.get('/', authorize('siswa', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const status = z.enum(['active', 'inactive', 'all', 'gratis_habis', 'privat_habis']).default('all').parse(req.query.status);
    const args: unknown[] = [];
    const w: string[] = [];
    const sc = siswaScopeSql(req, 's', args);
    if (sc) w.push(sc);
    if (status === 'gratis_habis') w.push(`s.status = 'active' AND EXISTS (SELECT 1 FROM enrollment e WHERE e.siswa_id = s.id AND e.status = 'active' AND ${masihGratis('e')} AND ${pertemuanSejakMulai('e')} >= e.pertemuan_gratis ${enrTampil(req, args)})`);
    else if (status === 'privat_habis') w.push(`s.status = 'active' AND EXISTS (SELECT 1 FROM enrollment e WHERE e.siswa_id = s.id AND e.status = 'active' AND ${privatHampirHabis('e')} ${enrTampil(req, args)})`);
    else if (status !== 'all') { args.push(status); w.push(`s.status = $${args.length}`); }
    const lengkap = () => siswaLengkap(actorOf(req), req.scopes!, 's', args);
    // pencarian tidak boleh menebak email atau HP yang tidak ditampilkan
    if (pq.q) { const l = lengkap(), p = `$${args.push(likePattern(pq.q))}`; w.push(`(s.nama ILIKE ${p} OR s.no_induk ILIKE ${p} OR (${l} AND (s.email ILIKE ${p} OR coalesce(s.hp,'') ILIKE ${p})))`); }
    const from = `FROM siswa s ${w.length ? 'WHERE ' + w.join(' AND ') : ''}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args);
    const tampil = enrTampil(req, args);
    const items = await db.query(
      `SELECT ${COLS}, ${lengkap()} AS lengkap, (SELECT string_agg(p.name || ' - ' || l.nama, ', ' ORDER BY p.id) FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
                         WHERE e.siswa_id = s.id AND e.status = 'active' ${tampil}) AS program_aktif
         ${from} ORDER BY s.nama, s.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    const hal = paged(items.map(biodataUntuk), n!, pq);
    res.json({ ...(tahuJumlahSiswa(actorOf(req)) ? hal : tanpaJumlah(hal)), canWrite: mengubah(actorOf(req).roles), canStatus: actorOf(req).roles.some((x) => x === 'SA' || x === 'Admin') });
  }));

  /** Unduhan daftar siswa. Sengaja tanpa HP, alamat, email, dan data wali: berkasnya bisa berpindah tangan di luar portal. Tercatat di Riwayat perubahan. */
  r.get('/unduh', authorize('unduh_siswa', 'read'), h(async (req, res) => {
    const { q } = pageQuery.parse(req.query);
    const status = z.enum(['active', 'inactive', 'all']).default('all').parse(req.query.status);
    const items = await db.query(
      `SELECT s.no_induk, s.nama, s.status, (SELECT string_agg(p.name || ' - ' || l.nama, ', ' ORDER BY p.id) FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
                         WHERE e.siswa_id = s.id AND e.status = 'active') AS program_aktif
         FROM siswa s WHERE ($1 = 'all' OR s.status = $1) AND ($2 = '' OR s.nama ILIKE $3 OR s.no_induk ILIKE $3 OR s.email ILIKE $3 OR coalesce(s.hp, '') ILIKE $3) ORDER BY s.nama, s.id LIMIT ${MAKS_UNDUH}`, [status, q, likePattern(q)]);
    await audit(db, { actorId: actorOf(req).userId, action: 'unduh_siswa', entity: 'siswa', meta: { baris: items.length, status }, ip: req.ip });
    res.json({ items, maks: MAKS_UNDUH });
  }));

  r.get('/:id', authorize('siswa', 'read'), h(async (req, res) => {
    const item = await load(req, idSchema.parse(req.params.id));
    const args: unknown[] = [item.id];
    const enrollments = await db.query(
      `SELECT e.id, e.program_id, p.name AS program, e.level_id, l.nama AS level, e.status, e.gratis, ${masihGratis('e')} AS masa_gratis, e.privat, e.mulai::text AS mulai
         FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id WHERE e.siswa_id = $1 ${enrTampil(req, args)} ORDER BY e.status, p.id`, args);
    res.json({ item: biodataUntuk(item), enrollments });
  }));

  function needWrite(req: Request) {
    if (!mengubah(actorOf(req).roles)) throw forbidden('Perubahan data siswa oleh siswa sendiri perlu diajukan dan disetujui dulu.');
  }

  /** Koordinator Program hanya mengurus program yang dipegangnya. */
  const cekProgram = (req: Request, programId: number) => { if (!bolehProgram(actorOf(req), 'siswa', 'update', programId)) throw forbidden('Program ini di luar yang Anda pegang.'); };
  const isAdmin = (req: Request) => actorOf(req).roles.some((x) => x === 'SA' || x === 'Admin');
  /** Program gratis = diskon penuh, jadi aturannya sama dengan diskon: perlu hak keringanan dan alasan (tercatat di audit log). */
  function cekGratis(req: Request, b: { gratis?: boolean; alasan?: string }) {
    if (b.gratis === undefined) return;
    if (!can(actorOf(req).roles, 'keringanan', 'update')) throw forbidden('Program gratis hanya boleh diatur Koordinator Program, Admin, atau SA.');
    if (b.gratis && !b.alasan) throw invalid('Alasan program digratiskan wajib diisi.', 'alasan');
  }
  const alasan = z.string().trim().max(200).optional();

  r.patch('/:id', authorize('siswa', 'update'), h(async (req, res) => {
    needWrite(req);
    const id = idSchema.parse(req.params.id);
    const cur = await load(req, id);
    const patch = parseSebagian(biodataSchema.strict(), req.body);
    if (patch.sekolah) patch.sekolah = await namaResmi(db, patch.sekolah as string);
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

  /** Izin promosi: siswa bisa memberi atau mencabutnya sendiri kapan saja, tanpa persetujuan. */
  r.put('/:id/promosi', authorize('siswa', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const { setuju } = z.object({ setuju: z.boolean() }).parse(req.body);
    await load(req, id);
    await db.query('UPDATE siswa SET setuju_promosi = $2, setuju_promosi_at = now(), updated_at = now() WHERE id = $1', [id, setuju]);
    await audit(db, { actorId: actorOf(req).userId, action: setuju ? 'promosi_setuju' : 'promosi_cabut', entity: 'siswa', entityId: id, ip: req.ip });
    res.status(204).end();
  }));

  const bolehBatalTagihan = (req: Request) => (programId: number) => bolehProgram(actorOf(req), 'keringanan', 'update', programId);
  /** Tagihan bulan mendatang yang masih terbuka, ditawarkan untuk dibatalkan saat siswa berhenti atau dinonaktifkan. */
  r.get('/:id/tagihan-mendatang', authorize('siswa', 'update'), h(async (req, res) => {
    needWrite(req);
    const id = idSchema.parse(req.params.id);
    const { enrollment_id } = z.object({ enrollment_id: idSchema.optional() }).parse(req.query);
    await load(req, id);
    const boleh = bolehBatalTagihan(req), rows = (await tagihanMendatang(db, id, enrollment_id ?? null)).filter((t) => boleh(t.program_id));
    res.json({ n: rows.length, total: rows.reduce((n, t) => n + t.jumlah, 0) });
  }));

  r.post('/:id/status', authorize('siswa', 'update'), h(async (req, res) => {
    needWrite(req);
    if (!isAdmin(req)) throw forbidden('Hanya Admin atau SA yang boleh mengubah status siswa.');
    const id = idSchema.parse(req.params.id);
    const { status, daftar_ulang, batalkan_tagihan } = z.object({ status: z.enum(['active', 'inactive']), batalkan_tagihan: z.boolean().optional(),
      daftar_ulang: z.object({ metode: metodeBayar.optional(), bebas: z.boolean().optional(), alasan: z.string().trim().max(300).optional() }).optional() }).parse(req.body);
    await load(req, id);
    await db.transaction(async (tx) => {
      await tx.query('UPDATE siswa SET status = $2, updated_at = now() WHERE id = $1', [id, status]);
      if (status === 'active') await daftarUlangBilaPerlu(tx, id, daftar_ulang, actorOf(req).userId, req.ip);
      // akun login ikut dinonaktifkan dan sesi berjalan dicabut
      await tx.query(`UPDATE users SET status = $2, updated_at = now() WHERE id = (SELECT user_id FROM siswa WHERE id = $1) AND status <> 'pending'`, [id, status]);
      if (status === 'inactive')
        await tx.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = (SELECT user_id FROM siswa WHERE id = $1) AND revoked_at IS NULL`, [id]);
      if (status === 'inactive' && batalkan_tagihan) await batalkanMendatang(tx, id, null, 'Siswa nonaktif', actorOf(req).userId, bolehBatalTagihan(req));
      await audit(tx, { actorId: actorOf(req).userId, action: `siswa_${status}`, entity: 'siswa', entityId: id, ip: req.ip });
    });
    res.status(204).end();
  }));

  r.post('/:id/enrollments', authorize('siswa', 'update'), h(async (req, res) => {
    needWrite(req);
    const id = idSchema.parse(req.params.id);
    siswaHarusAktif((await load(req, id)).status);
    const b = z.object({ program_id: z.number().int().positive(), level_id: z.guid(), gratis: z.boolean().optional(), alasan }).parse(req.body);
    cekProgram(req, b.program_id);
    cekGratis(req, b);
    await assertLevelsValid(db, [b]);
    if (await levelPrivat(db, b.level_id)) await cekTarifPrivat(db, b.program_id, b.level_id);
    const [dup] = await db.query(`SELECT 1 FROM enrollment WHERE siswa_id = $1 AND program_id = $2 AND status = 'active'`, [id, b.program_id]);
    if (dup) throw conflict('Siswa sudah aktif di program ini. Ubah levelnya saja.');
    const lain = await db.query<{ level_id: string }>(`SELECT level_id FROM enrollment WHERE siswa_id = $1 AND status = 'active'`, [id]);
    const jatah = b.gratis ? null : await jatahGratis(db, b.level_id, lain.map((x) => x.level_id), id);
    const [e] = await db.query<{ id: string }>('INSERT INTO enrollment (siswa_id, program_id, level_id, gratis, pertemuan_gratis) VALUES ($1,$2,$3,$4,$5) RETURNING id', [id, b.program_id, b.level_id, b.gratis ?? false, jatah]);
    await audit(db, { actorId: actorOf(req).userId, action: 'enrollment_create', entity: 'enrollment', entityId: e!.id, meta: b.gratis ? { gratis: true, alasan: b.alasan } : {}, ip: req.ip });
    res.status(201).json({ id: e!.id, pertemuan_gratis: jatah });
  }));

  /** Jadwal yang diikuti siswa untuk satu program aktif, beserta pilihan jadwal di levelnya. */
  async function enrollmentAktif(req: Request, eid: string) {
    const [e] = await db.query<{ program_id: number; level_id: string; privat: boolean; siswa_status: string }>(`SELECT e.program_id, e.level_id, e.privat, s.status AS siswa_status FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE e.id = $1 AND e.status = 'active'`, [eid]);
    if (!e || !bolehProgram(actorOf(req), 'siswa', 'update', e.program_id)) throw new AppError(404, 'NOT_FOUND', 'Program aktif siswa tidak ditemukan.');
    siswaHarusAktif(e.siswa_status);
    return e;
  }
  r.get('/enrollments/:eid/jadwal', authorize('siswa', 'update'), h(async (req, res) => {
    needWrite(req);
    const eid = idSchema.parse(req.params.eid);
    const e = await enrollmentAktif(req, eid);
    const opsi = await jadwalUntuk(db, e.program_id, e.level_id, e.privat);
    const dipilih = (await db.query<{ jadwal_id: string }>('SELECT jadwal_id FROM enrollment_jadwal WHERE enrollment_id = $1', [eid])).map((x) => x.jadwal_id);
    res.json({ opsi, dipilih: dipilih.filter((id) => opsi.some((o) => o.id === id)) });
  }));
  r.put('/enrollments/:eid/jadwal', authorize('siswa', 'update'), h(async (req, res) => {
    needWrite(req);
    const eid = idSchema.parse(req.params.eid);
    const b = z.object({ jadwal_ids: z.array(z.guid()).max(10) }).parse(req.body);
    await enrollmentAktif(req, eid);
    await db.transaction(async (tx) => {
      await setJadwal(tx, eid, b.jadwal_ids);
      await audit(tx, { actorId: actorOf(req).userId, action: 'enrollment_jadwal', entity: 'enrollment', entityId: eid, meta: b, ip: req.ip });
    });
    res.status(204).end();
  }));

  r.patch('/enrollments/:eid', authorize('siswa', 'update'), h(async (req, res) => {
    needWrite(req);
    const eid = idSchema.parse(req.params.eid);
    const b = z.object({ level_id: z.guid().optional(), status: z.enum(['active', 'selesai', 'berhenti']).optional(), gratis: z.boolean().optional(), alasan, batalkan_tagihan: z.boolean().optional() }).strict().parse(req.body);
    cekGratis(req, b);
    const [cur] = await db.query<{ program_id: number; status: string; siswa_id: string; siswa_status: string }>('SELECT e.program_id, e.status, e.siswa_id, s.status AS siswa_status FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE e.id = $1', [eid]);
    if (!cur || !bolehProgram(actorOf(req), 'siswa', 'update', cur.program_id)) throw new AppError(404, 'NOT_FOUND', 'Enrollment tidak ditemukan.');
    // menghentikan program tetap boleh; perubahan lain hanya untuk siswa dan program yang aktif
    if (b.status === 'active' || b.level_id || b.gratis !== undefined) {
      siswaHarusAktif(cur.siswa_status);
      if (cur.status !== 'active' && b.status !== 'active') throw conflict('Program ini sudah tidak aktif, jadi datanya tidak bisa diubah. Tambahkan programnya lagi bila siswa ikut kembali.');
    }
    if (b.level_id) await assertLevelsValid(db, [{ program_id: cur.program_id, level_id: b.level_id }]);
    if (b.status === 'active' && cur.status !== 'active') {
      const [dup] = await db.query(`SELECT 1 FROM enrollment WHERE siswa_id = $1 AND program_id = $2 AND status = 'active'`, [cur.siswa_id, cur.program_id]);
      if (dup) throw conflict('Siswa sudah punya enrollment aktif di program ini.');
    }
    const { level_id: levelId, alasan: _alasan, batalkan_tagihan, ...rest } = b;
    const cols = Object.keys(rest);
    const [before] = await db.query<{ level_id: string }>('SELECT level_id FROM enrollment WHERE id = $1', [eid]);
    const gantiLv = !!levelId && levelId !== before!.level_id;
    if (!cols.length && !gantiLv) throw new AppError(400, 'VALIDATION', 'Tidak ada perubahan.');
    const out = await db.transaction(async (tx) => {
      if (cols.length) await tx.query(`UPDATE enrollment SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [eid, ...cols.map((c) => (rest as any)[c])]);
      const r = gantiLv ? await gantiLevel(tx, eid, levelId!, { actor: actorOf(req).userId }) : null;
      if (b.status && b.status !== 'active' && batalkan_tagihan) await batalkanMendatang(tx, cur.siswa_id, eid, 'Siswa berhenti dari program', actorOf(req).userId, bolehBatalTagihan(req));
      await audit(tx, { actorId: actorOf(req).userId, action: 'enrollment_update', entity: 'enrollment', entityId: eid, meta: b, ip: req.ip });
      return r;
    });
    if (out) res.json(out); else res.status(204).end();
  }));
  return r;
}
