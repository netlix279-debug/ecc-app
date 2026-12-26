import { can, scopesKalender, scopesOf, type Role } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { authorize } from '../../core/rbac';
import { batasJadwal } from '../../core/scope';
import { tanggalId } from '../../core/validators';
import { batasUjian } from '../akademik/routes';
import { pesertaJadwal } from '../siswa/jadwal';

const idSchema = z.guid();
const dateStr = tanggalId;
const actorOf = (req: Request) => req.auth!;
const MAKS_HARI = 62;

export type Audiens = 'siswa' | 'staf';
/** Entri lama bisa berisi 'publik' (dulu tampil untuk pengunjung web); sekarang sama dengan 'siswa'. */
export const AUDIENS_SQL = `CASE audiens WHEN 'publik' THEN 'siswa' ELSE audiens END`;
/** Kalender hanya untuk yang sudah login. Siswa melihat 'siswa'; akun portal melihat semua. */
export function audiensUntuk(roles: readonly Role[]): Audiens[] {
  if (roles.some((r) => r !== 'Siswa' && r !== 'Publik')) return ['siswa', 'staf'];
  return roles.includes('Siswa') ? ['siswa'] : [];
}

/** Satu entri kalender. `selesai` = tanggal terakhir (sama dengan `tanggal` bila sehari). */
export interface EntriKalender {
  id: string; tipe: 'libur' | 'kegiatan' | 'kelas' | 'ujian' | 'tryout';
  tanggal: string; selesai: string; judul: string; keterangan: string | null; jam?: string;
  audiens?: Audiens; aktif?: boolean;
  /** hanya untuk kelas: judul libur yang meniadakan pertemuan ini, null = masuk */
  libur?: string | null;
  /** hanya untuk kelas. `kunci` sama untuk semua pertemuan satu kelas: satu baris jadwal = satu hari, jadi kelas 2x seminggu terdiri dari dua baris */
  kunci?: string; program?: { kode: string; nama: string }; level?: string; guru?: string; ruang?: string;
  /** hanya untuk kelas: jadwalnya, dan keterangan guru pengganti sesuai siapa yang melihat */
  jadwal_id?: string; catatan?: string | null; pengecualian?: 'diganti' | 'ditiadakan' | null;
  /** kelas privat 1-2 siswa; `dipindah` = tanggal pertemuan penggantinya, `pengganti_dari` = tanggal pertemuan yang digantikan */
  privat?: boolean; dipindah?: string | null; pengganti_dari?: string | null;
  /** hanya untuk ujian dan try out di akun siswa: sudah terdaftar atau belum */
  terdaftar?: boolean | null;
}

function rentang(q: unknown) {
  const r = z.object({ dari: dateStr, sampai: dateStr }).parse(q);
  const hari = (Date.parse(r.sampai) - Date.parse(r.dari)) / 864e5;
  if (hari < 0) throw invalid('Tanggal akhir tidak boleh sebelum tanggal awal.', 'sampai');
  if (hari > MAKS_HARI) throw invalid(`Rentang paling panjang ${MAKS_HARI} hari.`, 'sampai');
  return r;
}

const kegiatanDi = (db: Db, r: { dari: string; sampai: string }, audiens: Audiens[], termasukTersembunyi: boolean) =>
  db.query<EntriKalender>(
    `SELECT id, jenis AS tipe, tanggal_mulai::text AS tanggal, tanggal_selesai::text AS selesai, judul, keterangan, ${AUDIENS_SQL} AS audiens, aktif
       FROM kegiatan WHERE tanggal_mulai <= $2::date AND tanggal_selesai >= $1::date AND ${AUDIENS_SQL} = ANY($3::text[]) ${termasukTersembunyi ? '' : 'AND aktif'}
      ORDER BY tanggal_mulai, judul`, [r.dari, r.sampai, audiens]);

export function kalenderRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  /** Pertemuan kelas dari jadwal yang disetujui; pada tanggal libur ditandai `libur` (tidak masuk). Koordinator melihat kelas program atau levelnya; guru yang diajarnya; siswa yang diikutinya; HR & Keuangan semuanya, hanya baca. */
  async function kelas(req: Request, rg: { dari: string; sampai: string }): Promise<EntriKalender[]> {
    const { roles, userId } = actorOf(req);
    const scopes = scopesKalender(roles, 'jadwal');
    if (!scopes.length) return [];
    const b = batasJadwal(actorOf(req), scopes);
    // alasan guru berhalangan hanya untuk yang mengatur jadwal; siswa dan guru cukup tahu siapa yang mengajar
    const kelola = scopesOf(roles, 'jadwal', 'update');
    const args: unknown[] = [rg.dari, rg.sampai, userId, kelola.includes('all'), scopes[0] === 'own' && !roles.includes('Guru'), kelola.includes('program') ? actorOf(req).program_ids : []];
    let w = '';
    if (b) {
      args.push(b.program_ids, b.level_ids, b.userId !== null);
      w = `AND (j.program_id = ANY($7::int[]) OR j.level_id = ANY($8::uuid[]) OR $9::boolean AND (g.user_id = $3 OR gp.user_id = $3 OR EXISTS (SELECT 1 FROM enrollment e JOIN siswa s ON s.id = e.siswa_id
             WHERE s.user_id = $3 AND s.status = 'active' AND e.status = 'active' AND e.program_id = j.program_id AND e.level_id = j.level_id AND d.tgl::date >= e.mulai AND ${pesertaJadwal('j.id', 'd.tgl')})))`;
    }
    return db.query<EntriKalender>(
      `SELECT j.id AS jadwal_id, CASE WHEN pt.id IS NULL THEN NULL WHEN gp.id IS NULL THEN 'ditiadakan' ELSE 'diganti' END AS pengecualian,
              CASE WHEN pt.id IS NULL THEN NULL WHEN $4::boolean OR j.program_id = ANY($6::int[]) THEN coalesce('Digantikan ' || gp.nama || '. ', '') || 'Alasan: ' || pt.alasan
                   WHEN gp.id IS NULL THEN NULL WHEN $5::boolean THEN 'Guru pengganti: ' || gp.nama
                   WHEN gp.user_id = $3::uuid THEN 'Menggantikan ' || g.nama ELSE 'Digantikan ' || gp.nama END AS catatan,
              j.id || ':' || d.tgl::date::text AS id, 'kelas' AS tipe, d.tgl::date::text AS tanggal, d.tgl::date::text AS selesai, p.name || ' - ' || l.nama || CASE WHEN j.privat AND NOT l.privat THEN ' (privat)' ELSE '' END AS judul,
              j.privat, ju.tanggal_mulai::text AS dipindah, j.pengganti_tanggal::text AS pengganti_dari,
              'Guru ' || g.nama || ', ruang ' || r.kode AS keterangan, left(j.jam_mulai::text, 5) || '-' || left(j.jam_selesai::text, 5) AS jam,
              concat_ws(':', j.level_id, j.guru_id, j.jam_mulai, j.jam_selesai, CASE WHEN j.privat THEN 'privat' END) AS kunci, json_build_object('kode', p.code, 'nama', p.name) AS program, l.nama AS level, g.nama AS guru, r.kode AS ruang,
              coalesce((SELECT string_agg(k.judul, ', ' ORDER BY k.tanggal_mulai, k.judul) FROM kegiatan k WHERE k.jenis = 'libur' AND k.aktif AND d.tgl::date BETWEEN k.tanggal_mulai AND k.tanggal_selesai),
                CASE WHEN pt.id IS NOT NULL AND gp.id IS NULL THEN coalesce('dipindah ke ' || to_char(ju.tanggal_mulai, 'DD/MM/YYYY') || ' jam ' || to_char(ju.jam_mulai, 'HH24.MI'), 'pertemuan ditiadakan') END) AS libur
         FROM jadwal j JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id JOIN guru g ON g.id = j.guru_id JOIN ruang r ON r.id = j.ruang_id
         CROSS JOIN LATERAL generate_series(greatest(j.tanggal_mulai, $1::date)::timestamp, least(j.tanggal_selesai, $2::date)::timestamp, interval '1 day') AS d(tgl)
         LEFT JOIN pertemuan pt ON pt.jadwal_id = j.id AND pt.tanggal = d.tgl::date LEFT JOIN guru gp ON gp.id = pt.guru_pengganti_id
         LEFT JOIN jadwal ju ON ju.pengganti_jadwal = j.id AND ju.pengganti_tanggal = d.tgl::date AND ju.status = 'approved'
        WHERE j.status = 'approved' AND extract(isodow FROM d.tgl) = j.hari ${w} ORDER BY d.tgl, j.jam_mulai, g.nama`, args);
  }

  /** Ujian dan try out yang aktif. Guru melihat milik kelasnya saja; siswa yang diikutinya dan yang terbuka untuk kelasnya. */
  async function ujian(req: Request, rg: { dari: string; sampai: string }): Promise<EntriKalender[]> {
    const auth = actorOf(req);
    const scopes = scopesKalender(auth.roles, 'ujian');
    if (!scopes.length) return [];
    const args: unknown[] = [rg.dari, rg.sampai, auth.userId];
    const siswa = auth.roles.every((x) => x === 'Siswa');
    const ikut = 'EXISTS (SELECT 1 FROM ujian_peserta x JOIN siswa s ON s.id = x.siswa_id WHERE x.ujian_id = u.id AND s.user_id = $3::uuid)';
    const b = batasUjian(auth, auth.roles.every((x) => x === 'Guru') ? ['kelas'] : scopes, args);
    return db.query<EntriKalender>(
      `SELECT 'ujian:' || u.id AS id, u.jenis AS tipe, u.tanggal::text AS tanggal, u.tanggal::text AS selesai, u.nama AS judul,
              p.name || coalesce(' ' || l.nama, '') || coalesce(', ruang ' || ru.kode, '') AS keterangan, left(u.jam_mulai::text, 5) || '-' || left(u.jam_selesai::text, 5) AS jam,
              json_build_object('kode', p.code, 'nama', p.name) AS program, l.nama AS level, ru.kode AS ruang, CASE WHEN ${siswa} THEN ${ikut} END AS terdaftar
         FROM ujian u JOIN programs p ON p.id = u.program_id LEFT JOIN levels l ON l.id = u.level_id LEFT JOIN ruang ru ON ru.id = u.ruang_id
        WHERE u.aktif AND u.tanggal BETWEEN $1::date AND $2::date AND $3::uuid IS NOT NULL ${b ? `AND ${b}` : ''} ORDER BY u.tanggal, u.jam_mulai, u.nama`, args);
  }

  r.get('/', authorize('kalender', 'read'), h(async (req, res) => {
    const rg = rentang(req.query);
    const { roles } = actorOf(req);
    const kelola = can(roles, 'kalender', 'update') === 'all';
    const [a, b, c] = await Promise.all([kegiatanDi(db, rg, audiensUntuk(roles), kelola), kelas(req, rg), ujian(req, rg)]);
    res.json({ items: [...a, ...c, ...b], canWrite: kelola, canDelete: can(roles, 'kalender', 'delete') === 'all' });
  }));

  /* ---------- libur & kegiatan (tanpa approval, tercatat di audit log) ---------- */
  const schema = z.object({
    judul: z.string().trim().min(3, 'Minimal 3 karakter').max(150),
    jenis: z.enum(['libur', 'kegiatan']),
    tanggal_mulai: dateStr,
    tanggal_selesai: dateStr,
    keterangan: z.string().trim().max(500).nullable().default(null),
    audiens: z.enum(['siswa', 'staf']).default('siswa'),
    aktif: z.boolean().default(true),
  });
  const cek = (d: z.infer<typeof schema>) => {
    if (d.tanggal_selesai < d.tanggal_mulai) throw invalid('Tanggal selesai tidak boleh sebelum tanggal mulai.', 'tanggal_selesai');
    if (d.jenis === 'libur' && d.audiens === 'staf') throw invalid('Libur harus terlihat oleh siswa.', 'audiens'); // libur meniadakan kelas, jadi siswa wajib tahu
    return d;
  };

  r.post('/kegiatan', authorize('kalender', 'create'), h(async (req, res) => {
    const d = cek(schema.parse(req.body));
    const [row] = await db.query<{ id: string }>(
      'INSERT INTO kegiatan (judul, jenis, tanggal_mulai, tanggal_selesai, keterangan, audiens, aktif, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
      [d.judul, d.jenis, d.tanggal_mulai, d.tanggal_selesai, d.keterangan, d.audiens, d.aktif, actorOf(req).userId]);
    await audit(db, { actorId: actorOf(req).userId, action: 'kegiatan_create', entity: 'kegiatan', entityId: row!.id, meta: { judul: d.judul }, ip: req.ip });
    res.status(201).json({ id: row!.id });
  }));

  r.patch('/kegiatan/:id', authorize('kalender', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const [cur] = await db.query(
      `SELECT judul, jenis, tanggal_mulai::text AS tanggal_mulai, tanggal_selesai::text AS tanggal_selesai, keterangan, ${AUDIENS_SQL} AS audiens, aktif FROM kegiatan WHERE id = $1`, [id]);
    if (!cur) throw new AppError(404, 'NOT_FOUND', 'Kegiatan tidak ditemukan.');
    const patch = z.record(z.string(), z.unknown()).parse(req.body);
    const d = cek(schema.parse({ ...cur, ...patch }));
    const cols = Object.keys(schema.shape).filter((c) => c in patch);
    if (!cols.length) throw new AppError(400, 'VALIDATION', 'Tidak ada perubahan.');
    await db.query(`UPDATE kegiatan SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`, [id, ...cols.map((c) => (d as any)[c])]);
    await audit(db, { actorId: actorOf(req).userId, action: 'kegiatan_update', entity: 'kegiatan', entityId: id, meta: { fields: cols }, ip: req.ip });
    res.status(204).end();
  }));

  r.delete('/kegiatan/:id', authorize('kalender', 'delete'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const [row] = await db.query<{ judul: string }>('DELETE FROM kegiatan WHERE id = $1 RETURNING judul', [id]);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Kegiatan tidak ditemukan.');
    await audit(db, { actorId: actorOf(req).userId, action: 'kegiatan_delete', entity: 'kegiatan', entityId: id, meta: { judul: row.judul }, ip: req.ip });
    res.status(204).end();
  }));
  return r;
}
