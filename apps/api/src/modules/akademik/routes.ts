import { can, JENIS_UJIAN_PROGRAM, scopesOf, type Scope } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { likePattern, offsetOf, paged, pageQuery, pageQueryPanjang } from '../../core/paging';
import { authorize, type AuthContext } from '../../core/rbac';
import { batas, batasEnrollment, batasJadwal, batasSiswa, bolehProgram } from '../../core/scope';
import { tanggalId } from '../../core/validators';
import { catatHonorBerubah, insentifTerkunci } from '../payroll/berubah';
import { aturDiskon, cancelUjianTagihan, createUjianTagihan, createUjianTagihanMassal, privatSisa, sesuaikanTagihanUjian } from '../keuangan/service';
import { angkaDashboard } from '../alert/angka';
import { cekGuruPertemuan, hariIniWib, pertemuanAntara, kunciPertemuan, pertemuanDi, pertemuanTerakhir, siswaTidakMasuk } from '../pertemuan/service';
import { belajarRoutes } from './belajar';
import { cekPetugas, pengujiUjian, petugasRoutes, tetapkanPenguji } from './petugas';
import { pesertaJadwal, terdaftarDiJadwal, termasukUjian } from '../siswa/jadwal';

const idSchema = z.guid();
const dateStr = tanggalId;
const jam = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format jam HH:MM');
const actorOf = (req: Request) => req.auth!;
const TODAY = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;

/** Batas ujian `u`. Ujian untuk semua level terlihat oleh koordinator dan guru dari salah satu level program itu. Siswa hanya melihat yang diikutinya dan yang terbuka untuk kelasnya. */
export function batasUjian(auth: AuthContext, scopes: readonly Scope[], args: unknown[]) {
  if (auth.roles.every((r) => r === 'Siswa')) {
    args.push(auth.userId);
    const p = `$${args.length}`;
    return `(EXISTS (SELECT 1 FROM ujian_peserta xx JOIN siswa sx ON sx.id = xx.siswa_id WHERE xx.ujian_id = u.id AND sx.user_id = ${p})
      OR EXISTS (SELECT 1 FROM enrollment e JOIN siswa sx ON sx.id = e.siswa_id WHERE sx.user_id = ${p} AND e.status = 'active' AND ${termasukUjian()}))`;
  }
  const b = batas(auth, scopes, args, {
    program: 'u.program_id',
    level: (p) => `(u.level_id = ANY(${p}) OR (u.level_id IS NULL AND EXISTS (SELECT 1 FROM levels lx WHERE lx.program_id = u.program_id AND lx.id = ANY(${p}))))`,
    kelas: (p) => `EXISTS (SELECT 1 FROM jadwal jx JOIN guru gx ON gx.id = jx.guru_id WHERE gx.user_id = ${p} AND jx.status = 'approved' AND jx.program_id = u.program_id AND (u.level_id IS NULL OR jx.level_id = u.level_id)
      AND (NOT EXISTS (SELECT 1 FROM ujian_jadwal uk WHERE uk.ujian_id = u.id) OR EXISTS (SELECT 1 FROM ujian_jadwal uk WHERE uk.ujian_id = u.id AND uk.jadwal_id = jx.id)))`,
  });
  // petugas selalu melihat ujian yang ditugaskan kepadanya
  return b && `(${b} OR EXISTS (SELECT 1 FROM ujian_petugas upx WHERE upx.ujian_id = u.id AND upx.user_id = $${args.push(auth.userId)}))`;
}

/** Jadwal approved untuk absensi satu tanggal, sesuai cakupan `req.scopes`. Guru: hanya pertemuan yang ia ajar, termasuk sebagai guru pengganti. */
async function loadJadwal(db: Db, req: Request, id: string, tanggal: string) {
  const a = actorOf(req), scopes = req.scopes!;
  const [j] = await db.query<{ id: string; program_id: number; level_id: string; hari: number; mulai: string; selesai: string; privat: boolean; program: string; level: string; ruang: string; jam_mulai: string; jam_selesai: string }>(
    `SELECT j.id, j.program_id, j.level_id, j.hari, j.tanggal_mulai::text AS mulai, j.tanggal_selesai::text AS selesai,
            j.privat, p.name AS program, l.nama || CASE WHEN j.privat AND NOT l.privat THEN ' privat' ELSE '' END AS level, r.kode AS ruang, left(j.jam_mulai::text, 5) AS jam_mulai, left(j.jam_selesai::text, 5) AS jam_selesai
       FROM jadwal j JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id JOIN ruang r ON r.id = j.ruang_id WHERE j.id = $1 AND j.status = 'approved'`, [id]);
  if (!j) throw new AppError(404, 'NOT_FOUND', 'Jadwal tidak ditemukan.');
  if (scopes.includes('all') || (scopes.includes('program') && a.program_ids.includes(j.program_id)) || (scopes.includes('level') && a.level_ids.includes(j.level_id))) return j;
  if (!scopes.includes('kelas')) throw new AppError(404, 'NOT_FOUND', 'Jadwal tidak ditemukan.');
  await cekGuruPertemuan(db, a.userId, id, tanggal);
  return j;
}

/** Level yang boleh diurus menurut `req.scopes`: program atau level yang dipegang, atau yang diajar. `kelasSaja` = hanya siswa kelasnya sendiri. */
async function assertLevelAccess(db: Db, req: Request, levelId: string) {
  const a = actorOf(req), scopes = req.scopes!;
  const [lv] = await db.query<{ program_id: number }>('SELECT program_id FROM levels WHERE id = $1', [levelId]);
  if (!lv) throw new AppError(404, 'NOT_FOUND', 'Level tidak ditemukan.');
  const programId = lv.program_id;
  if (scopes.includes('all') || (scopes.includes('program') && a.program_ids.includes(programId)) || (scopes.includes('level') && a.level_ids.includes(levelId))) return { programId, kelasSaja: false };
  if (scopes.includes('own')) return { programId, kelasSaja: false }; // siswa: hanya nama komponen
  if (!scopes.includes('kelas')) throw new AppError(404, 'NOT_FOUND', 'Level tidak ditemukan.');
  const [ok] = await db.query(
    `SELECT 1 FROM jadwal j JOIN guru g ON g.id = j.guru_id WHERE g.user_id = $1 AND j.level_id = $2 AND j.status = 'approved' LIMIT 1`, [a.userId, levelId]);
  if (!ok) throw forbidden('Anda tidak mengajar level ini.');
  return { programId, kelasSaja: true };
}

/**
 * Jam kelas lain di level yang sama tempat siswa `s` (enrollment `e`) sudah diabsen pada tanggal itu, atau NULL.
 * Hanya untuk siswa yang tidak memilih jadwal ini: tanpa pilihan jadwal ia muncul di semua kelas levelnya dan bisa tercatat dua kali.
 */
const kelasLain = (pJadwal: string, pTanggal: string) => `(SELECT left(jl.jam_mulai::text, 5) FROM absensi ax JOIN jadwal jl ON jl.id = ax.jadwal_id
  WHERE ax.siswa_id = s.id AND ax.tanggal = ${pTanggal}::date AND ax.jadwal_id <> ${pJadwal} AND jl.level_id = e.level_id
    AND NOT EXISTS (SELECT 1 FROM enrollment_jadwal ek WHERE ek.enrollment_id = e.id AND ek.jadwal_id = ${pJadwal}) LIMIT 1)`;

/** Menyimpan nilai terakhir bulan ini, untuk perbandingan antarwaktu di Beranda koordinator. */
export const catatNilaiBulanan = (tx: Db, siswa: string[], komponen: string[]) => tx.query(
  `INSERT INTO nilai_bulanan (siswa_id, komponen_id, bulan, nilai)
   SELECT n.siswa_id, n.komponen_id, date_trunc('month', ${TODAY})::date, n.nilai FROM nilai n JOIN unnest($1::uuid[], $2::uuid[]) AS x(s, k) ON x.s = n.siswa_id AND x.k = n.komponen_id
   ON CONFLICT (siswa_id, komponen_id, bulan) DO UPDATE SET nilai = excluded.nilai`, [siswa, komponen]);

export function akademikRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  /* ===================== ABSENSI ===================== */
  const namaLibur = async (tanggal: string) =>
    (await db.query<{ judul: string }>(`SELECT judul FROM kegiatan WHERE jenis = 'libur' AND aktif AND $1::date BETWEEN tanggal_mulai AND tanggal_selesai ORDER BY tanggal_mulai LIMIT 1`, [tanggal]))[0]?.judul ?? null;

  /** Daftar kerja halaman Absensi: kelas pada tanggal yang dipilih (bawaan hari ini) dan pertemuan yang belum diisi. */
  r.get('/absensi/pertemuan', authorize('absensi', 'read'), h(async (req, res) => {
    if (req.scope === 'own') throw forbidden();
    const { tanggal } = z.object({ tanggal: dateStr.default(hariIniWib()) }).parse(req.query);
    const b = batasJadwal(actorOf(req), req.scopes!);
    const [kelas, rows, libur] = await Promise.all([pertemuanAntara(db, b, tanggal, tanggal), pertemuanTerakhir(db, b), namaLibur(tanggal)]);
    // `hari_ini` = nama lama, masih dibaca tab portal yang belum dimuat ulang
    res.json({ tanggal, kelas, hari_ini: kelas, libur, belum: rows.filter((x) => !x.hari_ini && !x.terisi && x.siswa > 0) });
  }));

  /** Laporan harian: rekap per kelas dan siswa yang tidak masuk pada satu tanggal. */
  r.get('/absensi/laporan', authorize('absensi', 'read'), h(async (req, res) => {
    if (req.scope === 'own') throw forbidden();
    const { tanggal } = z.object({ tanggal: dateStr.default(hariIniWib()) }).parse(req.query);
    const b = batasJadwal(actorOf(req), req.scopes!);
    const [kelas, tidak_masuk, libur, angka] = await Promise.all([pertemuanAntara(db, b, tanggal, tanggal), siswaTidakMasuk(db, b, tanggal), namaLibur(tanggal), angkaDashboard(db)]);
    res.json({ tanggal, libur, kelas, tidak_masuk, batas: { beruntun: angka.harian_beruntun, sebulan: angka.harian_sebulan } });
  }));

  r.get('/absensi/roster', authorize('absensi', 'read'), h(async (req, res) => {
    if (req.scope === 'own') throw forbidden();
    const pq = pageQuery.parse(req.query);
    const q = z.object({ jadwal_id: idSchema, tanggal: dateStr }).parse(req.query);
    const j = await loadJadwal(db, req, q.jadwal_id, q.tanggal);
    const args: unknown[] = [j.program_id, j.level_id, q.jadwal_id, q.tanggal];
    let w = '';
    if (pq.q) { args.push(likePattern(pq.q)); w = `AND (s.nama ILIKE $5 OR s.no_induk ILIKE $5)`; }
    const from = `FROM enrollment e JOIN siswa s ON s.id = e.siswa_id LEFT JOIN absensi a ON a.siswa_id = s.id AND a.jadwal_id = $3 AND a.tanggal = $4::date
      WHERE e.program_id = $1 AND e.level_id = $2 AND e.status = 'active' AND s.status = 'active' AND ${pesertaJadwal('$3', '$4')} ${w}`;
    // `baru` = terdaftar setelah tanggal ini, jadi tidak otomatis dianggap hadir
    const [m, [{ n }], items, [diisi]] = await Promise.all([
      pertemuanDi(db, q.jadwal_id, q.tanggal),
      db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args) as Promise<[{ n: number }]>,
      db.query(
        `SELECT s.id AS siswa_id, s.nama, s.no_induk, a.status, a.catatan, e.mulai > $4::date AS baru, CASE WHEN a.id IS NULL THEN ${kelasLain('$3', '$4')} END AS kelas_lain, CASE WHEN e.privat THEN ${privatSisa('e')} END AS sisa_privat ${from}
          ORDER BY s.nama, s.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args),
      db.query<{ oleh: string; pada: string }>(`SELECT u.name AS oleh, a.updated_at AS pada FROM absensi a JOIN users u ON u.id = a.input_by WHERE a.jadwal_id = $1 AND a.tanggal = $2 ORDER BY a.updated_at DESC LIMIT 1`, [q.jadwal_id, q.tanggal]),
    ]);
    res.json({
      ...paged(items, n, pq),
      diisi: diisi ?? null,
      kelas: { program: j.program, level: j.level, ruang: j.ruang, jam_mulai: j.jam_mulai, jam_selesai: j.jam_selesai },
      pertemuan: m ? { status: m.status, pengganti: m.pengganti, guru: m.guru, libur: m.libur } : null,
    });
  }));

  r.put('/absensi', h(async (req, res) => {
    const a = actorOf(req);
    const cs = can(a.roles, 'absensi', 'create'), us = can(a.roles, 'absensi', 'update');
    if (!cs && !us) throw forbidden();
    req.scopes = scopesOf(a.roles, 'absensi', cs ? 'create' : 'update');
    const b = z.object({
      jadwal_id: idSchema, tanggal: dateStr,
      rows: z.array(z.object({ siswa_id: idSchema, status: z.enum(['hadir', 'izin', 'sakit', 'alpa']), catatan: z.string().trim().max(200).nullable().optional(), bawaan: z.boolean().optional() })).min(1).max(500),
    }).parse(req.body);
    const j = await loadJadwal(db, req, b.jadwal_id, b.tanggal);
    const [chk] = await db.query<{ ok: boolean; isodow: number; future: boolean }>(
      `SELECT ($1::date BETWEEN $2::date AND $3::date) AS ok, extract(isodow FROM $1::date)::int AS isodow, ($1::date > ${TODAY}) AS future`, [b.tanggal, j.mulai, j.selesai]);
    if (!chk!.ok) throw new AppError(400, 'VALIDATION', 'Tanggal di luar periode jadwal.');
    if (chk!.isodow !== j.hari) throw new AppError(400, 'VALIDATION', 'Tanggal tidak jatuh pada hari jadwal ini.');
    if (chk!.future) throw new AppError(400, 'VALIDATION', 'Absensi tidak bisa diisi untuk tanggal yang belum terjadi.');
    const ids = [...new Set(b.rows.map((x) => x.siswa_id))];
    const ok = await db.query<{ id: string }>(
      `SELECT s.id FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE e.program_id = $1 AND e.level_id = $2 AND e.status = 'active' AND s.id = ANY($3::uuid[]) AND ${pesertaJadwal('$4', '$5')}`, [j.program_id, j.level_id, ids, b.jadwal_id, b.tanggal]);
    if (ok.length !== ids.length) throw new AppError(400, 'VALIDATION', 'Ada siswa yang bukan peserta jadwal ini.');
    await db.transaction(async (tx) => {
      // satu level per tanggal diproses bergantian, supaya dua orang yang menyimpan bersamaan tidak saling menimpa atau mencatat siswa dua kali
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`absensi:${j.level_id}:${b.tanggal}`]);
      await kunciPertemuan(tx, b.jadwal_id, b.tanggal);
      // dibaca lagi setelah dikunci: jadwal, guru pengganti, dan statusnya bisa berubah sesudah pemeriksaan pertama
      await loadJadwal(tx, req, b.jadwal_id, b.tanggal);
      if ((await pertemuanDi(tx, b.jadwal_id, b.tanggal))?.status === 'ditiadakan') throw conflict('Pertemuan ini ditiadakan, jadi absensinya tidak bisa diisi.');
      const ganda = await tx.query<{ nama: string; jam: string }>(
        `SELECT * FROM (SELECT s.nama, ${kelasLain('$3', '$4')} AS jam FROM enrollment e JOIN siswa s ON s.id = e.siswa_id
           WHERE e.level_id = $1 AND e.status = 'active' AND s.id = ANY($2::uuid[]) AND NOT EXISTS (SELECT 1 FROM absensi x WHERE x.siswa_id = s.id AND x.jadwal_id = $3 AND x.tanggal = $4::date)) y WHERE jam IS NOT NULL`,
        [j.level_id, ids, b.jadwal_id, b.tanggal]);
      if (ganda.length) throw conflict(`${ganda.map((x) => x.nama).join(', ')} sudah diabsen di kelas jam ${ganda[0]!.jam} pada tanggal ini. Muat ulang daftarnya.`);
      const existing = new Set((await tx.query<{ siswa_id: string }>('SELECT siswa_id FROM absensi WHERE jadwal_id = $1 AND tanggal = $2', [b.jadwal_id, b.tanggal])).map((x) => x.siswa_id));
      // `bawaan` = "hadir" yang terisi otomatis dan tidak disentuh pengisi: tidak menimpa isian orang lain yang lebih dulu tersimpan
      const rows = [...new Map(b.rows.map((x) => [x.siswa_id, x])).values()].filter((x) => !x.bawaan || !existing.has(x.siswa_id));
      if (!cs && rows.some((x) => !existing.has(x.siswa_id))) throw forbidden('Peran Anda hanya boleh mengubah absensi yang sudah ada.');
      if (rows.length) await tx.query(
        `INSERT INTO absensi (jadwal_id, siswa_id, tanggal, status, catatan, input_by)
         SELECT $1, x.siswa_id, $2, x.status, x.catatan, $3 FROM unnest($4::uuid[], $5::text[], $6::text[]) AS x(siswa_id, status, catatan)
         ON CONFLICT (jadwal_id, siswa_id, tanggal) DO UPDATE SET status = excluded.status, catatan = excluded.catatan, input_by = excluded.input_by, updated_at = now()`,
        [b.jadwal_id, b.tanggal, a.userId, rows.map((x) => x.siswa_id), rows.map((x) => x.status), rows.map((x) => x.catatan ?? null)]);
      await audit(tx, { actorId: a.userId, action: 'absensi_save', entity: 'jadwal', entityId: b.jadwal_id, meta: { tanggal: b.tanggal, n: rows.length }, ip: req.ip });
    });
    res.status(204).end();
  }));

  r.get('/absensi', authorize('absensi', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const f = z.object({ jadwal_id: idSchema.optional(), tanggal: dateStr.optional() }).parse(req.query);
    const args: unknown[] = [];
    const w: string[] = [];
    const bt = batas(actorOf(req), req.scopes!, args, { program: 'j.program_id', level: 'j.level_id', kelas: (p) => `(g.user_id = ${p} OR gp.user_id = ${p})`, own: (p) => `s.user_id = ${p}` });
    if (bt) w.push(bt);
    if (f.jadwal_id) { args.push(f.jadwal_id); w.push(`a.jadwal_id = $${args.length}`); }
    if (f.tanggal) { args.push(f.tanggal); w.push(`a.tanggal = $${args.length}`); }
    if (pq.q) { args.push(likePattern(pq.q)); w.push(`(s.nama ILIKE $${args.length} OR s.no_induk ILIKE $${args.length} OR g.nama ILIKE $${args.length} OR gp.nama ILIKE $${args.length})`); }
    const from = `FROM absensi a JOIN siswa s ON s.id = a.siswa_id JOIN jadwal j ON j.id = a.jadwal_id JOIN guru g ON g.id = j.guru_id
                  JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id
                  LEFT JOIN pertemuan pt ON pt.jadwal_id = a.jadwal_id AND pt.tanggal = a.tanggal LEFT JOIN guru gp ON gp.id = pt.guru_pengganti_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args);
    const items = await db.query(
      `SELECT a.id, a.tanggal::text AS tanggal, a.status, a.catatan, s.nama AS siswa, s.no_induk, coalesce(gp.nama, g.nama) AS guru, CASE WHEN gp.id IS NOT NULL THEN g.nama END AS menggantikan, p.name AS program, l.nama AS level
         ${from} ORDER BY a.tanggal DESC, s.nama, a.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json(paged(items, n!, pq));
  }));

  /* ===================== NILAI ===================== */
  const komponenOf = (levelId: string) =>
    db.query<{ id: string; nama: string; bobot: number; urutan: number }>('SELECT id, nama, bobot::float8 AS bobot, urutan FROM komponen_nilai WHERE level_id = $1 ORDER BY urutan, nama', [levelId]);

  r.get('/komponen/:levelId', authorize('nilai', 'read'), h(async (req, res) => {
    const levelId = idSchema.parse(req.params.levelId);
    await assertLevelAccess(db, req, levelId);
    res.json({ items: await komponenOf(levelId) });
  }));

  r.put('/komponen/:levelId', authorize('komponen_nilai', 'update'), h(async (req, res) => {
    const a = actorOf(req);
    const levelId = idSchema.parse(req.params.levelId);
    await assertLevelAccess(db, req, levelId);
    const b = z.object({ items: z.array(z.object({ id: idSchema.optional(), nama: z.string().trim().min(1).max(60), bobot: z.number().gt(0).lte(100) })).min(1).max(12) }).parse(req.body);
    const total = b.items.reduce((s, x) => s + x.bobot, 0);
    if (Math.abs(total - 100) > 0.001) throw new AppError(400, 'VALIDATION', `Total bobot harus 100 (sekarang ${total}).`);
    if (new Set(b.items.map((x) => x.nama.toLowerCase())).size !== b.items.length) throw new AppError(400, 'VALIDATION', 'Nama komponen tidak boleh kembar.');
    const [lv] = await db.query<{ status: string }>('SELECT status FROM levels WHERE id = $1', [levelId]);
    if (!lv) throw new AppError(404, 'NOT_FOUND', 'Level tidak ditemukan.');
    await db.transaction(async (tx) => {
      const keep = b.items.filter((x) => x.id).map((x) => x.id!);
      const drop = await tx.query<{ id: string; nama: string }>('SELECT id, nama FROM komponen_nilai WHERE level_id = $1 AND NOT (id = ANY($2::uuid[]))', [levelId, keep]);
      for (const d of drop) {
        const [used] = await tx.query('SELECT 1 FROM nilai WHERE komponen_id = $1 LIMIT 1', [d.id]);
        if (used) throw conflict(`Komponen "${d.nama}" sudah punya nilai siswa, tidak bisa dihapus.`);
        await tx.query('DELETE FROM komponen_nilai WHERE id = $1', [d.id]);
      }
      // nama sementara agar pertukaran nama antar komponen tidak menabrak unique index
      await tx.query(`UPDATE komponen_nilai SET nama = nama || '~' || id::text WHERE level_id = $1`, [levelId]);
      let urutan = 0;
      for (const it of b.items) {
        urutan++;
        if (it.id) {
          const rows = await tx.query('UPDATE komponen_nilai SET nama = $3, bobot = $4, urutan = $5 WHERE id = $1 AND level_id = $2 RETURNING id', [it.id, levelId, it.nama, it.bobot, urutan]);
          if (!rows.length) throw new AppError(400, 'VALIDATION', 'Komponen tidak ditemukan di level ini.');
        } else await tx.query('INSERT INTO komponen_nilai (level_id, nama, bobot, urutan) VALUES ($1,$2,$3,$4)', [levelId, it.nama, it.bobot, urutan]);
      }
      await audit(tx, { actorId: a.userId, action: 'komponen_nilai_save', entity: 'levels', entityId: levelId, ip: req.ip });
    });
    res.json({ items: await komponenOf(levelId) });
  }));

  r.get('/nilai/roster', authorize('nilai', 'read'), h(async (req, res) => {
    if (req.scope === 'own') throw forbidden();
    const pq = pageQuery.parse(req.query);
    const { level_id } = z.object({ level_id: idSchema }).parse(req.query);
    const { programId, kelasSaja } = await assertLevelAccess(db, req, level_id);
    const komponen = await komponenOf(level_id);
    const args: unknown[] = [programId, level_id];
    let w = '';
    if (pq.q) { args.push(likePattern(pq.q)); w = `AND (s.nama ILIKE $3 OR s.no_induk ILIKE $3)`; }
    if (kelasSaja) w += ` AND ${batasEnrollment(actorOf(req), ['kelas'], args)}`;
    const from = `FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE e.program_id = $1 AND e.level_id = $2 AND e.status = 'active' AND s.status = 'active' ${w}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args);
    const rows = await db.query<{ siswa_id: string; nama: string; no_induk: string }>(
      `SELECT s.id AS siswa_id, s.nama, s.no_induk ${from} ORDER BY s.nama, s.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    const vals = rows.length
      ? await db.query<{ siswa_id: string; komponen_id: string; nilai: number }>('SELECT siswa_id, komponen_id, nilai::float8 AS nilai FROM nilai WHERE siswa_id = ANY($1::uuid[]) AND komponen_id = ANY($2::uuid[])', [rows.map((x) => x.siswa_id), komponen.map((k) => k.id)])
      : [];
    const items = rows.map((s) => {
      const nilai: Record<string, number> = {};
      for (const v of vals) if (v.siswa_id === s.siswa_id) nilai[v.komponen_id] = v.nilai;
      const complete = komponen.length > 0 && komponen.every((k) => k.id in nilai);
      const rata = complete ? Math.round(komponen.reduce((sum, k) => sum + nilai[k.id]! * k.bobot, 0)) / 100 : null;
      return { ...s, nilai, rata };
    });
    const isi = scopesOf(actorOf(req).roles, 'nilai', 'create');
    // yang boleh mengisi level ini: SA dan Admin, atau guru untuk kelasnya. Koordinator dan Staff hanya melihat.
    res.json({ ...paged(items, n!, pq), komponen, canWrite: isi.includes('all') || (isi.includes('kelas') && kelasSaja), canKomponen: bolehProgram(actorOf(req), 'komponen_nilai', 'update', programId) });
  }));

  r.put('/nilai', h(async (req, res) => {
    const a = actorOf(req);
    const cs = can(a.roles, 'nilai', 'create'), us = can(a.roles, 'nilai', 'update');
    if (!cs && !us) throw forbidden();
    req.scopes = scopesOf(a.roles, 'nilai', cs ? 'create' : 'update');
    const b = z.object({
      level_id: idSchema,
      rows: z.array(z.object({ siswa_id: idSchema, komponen_id: idSchema, nilai: z.number().min(0).max(100) })).min(1).max(1000),
    }).parse(req.body);
    const { programId, kelasSaja: kelas } = await assertLevelAccess(db, req, b.level_id);
    const komponen = new Set((await komponenOf(b.level_id)).map((k) => k.id));
    if (b.rows.some((x) => !komponen.has(x.komponen_id))) throw new AppError(400, 'VALIDATION', 'Komponen tidak termasuk level ini.');
    const ids = [...new Set(b.rows.map((x) => x.siswa_id))];
    const args: unknown[] = [programId, b.level_id, ids];
    const ok = await db.query(`SELECT 1 FROM enrollment e WHERE e.program_id = $1 AND e.level_id = $2 AND e.status = 'active' AND e.siswa_id = ANY($3::uuid[]) ${kelas ? `AND ${batasEnrollment(a, ['kelas'], args)}` : ''}`, args);
    if (ok.length !== ids.length) throw new AppError(400, 'VALIDATION', kelas ? 'Ada siswa yang bukan peserta kelas Anda.' : 'Ada siswa yang bukan peserta level ini.');
    await db.transaction(async (tx) => {
      const rows = [...new Map(b.rows.map((x) => [`${x.siswa_id}:${x.komponen_id}`, x])).values()];
      if (!cs) {
        const ada = await tx.query<{ siswa_id: string; komponen_id: string }>('SELECT siswa_id, komponen_id FROM nilai WHERE siswa_id = ANY($1::uuid[]) AND komponen_id = ANY($2::uuid[])', [ids, [...komponen]]);
        const kunci = new Set(ada.map((x) => `${x.siswa_id}:${x.komponen_id}`));
        if (rows.some((x) => !kunci.has(`${x.siswa_id}:${x.komponen_id}`))) throw forbidden('Peran Anda hanya boleh mengubah nilai yang sudah ada.');
      }
      await tx.query(
        `INSERT INTO nilai (siswa_id, komponen_id, nilai, input_by)
         SELECT x.siswa_id, x.komponen_id, x.nilai, $1 FROM unnest($2::uuid[], $3::uuid[], $4::numeric[]) AS x(siswa_id, komponen_id, nilai)
         ON CONFLICT (siswa_id, komponen_id) DO UPDATE SET nilai = excluded.nilai, input_by = excluded.input_by, updated_at = now()`,
        [a.userId, rows.map((x) => x.siswa_id), rows.map((x) => x.komponen_id), rows.map((x) => x.nilai)]);
      await catatNilaiBulanan(tx, rows.map((x) => x.siswa_id), rows.map((x) => x.komponen_id));
      await audit(tx, { actorId: a.userId, action: 'nilai_save', entity: 'levels', entityId: b.level_id, meta: { n: rows.length }, ip: req.ip });
    });
    res.status(204).end();
  }));

  /* ===================== UJIAN / TRY OUT ===================== */
  const ujianSchema = z.object({
    nama: z.string().trim().min(3, 'Minimal 3 karakter').max(150), jenis: z.enum(['ujian', 'tryout']), program_id: z.number().int().positive(),
    level_id: z.guid().nullable().default(null), tanggal: dateStr, jam_mulai: jam.nullable().default(null), jam_selesai: jam.nullable().default(null), ruang_id: idSchema.nullable().default(null), biaya: z.number().int().min(0).max(100_000_000).default(0), aktif: z.boolean().default(true),
  });
  /** Kosong = semua kelas di level itu. Kelas yang bertemu 2x seminggu terdiri dari dua baris jadwal. */
  const kelasSchema = z.array(idSchema).max(60);
  const UJIAN_COLS = `u.id, u.nama, u.jenis, u.program_id, p.name AS program, u.level_id, l.nama AS level, u.tanggal::text AS tanggal, left(u.jam_mulai::text, 5) AS jam_mulai, left(u.jam_selesai::text, 5) AS jam_selesai, u.ruang_id,
    (SELECT ru.kode FROM ruang ru WHERE ru.id = u.ruang_id) AS ruang, u.biaya::float8 AS biaya, u.aktif,
    coalesce((SELECT json_agg(uk.jadwal_id) FROM ujian_jadwal uk WHERE uk.ujian_id = u.id), '[]') AS jadwal_ids,
    (SELECT string_agg(DISTINCT g.nama || ' ' || left(jk.jam_mulai::text, 5), ', ') FROM ujian_jadwal uk JOIN jadwal jk ON jk.id = uk.jadwal_id JOIN guru g ON g.id = jk.guru_id WHERE uk.ujian_id = u.id) AS kelas,
    (SELECT count(*)::int FROM ujian_peserta x WHERE x.ujian_id = u.id) AS peserta`;
  async function assertUjianLevel(d: z.infer<typeof ujianSchema>) {
    const [p] = await db.query('SELECT 1 FROM programs WHERE id = $1', [d.program_id]);
    if (!p) throw new AppError(400, 'VALIDATION', 'Program tidak valid.');
    if (d.level_id) {
      const [l] = await db.query<{ program_id: number }>('SELECT program_id FROM levels WHERE id = $1', [d.level_id]);
      if (!l || l.program_id !== d.program_id) throw new AppError(400, 'VALIDATION', 'Level tidak termasuk program yang dipilih.');
    }
  }

  /** Kelas yang diujikan harus dari level ujiannya. `lama` = kelas yang sudah terpilih, tetap sah walau jadwalnya sudah tidak aktif. */
  async function assertKelas(d: { program_id: number; level_id: string | null }, ids: string[], lama: string[] = []) {
    if (!ids.length) return;
    if (!d.level_id) throw invalid('Pilih levelnya dulu sebelum memilih kelas.', 'jadwal_ids');
    const [x] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM jadwal WHERE id = ANY($1::uuid[]) AND program_id = $2 AND level_id = $3 AND (status = 'approved' OR id = ANY($4::uuid[]))`, [ids, d.program_id, d.level_id, lama]);
    if (x!.n !== ids.length) throw invalid('Ada kelas yang bukan dari level ini atau sudah tidak aktif.', 'jadwal_ids');
  }
  async function simpanKelas(tx: Db, id: string, ids: string[]) {
    await tx.query('DELETE FROM ujian_jadwal WHERE ujian_id = $1', [id]);
    if (ids.length) await tx.query('INSERT INTO ujian_jadwal (ujian_id, jadwal_id) SELECT $1, unnest($2::uuid[])', [id, ids]);
  }

  /** Jenisnya mengikuti program: ujian untuk Bahasa Inggris, try out untuk Bimbel dan Coding. */
  async function assertJenis(d: { program_id: number; jenis: string }) {
    const [p] = await db.query<{ code: string; name: string }>('SELECT code, name FROM programs WHERE id = $1', [d.program_id]);
    const jenis = JENIS_UJIAN_PROGRAM[p!.code];
    if (!jenis) throw invalid(`${p!.name} belum memakai ujian atau try out.`, 'program_id');
    if (jenis !== d.jenis) throw invalid(`${p!.name} memakai ${jenis === 'tryout' ? 'try out' : 'ujian'}.`, 'jenis');
  }

  /** Jam harus lengkap, dan ruangnya kosong pada jam itu. Kelas yang diujikan boleh memakai ruang yang sama, karena ujian menggantikan kelasnya. */
  async function assertWaktu(tx: Db, d: z.infer<typeof ujianSchema>, selfId: string | null, kelas: string[]) {
    if (!d.jam_mulai !== !d.jam_selesai) throw invalid('Isi jam mulai dan jam selesai.', d.jam_mulai ? 'jam_selesai' : 'jam_mulai');
    if (d.jam_mulai && d.jam_selesai! <= d.jam_mulai) throw invalid('Jam selesai harus setelah jam mulai.', 'jam_selesai');
    if (!d.ruang_id) return;
    if (!d.jam_mulai) throw invalid('Isi jamnya supaya ruangnya bisa dipesan.', 'jam_mulai');
    // baris ruang dikunci supaya dua ujian yang disimpan bersamaan tidak sama-sama lolos cek bentrok
    const [r] = await tx.query<{ aktif: boolean }>('SELECT aktif FROM ruang WHERE id = $1 FOR UPDATE', [d.ruang_id]);
    if (!r?.aktif) throw invalid('Ruang tidak ditemukan atau tidak aktif.', 'ruang_id');
    if (!d.aktif) return;
    const [x] = await tx.query<{ nama: string }>(
      `SELECT u.nama FROM ujian u WHERE u.aktif AND u.ruang_id = $1 AND u.tanggal = $2::date AND u.jam_mulai < $4::time AND u.jam_selesai > $3::time AND ($5::uuid IS NULL OR u.id <> $5)
       UNION ALL
       SELECT 'kelas ' || p.name || ' ' || l.nama FROM jadwal j JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id
        WHERE j.status = 'approved' AND j.ruang_id = $1 AND j.hari = extract(isodow FROM $2::date) AND $2::date BETWEEN j.tanggal_mulai AND j.tanggal_selesai AND j.jam_mulai < $4::time AND j.jam_selesai > $3::time
          AND NOT (j.program_id = $6 AND ($7::uuid IS NULL OR j.level_id = $7) AND (cardinality($8::uuid[]) = 0 OR j.id = ANY($8::uuid[])))
          AND NOT EXISTS (SELECT 1 FROM kegiatan k WHERE k.jenis = 'libur' AND k.aktif AND $2::date BETWEEN k.tanggal_mulai AND k.tanggal_selesai)
          AND NOT EXISTS (SELECT 1 FROM pertemuan pt WHERE pt.jadwal_id = j.id AND pt.tanggal = $2::date AND pt.guru_pengganti_id IS NULL)
       LIMIT 1`, [d.ruang_id, d.tanggal, d.jam_mulai, d.jam_selesai, selfId, d.program_id, d.level_id, kelas]);
    if (x) throw conflict(`Ruang ini sudah dipakai ${x.nama} pada jam itu.`, 'ruang_id');
  }
  const KOLOM_UJIAN = Object.keys(ujianSchema.shape) as (keyof z.infer<typeof ujianSchema>)[];

  const batasUjianReq = (req: Request, args: unknown[], scopes = req.scopes!) => batasUjian(actorOf(req), scopes, args);
  /** Program ujian yang dikelola; di luar programnya dianggap tidak ada. */
  async function ujianDikelola(req: Request, id: string, aksi: 'create' | 'update') {
    const [u] = await db.query<{ program_id: number; level_id: string | null; aktif: boolean; past: boolean }>(`SELECT program_id, level_id, aktif, tanggal < ${TODAY} AS past FROM ujian WHERE id = $1`, [id]);
    if (!u || (req.scope !== 'own' && !bolehProgram(actorOf(req), 'ujian', aksi, u.program_id))) throw new AppError(404, 'NOT_FOUND', 'Ujian tidak ditemukan.');
    return u;
  }
  const keringananUjian = z.object({ gratis: z.boolean().default(false), diskon: z.number().int().min(0).max(100_000_000).default(0), alasan: z.string().trim().max(300).default('') });
  async function beriKeringanan(tx: Db, req: Request, tagihanId: string, k: z.infer<typeof keringananUjian>) {
    await aturDiskon(tx, { id: tagihanId, diskon: k.gratis ? 'gratis' : k.diskon, alasan: k.alasan, actor: actorOf(req).userId, ip: req.ip });
  }
  const cekProgramUjian = (req: Request, programId: number) => {
    if (!bolehProgram(actorOf(req), 'ujian', 'create', programId)) throw invalid('Program ini di luar yang Anda pegang.', 'program_id');
  };

  r.get('/ujian', authorize('ujian', 'read'), h(async (req, res) => {
    const pq = pageQueryPanjang.parse(req.query);
    const jenis = z.enum(['ujian', 'tryout', 'all']).default('all').parse(req.query.jenis);
    const programId = z.coerce.number().int().positive().optional().parse(req.query.program_id || undefined);
    const args: unknown[] = [];
    const w: string[] = [];
    const manage = !!can(actorOf(req).roles, 'ujian', 'update');
    const bu = batasUjianReq(req, args);
    if (bu) w.push(bu);
    if (!manage) w.push('u.aktif');
    if (programId) { args.push(programId); w.push(`u.program_id = $${args.length}`); }
    if (jenis !== 'all') { args.push(jenis); w.push(`u.jenis = $${args.length}`); }
    if (pq.q) { args.push(likePattern(pq.q)); w.push(`(u.nama ILIKE $${args.length} OR p.name ILIKE $${args.length})`); }
    const from = `FROM ujian u JOIN programs p ON p.id = u.program_id LEFT JOIN levels l ON l.id = u.level_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args);
    // tugas sendiri yang ujiannya belum lama lewat paling atas, lalu yang akan datang, mulai dari yang paling dekat; yang sudah lewat di bawahnya
    const HARI_INI = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;
    const saya = `$${args.push(actorOf(req).userId)}`;
    const items = await db.query(`SELECT ${UJIAN_COLS}, ARRAY(SELECT up.tugas FROM ujian_petugas up WHERE up.ujian_id = u.id AND up.user_id = ${saya} ORDER BY up.tugas) AS tugas_saya ${from} ORDER BY (u.tanggal >= ${HARI_INI} - 31 AND EXISTS (SELECT 1 FROM ujian_petugas up WHERE up.ujian_id = u.id AND up.user_id = ${saya})) DESC, (u.tanggal >= ${HARI_INI}) DESC, CASE WHEN u.tanggal >= ${HARI_INI} THEN u.tanggal END ASC, u.tanggal DESC, u.nama, u.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json({ ...paged(items, n!, pq), canWrite: manage, canPeserta: !!can(actorOf(req).roles, 'nilai', 'read'), canHasil: !!can(actorOf(req).roles, 'nilai', 'create'), canRegister: can(actorOf(req).roles, 'ujian', 'create') === 'own' });
  }));

  r.post('/ujian', authorize('ujian', 'create'), h(async (req, res) => {
    if (req.scope === 'own') throw forbidden();
    const d = ujianSchema.parse(req.body);
    const kelas = [...new Set(kelasSchema.parse(req.body?.jadwal_ids ?? []))];
    cekProgramUjian(req, d.program_id);
    await assertUjianLevel(d);
    await assertKelas(d, kelas);
    await assertJenis(d);
    const row = await db.transaction(async (tx) => {
      await assertWaktu(tx, d, null, kelas);
      const [baru] = await tx.query<{ id: string }>(
        `INSERT INTO ujian (${KOLOM_UJIAN.join(', ')}, created_by) VALUES (${KOLOM_UJIAN.map((_, i) => `$${i + 1}`).join(',')}, $${KOLOM_UJIAN.length + 1}) RETURNING id`,
        [...KOLOM_UJIAN.map((k) => d[k]), actorOf(req).userId]);
      await simpanKelas(tx, baru!.id, kelas);
      return baru;
    });
    await audit(db, { actorId: actorOf(req).userId, action: 'ujian_create', entity: 'ujian', entityId: row!.id, ip: req.ip });
    res.status(201).json({ id: row!.id });
  }));

  r.patch('/ujian/:id', authorize('ujian', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const [cur] = await db.query<any>('SELECT nama, jenis, program_id, level_id, tanggal::text AS tanggal, left(jam_mulai::text, 5) AS jam_mulai, left(jam_selesai::text, 5) AS jam_selesai, ruang_id, biaya::float8 AS biaya, aktif FROM ujian WHERE id = $1', [id]);
    if (!cur || !bolehProgram(actorOf(req), 'ujian', 'update', cur.program_id)) throw new AppError(404, 'NOT_FOUND', 'Ujian tidak ditemukan.');
    const patch = z.record(z.string(), z.unknown()).parse(req.body);
    const { tagihan } = z.object({ tagihan: z.enum(['ikut', 'tetap']).optional() }).parse(req.body);
    const d = ujianSchema.parse({ ...cur, ...patch });
    cekProgramUjian(req, d.program_id);
    await assertUjianLevel(d);
    // data lama yang jenisnya belum sesuai tetap bisa diubah isian lainnya
    if (d.jenis !== cur.jenis || d.program_id !== cur.program_id) await assertJenis(d);
    const lama = (await db.query<{ jadwal_id: string }>('SELECT jadwal_id FROM ujian_jadwal WHERE ujian_id = $1', [id])).map((x) => x.jadwal_id);
    const pindah = d.level_id !== cur.level_id || d.program_id !== cur.program_id;
    // level diganti tanpa menyebut kelasnya: kembali ke semua kelas di level yang baru
    const kelas = 'jadwal_ids' in patch ? [...new Set(kelasSchema.parse(patch.jadwal_ids))] : pindah ? [] : lama;
    await assertKelas(d, kelas, lama);
    const gantiKelas = kelas.length !== lama.length || kelas.some((x) => !lama.includes(x));
    const cols = KOLOM_UJIAN.filter((c) => c in patch);
    if (!cols.length && !gantiKelas) throw new AppError(400, 'VALIDATION', 'Tidak ada perubahan.');
    await db.transaction(async (tx) => {
      const [kini] = await tx.query<{ biaya: number; aktif: boolean }>('SELECT biaya::float8 AS biaya, aktif FROM ujian WHERE id = $1 FOR UPDATE', [id]);
      if (d.program_id !== cur.program_id && (await tx.query('SELECT 1 FROM ujian_peserta WHERE ujian_id = $1 LIMIT 1', [id])).length)
        throw conflict('Programnya tidak bisa diganti karena sudah ada peserta. Buat ujian baru untuk program lain.', 'program_id');
      if (d.tanggal !== cur.tanggal && (await tx.query('SELECT 1 FROM ujian_peserta WHERE ujian_id = $1 AND nilai IS NOT NULL LIMIT 1', [id])).length)
        throw conflict('Tanggalnya tidak bisa diganti karena nilainya sudah diisi. Bila tanggalnya memang salah, kosongkan dulu nilainya.', 'tanggal');
      await sesuaikanTagihanUjian(tx, id, kini!, d, tagihan);
      await assertWaktu(tx, d, id, kelas);
      if (gantiKelas) await simpanKelas(tx, id, kelas);
      if (cols.length) await tx.query(`UPDATE ujian SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...cols.map((c) => d[c])]);
      if (gantiKelas || pindah || (['tanggal', 'jam_mulai', 'jam_selesai'] as const).some((c) => d[c] !== cur[c])) await cekPetugas(tx, id);
    });
    await audit(db, { actorId: actorOf(req).userId, action: 'ujian_update', entity: 'ujian', entityId: id, meta: { fields: cols }, ip: req.ip });
    res.status(204).end();
  }));

  /** Ujian yang diikuti siswa yang login beserta hasilnya. */
  r.get('/ujian/saya', authorize('ujian', 'read'), h(async (req, res) => {
    const items = await db.query(
      `SELECT u.id AS ujian_id, u.nama, u.jenis, u.tanggal::text AS tanggal, left(u.jam_mulai::text, 5) AS jam_mulai, left(u.jam_selesai::text, 5) AS jam_selesai,
              (SELECT ru.kode FROM ruang ru WHERE ru.id = u.ruang_id) AS ruang, x.nilai::float8 AS nilai FROM ujian_peserta x JOIN ujian u ON u.id = x.ujian_id
         JOIN siswa s ON s.id = x.siswa_id WHERE s.user_id = $1 ORDER BY u.tanggal DESC`, [actorOf(req).userId]);
    res.json({ items });
  }));

  /** Peserta ujian (id = $1) di kelas guru `userId` pada program dan level ujian itu. */
  const pesertaKelas = (req: Request, args: unknown[]) => batasSiswa(actorOf(req), ['kelas'], 's', args, `EXISTS (SELECT 1 FROM ujian uj WHERE uj.id = $1 AND uj.program_id = e.program_id AND (uj.level_id IS NULL OR uj.level_id = e.level_id))`);

  r.get('/ujian/:id/peserta', authorize('ujian', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const id = idSchema.parse(req.params.id);
    const args: unknown[] = [id];
    const w: string[] = ['x.ujian_id = $1'];
    // daftar ujian terbuka untuk semua guru, tetapi peserta dan hasilnya mengikuti hak baca nilai
    const scopes = scopesOf(actorOf(req).roles, 'nilai', 'read');
    const penguji = await pengujiUjian(db, id, actorOf(req).userId);
    if (!scopes.length && !penguji) throw forbidden();
    if (!scopes.includes('all') && !penguji) {
      const program = '(SELECT ux.program_id FROM ujian ux WHERE ux.id = $1)';
      const boleh = [batas(actorOf(req), scopes, args, { program, own: (p) => `s.user_id = ${p}` })!];
      if (scopes.includes('level')) boleh.push(batasSiswa(actorOf(req), ['level'], 's', args, `e.program_id = ${program} AND (SELECT ux.level_id IS NULL OR ux.level_id = e.level_id FROM ujian ux WHERE ux.id = $1)`)!);
      if (scopes.includes('kelas')) boleh.push(pesertaKelas(req, args)!);
      w.push(`(${boleh.join(' OR ')})`);
    }
    if (pq.q) { args.push(likePattern(pq.q)); w.push(`(s.nama ILIKE $${args.length} OR s.no_induk ILIKE $${args.length})`); }
    const from = `FROM ujian_peserta x JOIN siswa s ON s.id = x.siswa_id WHERE ${w.join(' AND ')}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args);
    // biaya hanya untuk yang boleh membaca tagihan program ini
    const [uj] = await db.query<{ program_id: number }>('SELECT program_id FROM ujian WHERE id = $1', [id]);
    const lihatBiaya = !!uj && bolehProgram(actorOf(req), 'tagihan', 'read', uj.program_id);
    const biaya = lihatBiaya ? `, (SELECT json_build_object('kotor', t.jumlah_kotor, 'diskon', t.diskon, 'alasan', t.diskon_alasan, 'jumlah', t.jumlah, 'dibayar', (SELECT coalesce(sum(b.jumlah), 0) FROM pembayaran b WHERE b.tagihan_id = t.id))
        FROM tagihan t WHERE t.siswa_id = s.id AND t.ujian_id = x.ujian_id AND NOT t.batal ORDER BY t.created_at DESC LIMIT 1) AS biaya` : '';
    const items = await db.query(`SELECT s.id AS siswa_id, s.nama, s.no_induk, x.nilai::float8 AS nilai, x.catatan, x.penguji_id${biaya} ${from} ORDER BY s.nama, s.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    const siswa = actorOf(req).roles.every((r) => r === 'Siswa');
    res.json({ ...paged(siswa ? items.map(({ penguji_id: _, ...x }) => x) : items, n!, pq), lihatBiaya, canHasil: !!penguji || !!can(actorOf(req).roles, 'nilai', 'create'), canKeringanan: !!uj && bolehProgram(actorOf(req), 'keringanan', 'update', uj.program_id) });
  }));

  /** Kelas di satu level untuk formulir ujian: jadwal guru dan jam yang sama digabung, mis. Senin dan Kamis. Kelas yang sudah terpilih di `ujian_id` tetap ikut walau jadwalnya sudah berakhir. */
  r.get('/ujian-kelas', authorize('ujian', 'create'), h(async (req, res) => {
    const q = z.object({ level_id: idSchema, ujian_id: idSchema.optional() }).parse(req.query);
    const [lv] = await db.query<{ program_id: number }>('SELECT program_id FROM levels WHERE id = $1', [q.level_id]);
    if (!lv || !bolehProgram(actorOf(req), 'ujian', 'create', lv.program_id)) throw new AppError(404, 'NOT_FOUND', 'Level tidak ditemukan.');
    const items = await db.query(
      `SELECT min(j.id::text) AS kunci, json_agg(j.id ORDER BY j.hari) AS jadwal_ids, json_agg(j.hari ORDER BY j.hari) AS hari, g.nama AS guru, left(j.jam_mulai::text, 5) AS jam_mulai, left(j.jam_selesai::text, 5) AS jam_selesai,
              (SELECT count(DISTINCT e.siswa_id)::int FROM enrollment e JOIN siswa s ON s.id = e.siswa_id AND s.status = 'active' JOIN jadwal jj ON jj.id = ANY(array_agg(j.id)) WHERE e.status = 'active' AND e.level_id = $1 AND ${terdaftarDiJadwal('jj.id', TODAY)}) AS siswa
         FROM jadwal j JOIN guru g ON g.id = j.guru_id
        WHERE j.level_id = $1 AND j.pengganti_jadwal IS NULL AND ((j.status = 'approved' AND j.tanggal_selesai >= ${TODAY}) OR j.id IN (SELECT jadwal_id FROM ujian_jadwal WHERE ujian_id = $2::uuid))
        GROUP BY j.guru_id, g.nama, j.jam_mulai, j.jam_selesai ORDER BY g.nama, j.jam_mulai`, [q.level_id, q.ujian_id ?? null]);
    res.json({ items });
  }));

  /** Siswa di kelas yang diujikan yang belum menjadi peserta. */
  r.get('/ujian/:id/calon', authorize('ujian', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    await ujianDikelola(req, id, 'update');
    const items = await db.query(
      `SELECT DISTINCT s.id, s.nama, s.no_induk, l.nama AS level FROM ujian u JOIN enrollment e ON e.status = 'active' AND ${termasukUjian()} JOIN siswa s ON s.id = e.siswa_id AND s.status = 'active' JOIN levels l ON l.id = e.level_id
        WHERE u.id = $1 AND NOT EXISTS (SELECT 1 FROM ujian_peserta x WHERE x.ujian_id = u.id AND x.siswa_id = s.id) ORDER BY s.nama, s.id LIMIT 200`, [id]);
    res.json({ items });
  }));

  /** Pengelola mendaftarkan siswa; siswa (scope own) mendaftarkan dirinya sendiri. */
  r.post('/ujian/:id/peserta', authorize('ujian', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    const id = idSchema.parse(req.params.id);
    const u = await ujianDikelola(req, id, 'create');
    if (!u.aktif) throw conflict('Ujian ini tidak aktif.');
    let siswaIds: string[];
    let ringan: z.infer<typeof keringananUjian> | undefined;
    if (req.scope === 'own') {
      if (u.past) throw conflict('Ujian ini sudah lewat.');
      const [me] = await db.query<{ id: string }>(`SELECT id FROM siswa WHERE user_id = $1 AND status = 'active'`, [a.userId]);
      if (!me) throw forbidden();
      siswaIds = [me.id];
    } else {
      const b = z.object({ siswa_ids: z.array(idSchema).min(1).max(200), keringanan: keringananUjian.optional() }).parse(req.body);
      siswaIds = b.siswa_ids; ringan = b.keringanan;
      if (ringan && !bolehProgram(a, 'keringanan', 'update', u.program_id)) throw forbidden('Hanya Koordinator Program, Admin, dan SA yang boleh memberi gratis atau diskon.');
    }
    const eligible = await db.query<{ id: string }>(
      `SELECT DISTINCT s.id FROM ujian u JOIN enrollment e ON e.status = 'active' AND ${termasukUjian()} JOIN siswa s ON s.id = e.siswa_id AND s.status = 'active'
        WHERE u.id = $2 AND s.id = ANY($1::uuid[])`, [siswaIds, id]);
    if (eligible.length !== new Set(siswaIds).size) throw new AppError(400, 'VALIDATION', 'Siswa harus aktif di program, level, dan kelas yang diujikan.');
    await db.transaction(async (tx) => {
      const baru = await tx.query<{ siswa_id: string }>(
        'INSERT INTO ujian_peserta (ujian_id, siswa_id, didaftarkan_oleh) SELECT $1, x, $3 FROM unnest($2::uuid[]) x ON CONFLICT DO NOTHING RETURNING siswa_id', [id, [...new Set(siswaIds)], a.userId]);
      const tagihan = await createUjianTagihanMassal(tx, baru.map((x) => x.siswa_id), id, a.userId);
      if (ringan) for (const tid of tagihan) await beriKeringanan(tx, req, tid, ringan);
      await audit(tx, { actorId: a.userId, action: 'ujian_daftar', entity: 'ujian', entityId: id, meta: { n: siswaIds.length }, ip: req.ip });
    });
    res.status(204).end();
  }));

  /** Gratis atau diskon biaya ujian seorang peserta, juga untuk siswa yang mendaftar sendiri. Diskon 0 mengembalikan biaya penuh. */
  r.put('/ujian/:id/peserta/:siswaId/biaya', authorize('ujian', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id), sid = idSchema.parse(req.params.siswaId);
    const u = await ujianDikelola(req, id, 'update');
    if (!bolehProgram(actorOf(req), 'keringanan', 'update', u.program_id)) throw forbidden('Hanya Koordinator Program, Admin, dan SA yang boleh memberi gratis atau diskon.');
    const b = keringananUjian.parse(req.body);
    await db.transaction(async (tx) => {
      const [p] = await tx.query('SELECT 1 FROM ujian_peserta WHERE ujian_id = $1 AND siswa_id = $2 FOR UPDATE', [id, sid]);
      if (!p) throw new AppError(404, 'NOT_FOUND', 'Peserta tidak ditemukan.');
      const [t] = await tx.query<{ id: string }>('SELECT id FROM tagihan WHERE siswa_id = $1 AND ujian_id = $2 AND NOT batal ORDER BY created_at DESC LIMIT 1', [sid, id]);
      const tid = t?.id ?? await createUjianTagihan(tx, sid, id, actorOf(req).userId);
      if (!tid) throw conflict('Ini sudah gratis untuk semua peserta.');
      await beriKeringanan(tx, req, tid, b);
    });
    res.status(204).end();
  }));

  r.delete('/ujian/:id/peserta/:siswaId', authorize('ujian', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id), sid = idSchema.parse(req.params.siswaId);
    await ujianDikelola(req, id, 'update');
    await db.transaction(async (tx) => {
      const [p] = await tx.query<{ nilai: number | null }>('SELECT nilai FROM ujian_peserta WHERE ujian_id = $1 AND siswa_id = $2 FOR UPDATE', [id, sid]);
      if (!p) throw new AppError(404, 'NOT_FOUND', 'Peserta tidak ditemukan.');
      if (p.nilai !== null) throw conflict('Peserta sudah punya hasil, tidak bisa dihapus.');
      await cancelUjianTagihan(tx, sid, id);
      await tx.query('DELETE FROM ujian_peserta WHERE ujian_id = $1 AND siswa_id = $2', [id, sid]);
      await audit(tx, { actorId: actorOf(req).userId, action: 'ujian_peserta_hapus', entity: 'ujian', entityId: id, ip: req.ip });
    });
    res.status(204).end();
  }));

  /** Input hasil memakai hak modul nilai (Guru untuk kelasnya, SA, dan Admin), ditambah penguji yang ditunjuk di ujian ini. */
  r.put('/ujian/:id/hasil', h(async (req, res) => {
    const a = actorOf(req);
    const cs = can(a.roles, 'nilai', 'create'), us = can(a.roles, 'nilai', 'update');
    const id = idSchema.parse(req.params.id);
    const penguji = await pengujiUjian(db, id, a.userId);
    if (!cs && !us && !penguji) throw forbidden();
    const scope = cs ?? us;
    const b = z.object({ rows: z.array(z.object({ siswa_id: idSchema, nilai: z.number().min(0).max(100).nullable(), catatan: z.string().trim().max(200).nullable().optional() })).min(1).max(500), /** pengguna tahu honor mengujinya sudah masuk slip */ tetap: z.boolean().optional() }).parse(req.body);
    if (b.rows.some((x) => x.nilai !== null)) {
      const [u] = await db.query(`SELECT 1 FROM ujian WHERE id = $1 AND tanggal > ${TODAY}`, [id]);
      if (u) throw new AppError(400, 'VALIDATION', 'Hasil tidak bisa diisi untuk ujian yang belum berlangsung.');
    }
    const kosong = b.rows.filter((x) => x.nilai === null).map((x) => x.siswa_id);
    await db.transaction(async (tx) => {
      const dibayar = kosong.length ? await insentifTerkunci(tx, id, kosong) : [];
      if (dibayar.length && !b.tetap) throw conflict('Honor menguji siswa ini sudah masuk slip gaji yang diajukan atau terbit. Bila nilainya tetap dikosongkan, HR & Keuangan diberi tahu di payroll bulan berikutnya.', 'tetap');
      for (const x of dibayar) await catatHonorBerubah(tx, { petugas_id: x.petugas_id, siswa_id: x.siswa_id }, a.userId, req.ip);
      for (const row of b.rows) {
        const args: unknown[] = [id, row.siswa_id];
        let guard = '';
        if (scope === 'kelas' && !penguji) guard = `AND ${pesertaKelas(req, args)}`;
        const [p] = await tx.query<{ nilai: number | null }>(`SELECT x.nilai FROM ujian_peserta x JOIN siswa s ON s.id = x.siswa_id WHERE x.ujian_id = $1 AND x.siswa_id = $2 ${guard}`, args);
        if (!p) throw new AppError(400, 'VALIDATION', 'Siswa bukan peserta ujian ini atau bukan siswa kelas Anda.');
        if (!cs && !penguji && p.nilai === null) throw forbidden('Peran Anda hanya boleh mengubah hasil yang sudah ada.');
        await tx.query('UPDATE ujian_peserta SET nilai = $3, catatan = $4 WHERE ujian_id = $1 AND siswa_id = $2', [id, row.siswa_id, row.nilai, row.catatan ?? null]);
      }
      await tetapkanPenguji(tx, id, penguji, b.rows.map((x) => x.siswa_id));
      await audit(tx, { actorId: a.userId, action: 'ujian_hasil_save', entity: 'ujian', entityId: id, meta: { n: b.rows.length }, ip: req.ip });
    });
    res.status(204).end();
  }));

  petugasRoutes(db, r);
  belajarRoutes(db, r);
  return r;
}
