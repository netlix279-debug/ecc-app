import { JENJANG_SEKOLAH, kunciSekolah } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { likePattern, offsetOf, paged, pageQuery } from '../../core/paging';
import { authorize } from '../../core/rbac';
import { tahuJumlahSiswa } from '../../core/scope';
import { parseSebagian } from '../../core/validators';
import { gantiNama } from './service';

const idSchema = z.guid();
const actorOf = (req: Request) => req.auth!;
const isian = z.object({
  nama: z.string().trim().max(120).refine((x) => kunciSekolah(x).replace(/[^a-z]/g, '').length >= 3, 'Tulis nama lengkap sekolahnya'),
  jenjang: z.enum(JENJANG_SEKOLAH),
  aktif: z.boolean().default(true),
}).strict();

/** Daftar sekolah untuk formulir pendaftaran, dan perapian nama yang diketik sendiri oleh pendaftar. Berlaku langsung tanpa persetujuan. */
export function sekolahRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));
  const catat = (tx: Db, req: Request, action: string, id: string, meta: Record<string, unknown>) =>
    audit(tx, { actorId: actorOf(req).userId, action, entity: 'sekolah', entityId: id, meta, ip: req.ip });
  async function cekKembar(tx: Db, nama: string, kecuali: string | null) {
    const [s] = await tx.query<{ nama: string }>('SELECT nama FROM sekolah WHERE sekolah_kunci(nama) = sekolah_kunci($1) AND ($2::uuid IS NULL OR id <> $2)', [nama, kecuali]);
    if (s) throw conflict(`${s.nama} sudah ada di daftar.`, 'nama');
  }
  /** Perubahan daftar dikerjakan bergantian supaya nama yang sama tidak masuk dua kali. */
  const ubah = <T>(fn: (tx: Db) => Promise<T>) => db.transaction(async (tx) => { await tx.query('LOCK TABLE sekolah IN SHARE ROW EXCLUSIVE MODE'); return fn(tx); });

  r.get('/', authorize('sekolah', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const jenjang = z.enum(JENJANG_SEKOLAH).optional().parse(req.query.jenjang || undefined);
    const args: unknown[] = [];
    const w = ['true'];
    if (pq.q) { const a = args.push(likePattern(pq.q)), b = args.push(likePattern(kunciSekolah(pq.q))); w.push(`(d.nama ILIKE $${a} OR sekolah_kunci(d.nama) LIKE $${b})`); }
    if (jenjang) w.push(`d.jenjang = $${args.push(jenjang)}`);
    const from = `FROM sekolah d WHERE ${w.join(' AND ')}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args) as [{ n: number }];
    // banyaknya siswa hanya untuk peran yang memang menerima rekap siswa
    const jumlah = tahuJumlahSiswa(actorOf(req)) ? `, (SELECT count(*)::int FROM siswa s WHERE s.status = 'active' AND s.sekolah = d.nama) AS siswa` : '';
    const items = await db.query(`SELECT d.id, d.nama, d.jenjang, d.aktif${jumlah} ${from} ORDER BY array_position($${args.push([...JENJANG_SEKOLAH])}::text[], d.jenjang), d.nama LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json(paged(items, n, pq));
  }));

  /** Semua sekolah untuk pilihan "gabungkan ke". */
  r.get('/pilihan', authorize('sekolah', 'read'), h(async (_req, res) => {
    res.json({ items: await db.query('SELECT id, nama, jenjang FROM sekolah ORDER BY nama') });
  }));

  /** Nama yang diketik sendiri dan belum ada di daftar, dengan kelasnya sebagai petunjuk jenjang. */
  r.get('/luar-daftar', authorize('sekolah', 'update'), h(async (_req, res) => {
    const items = await db.query(
      `SELECT min(x.sekolah) AS nama, min(x.kelas_sekolah) AS kelas
         FROM (SELECT sekolah, kelas_sekolah FROM siswa UNION ALL SELECT sekolah, kelas_sekolah FROM registrasi WHERE status IN ('pending','needs_revision')) x
        WHERE sekolah_kunci(x.sekolah) <> '' AND NOT EXISTS (SELECT 1 FROM sekolah d WHERE sekolah_kunci(d.nama) = sekolah_kunci(x.sekolah))
        GROUP BY sekolah_kunci(x.sekolah) ORDER BY 1 LIMIT 200`);
    res.json({ items });
  }));

  /** `dari` = nama yang diketik pendaftar; ejaannya di data siswa ikut diganti. */
  r.post('/', authorize('sekolah', 'create'), h(async (req, res) => {
    const { dari, ...d } = isian.extend({ dari: z.string().trim().min(1).max(120).optional() }).parse(req.body);
    const id = await ubah(async (tx) => {
      await cekKembar(tx, d.nama, null);
      const [row] = await tx.query<{ id: string }>('INSERT INTO sekolah (nama, jenjang, aktif) VALUES ($1,$2,$3) RETURNING id', [d.nama, d.jenjang, d.aktif]);
      if (dari && (await tx.query('SELECT 1 FROM sekolah WHERE sekolah_kunci(nama) = sekolah_kunci($1) AND id <> $2', [dari, row!.id])).length) throw conflict(`${dari} sudah ada di daftar.`);
      await gantiNama(tx, d.nama, d.nama);
      if (dari) await gantiNama(tx, dari, d.nama);
      await catat(tx, req, 'sekolah_create', row!.id, { nama: d.nama, ...(dari && dari !== d.nama ? { dari } : {}) });
      return row!.id;
    });
    res.status(201).json({ id });
  }));

  r.post('/gabung', authorize('sekolah', 'update'), h(async (req, res) => {
    const b = z.object({ dari: z.string().trim().min(1).max(120), ke: idSchema }).parse(req.body);
    await ubah(async (tx) => {
      const [ke] = await tx.query<{ nama: string }>('SELECT nama FROM sekolah WHERE id = $1', [b.ke]);
      if (!ke) throw new AppError(404, 'NOT_FOUND', 'Sekolah tidak ditemukan.');
      if (kunciSekolah(b.dari) === kunciSekolah(ke.nama)) throw invalid('Pilih sekolah yang berbeda.', 'ke');
      await gantiNama(tx, b.dari, ke.nama);
      await tx.query('DELETE FROM sekolah WHERE sekolah_kunci(nama) = sekolah_kunci($1)', [b.dari]);
      await catat(tx, req, 'sekolah_gabung', b.ke, { dari: b.dari, ke: ke.nama });
    });
    res.status(204).end();
  }));

  r.patch('/:id', authorize('sekolah', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const d = parseSebagian(isian, req.body);
    const cols = Object.keys(d) as (keyof typeof d)[];
    if (!cols.length) throw new AppError(400, 'VALIDATION', 'Tidak ada perubahan.');
    await ubah(async (tx) => {
      const [lama] = await tx.query<{ nama: string }>('SELECT nama FROM sekolah WHERE id = $1', [id]);
      if (!lama) throw new AppError(404, 'NOT_FOUND', 'Sekolah tidak ditemukan.');
      if (d.nama) await cekKembar(tx, d.nama, id);
      await tx.query(`UPDATE sekolah SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...cols.map((c) => d[c])]);
      if (d.nama && d.nama !== lama.nama) { await gantiNama(tx, lama.nama, d.nama); await gantiNama(tx, d.nama, d.nama); }
      await catat(tx, req, 'sekolah_update', id, { fields: cols, nama: d.nama ?? lama.nama });
    });
    res.status(204).end();
  }));
  return r;
}
