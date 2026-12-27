import { scopesOf } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { authorize } from '../../core/rbac';
import { batas, bolehProgram } from '../../core/scope';
import { tanggalId } from '../../core/validators';
import { ENTITIES } from '../approval/entities';
import { catatHonorBerubah, jamTerkunci } from '../payroll/berubah';
import { batalJadwalUlang, guruSibuk, jadwalUlang, kunciPertemuan, pertemuanDi, pertemuanSekelas } from './service';

const idSchema = z.guid();
const dateStr = tanggalId;
const kunci = z.object({ jadwal_id: idSchema, tanggal: dateStr });
const tglId = (iso: string) => iso.split('-').reverse().join('/');

/** Guru pengganti dan pertemuan yang ditiadakan, per tanggal. Diatur tanpa approval (keputusan pemilik) oleh yang boleh mengubah jadwal, dan tercatat di audit log. Koordinator Program hanya untuk kelas dan guru di programnya. */
export function pertemuanRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  async function cekJadwal(d: Db, req: Request, jadwalId: string) {
    const [j] = await d.query<{ program_id: number }>('SELECT program_id FROM jadwal WHERE id = $1', [jadwalId]);
    if (!j || !bolehProgram(req.auth!, 'jadwal', 'update', j.program_id)) throw new AppError(404, 'NOT_FOUND', 'Pertemuan tidak ditemukan.');
  }
  /** Guru yang boleh ditunjuk pengguna ini. */
  const guruBoleh = (req: Request, args: unknown[]) => batas(req.auth!, scopesOf(req.auth!.roles, 'guru', 'read'), args, ENTITIES.guru.batas) ?? 'true';

  /** Kelas yang digantikan guru yang login, untuk halaman Absensi. */
  r.get('/saya', authorize('absensi', 'read'), h(async (req, res) => {
    const items = await db.query(
      `SELECT p.jadwal_id, p.tanggal::text AS tanggal, left(j.jam_mulai::text, 5) AS jam_mulai, left(j.jam_selesai::text, 5) AS jam_selesai, pr.name AS program, l.nama AS level, g.nama AS guru
         FROM pertemuan p JOIN guru gp ON gp.id = p.guru_pengganti_id JOIN jadwal j ON j.id = p.jadwal_id JOIN guru g ON g.id = j.guru_id
         JOIN programs pr ON pr.id = j.program_id JOIN levels l ON l.id = j.level_id
        WHERE gp.user_id = $1 AND j.status = 'approved' AND j.hari = extract(isodow FROM p.tanggal) AND p.tanggal BETWEEN j.tanggal_mulai AND j.tanggal_selesai
          AND p.tanggal BETWEEN (now() AT TIME ZONE 'Asia/Jakarta')::date - 60 AND (now() AT TIME ZONE 'Asia/Jakarta')::date
        ORDER BY p.tanggal DESC, j.jam_mulai`, [req.auth!.userId]);
    res.json({ items });
  }));

  /** Data untuk formulir: pertemuan ini dan berikutnya, serta guru lain beserta pertemuan yang bentrok baginya. */
  r.get('/', authorize('jadwal', 'update'), h(async (req, res) => {
    const q = kunci.parse(req.query);
    await cekJadwal(db, req, q.jadwal_id);
    if (!(await pertemuanDi(db, q.jadwal_id, q.tanggal))) throw new AppError(404, 'NOT_FOUND', 'Pertemuan tidak ditemukan.');
    const items = await pertemuanSekelas(db, q.jadwal_id, q.tanggal);
    const args: unknown[] = [items[0]!.guru_id];
    const guru = await db.query<{ id: string; nama: string }>(`SELECT t.id, t.nama FROM guru t WHERE t.status = 'approved' AND t.id <> $1 AND ${guruBoleh(req, args)} ORDER BY t.nama`, args);
    const bentrok: Record<string, string[]> = {};
    for (const m of items)
      for (const g of await guruSibuk(db, { tanggal: m.tanggal, mulai: m.jam_mulai, selesai: m.jam_selesai, kecuali: m.jadwal_id, denganCuti: true })) (bentrok[g] ??= []).push(`${m.jadwal_id}:${m.tanggal}`);
    res.json({ items, guru: guru.map((g) => ({ ...g, bentrok: bentrok[g.id] ?? [] })) });
  }));

  r.put('/', authorize('jadwal', 'update'), h(async (req, res) => {
    const b = z.object({
      pertemuan: z.array(kunci).min(1, 'Pilih minimal satu pertemuan').max(60),
      guru_id: idSchema.nullable(), // null = ditiadakan
      alasan: z.string().trim().min(3, 'Minimal 3 karakter').max(200),
      /** pengguna tahu honornya sudah masuk slip guru yang lama */
      tetap: z.boolean().optional(),
    }).parse(req.body);
    const userId = req.auth!.userId;
    await db.transaction(async (tx) => {
      // urutan kuncinya tetap, supaya dua perubahan bersamaan tidak saling menunggu
      for (const k of [...b.pertemuan].sort((x, y) => (x.jadwal_id + x.tanggal < y.jadwal_id + y.tanggal ? -1 : 1))) await kunciPertemuan(tx, k.jadwal_id, k.tanggal);
      if (b.guru_id) {
        // baris guru dikunci supaya dua penunjukan bersamaan tidak sama-sama lolos cek bentrok
        const args: unknown[] = [b.guru_id];
        const [g] = await tx.query<{ status: string }>(`SELECT t.status FROM guru t WHERE t.id = $1 AND ${guruBoleh(req, args)} FOR UPDATE`, args);
        if (g?.status !== 'approved') throw invalid('Guru pengganti tidak ditemukan atau tidak aktif.', 'guru_id');
      }
      for (const k of b.pertemuan) {
        await cekJadwal(tx, req, k.jadwal_id);
        const m = await pertemuanDi(tx, k.jadwal_id, k.tanggal);
        if (!m) throw invalid(`Tidak ada pertemuan kelas ini pada ${tglId(k.tanggal)}.`, 'pertemuan');
        if (m.libur) throw conflict(`Tanggal ${tglId(k.tanggal)} sudah libur.`, 'pertemuan');
        if (b.guru_id === m.guru_id) throw invalid('Guru pengganti harus berbeda dari guru kelas ini.', 'guru_id');
        if (!b.guru_id && m.ada_absensi) throw conflict(`Absensi ${tglId(k.tanggal)} sudah diisi, jadi pertemuannya tidak bisa ditiadakan.`, 'pertemuan');
        if (b.guru_id && (await guruSibuk(tx, { tanggal: k.tanggal, mulai: m.jam_mulai, selesai: m.jam_selesai, kecuali: k.jadwal_id, denganCuti: true, guruId: b.guru_id })).size)
          throw conflict(`Bentrok: guru ini cuti, mengajar, atau bertugas di ujian pada ${tglId(k.tanggal)} jam ${m.jam_mulai}-${m.jam_selesai}.`, 'guru_id');
        if (b.guru_id && (await jamTerkunci(tx, k.jadwal_id, k.tanggal, b.guru_id))) {
          if (!b.tetap) throw conflict(`Honor pertemuan ${tglId(k.tanggal)} sudah masuk slip gaji guru sebelumnya. Bila gurunya tetap diganti, HR & Keuangan diberi tahu di payroll bulan berikutnya.`, 'tetap');
          await catatHonorBerubah(tx, { jadwal_id: k.jadwal_id, tanggal: k.tanggal }, userId, req.ip);
        }
        await tx.query(
          `INSERT INTO pertemuan (jadwal_id, tanggal, guru_pengganti_id, alasan, created_by) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (jadwal_id, tanggal) DO UPDATE SET guru_pengganti_id = $3, alasan = $4, created_by = $5, updated_at = now()`, [k.jadwal_id, k.tanggal, b.guru_id, b.alasan, userId]);
        await audit(tx, { actorId: userId, action: b.guru_id ? 'pertemuan_ganti_guru' : 'pertemuan_tiadakan', entity: 'jadwal', entityId: k.jadwal_id, meta: { tanggal: k.tanggal, guru_id: b.guru_id, alasan: b.alasan }, ip: req.ip });
      }
    });
    res.status(204).end();
  }));

  /** Data formulir jadwal ulang: pertemuan lama, lalu guru dan ruang yang bisa dipilih. */
  r.get('/jadwal-ulang', authorize('jadwal', 'update'), h(async (req, res) => {
    const q = kunci.parse(req.query);
    await cekJadwal(db, req, q.jadwal_id);
    const m = await pertemuanDi(db, q.jadwal_id, q.tanggal);
    if (!m) throw new AppError(404, 'NOT_FOUND', 'Pertemuan tidak ditemukan.');
    const args: unknown[] = [];
    const [guru, ruang, [asal]] = await Promise.all([
      db.query(`SELECT t.id, t.nama FROM guru t WHERE t.status = 'approved' AND ${guruBoleh(req, args)} ORDER BY t.nama`, args),
      db.query('SELECT id, kode FROM ruang WHERE aktif ORDER BY lower(kode)'),
      db.query<{ ruang_id: string }>('SELECT ruang_id FROM jadwal WHERE id = $1', [q.jadwal_id]),
    ]);
    res.json({ jam_mulai: m.jam_mulai, jam_selesai: m.jam_selesai, guru_id: m.guru_id, ruang_id: asal!.ruang_id, ada_absensi: m.ada_absensi, guru, ruang });
  }));
  r.post('/jadwal-ulang', authorize('jadwal', 'update'), h(async (req, res) => {
    const jam = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format jam HH:MM');
    const b = kunci.extend({ tanggal_baru: dateStr, jam_mulai: jam, jam_selesai: jam, guru_id: idSchema, ruang_id: idSchema, alasan: z.string().trim().min(3, 'Minimal 3 karakter').max(200) }).parse(req.body);
    const id = await db.transaction(async (tx) => {
      await cekJadwal(tx, req, b.jadwal_id);
      const args: unknown[] = [b.guru_id];
      const [g] = await tx.query(`SELECT 1 FROM guru t WHERE t.id = $1 AND t.status = 'approved' AND ${guruBoleh(req, args)}`, args);
      if (!g) throw invalid('Guru tidak ditemukan atau tidak aktif.', 'guru_id');
      const baru = await jadwalUlang(tx, b, req.auth!.userId);
      await audit(tx, { actorId: req.auth!.userId, action: 'pertemuan_jadwal_ulang', entity: 'jadwal', entityId: b.jadwal_id, meta: { tanggal: b.tanggal, tanggal_baru: b.tanggal_baru, jam: `${b.jam_mulai}-${b.jam_selesai}`, alasan: b.alasan }, ip: req.ip });
      return baru;
    });
    res.status(201).json({ id });
  }));

  /** Mengembalikan pertemuan ke guru asli, atau membatalkan jadwal ulangnya. */
  r.delete('/:jadwal_id/:tanggal', authorize('jadwal', 'update'), h(async (req, res) => {
    const k = kunci.parse(req.params);
    await db.transaction(async (tx) => {
      await cekJadwal(tx, req, k.jadwal_id);
      await kunciPertemuan(tx, k.jadwal_id, k.tanggal);
      const m = await pertemuanDi(tx, k.jadwal_id, k.tanggal);
      const ulang = !!m && await batalJadwalUlang(tx, k.jadwal_id, k.tanggal);
      if (ulang) await audit(tx, { actorId: req.auth!.userId, action: 'pertemuan_batal_jadwal_ulang', entity: 'jadwal', entityId: k.jadwal_id, meta: { tanggal: k.tanggal }, ip: req.ip });
      // absensi lama sudah terisi, jadi pertemuan lamanya memang tidak pernah ditiadakan
      if (ulang && !m.status) return;
      if (!m?.status) throw new AppError(404, 'NOT_FOUND', 'Pertemuan ini tidak sedang digantikan atau ditiadakan.');
      if (m.status === 'diganti' && m.ada_absensi) throw conflict('Absensi sudah diisi atas nama guru pengganti, jadi tidak bisa dikembalikan.');
      await tx.query('SELECT 1 FROM guru WHERE id = $1 FOR UPDATE', [m.guru_id]);
      if ((await guruSibuk(tx, { tanggal: k.tanggal, mulai: m.jam_mulai, selesai: m.jam_selesai, kecuali: k.jadwal_id, denganCuti: true, guruId: m.guru_id })).size)
        throw conflict(`${m.guru} sedang cuti, mengajar kelas lain, atau bertugas di ujian pada jam itu.`);
      await tx.query('DELETE FROM pertemuan WHERE jadwal_id = $1 AND tanggal = $2', [k.jadwal_id, k.tanggal]);
      await audit(tx, { actorId: req.auth!.userId, action: 'pertemuan_kembalikan', entity: 'jadwal', entityId: k.jadwal_id, meta: { tanggal: k.tanggal }, ip: req.ip });
    });
    res.status(204).end();
  }));
  return r;
}
