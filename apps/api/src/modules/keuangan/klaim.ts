import { METODE_LABEL, type MetodeBayar } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { ruteSetujuiSemua } from '../../core/massal';
import { likePattern, offsetOf, paged, pageQuery } from '../../core/paging';
import { authorize } from '../../core/rbac';
import { metodeBayar, tanggalBayar } from '../../core/validators';
import { kunciTagihan, TAGIHAN_SQL } from './service';

const MAX_BUKTI = 2 * 1024 * 1024;
const idSchema = z.string().uuid();
const buktiSchema = z.object({ nama: z.string().trim().min(1).max(120), tipe: z.enum(['image/jpeg', 'image/png', 'application/pdf']), data: z.string().min(10) });

function decodeBukti(b: z.infer<typeof buktiSchema>) {
  const buf = Buffer.from(b.data, 'base64');
  if (buf.length === 0 || buf.length > MAX_BUKTI) throw invalid('Ukuran bukti bayar maksimal 2 MB.', 'bukti');
  const magic = { 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'application/pdf': [0x25, 0x50, 0x44, 0x46] }[b.tipe];
  if (!magic.every((v, i) => buf[i] === v)) throw invalid('Isi file tidak sesuai tipe (JPG, PNG, atau PDF).', 'bukti');
  return buf;
}

const isStaff = (req: Request) => req.auth!.roles.some((r) => r === 'SA' || r === 'Admin' || r === 'Staff');
const staffOnly = (req: Request) => { if (!isStaff(req)) throw forbidden('Hanya staf yang dapat melakukan ini.'); };

/** Konfirmasi pembayaran dari siswa (tunai, QRIS, atau transfer; bukti opsional) -> diverifikasi staf -> baru tercatat sebagai pembayaran. Dipasang di router keuangan (sudah terautentikasi). */
export function klaimRoutes(db: Db, r: Router, loadOne: (req: Request, id: string) => Promise<any>) {
  // siswa mengabarkan pembayaran untuk tagihannya sendiri
  r.post('/tagihan/:id/klaim', authorize('tagihan', 'read'), h(async (req, res) => {
    if (req.scope !== 'own') throw forbidden('Hanya siswa yang dapat mengirim konfirmasi pembayaran. Staf mencatat pembayaran langsung.');
    const t = await loadOne(req, idSchema.parse(req.params.id));
    const b = z.object({
      jumlah: z.coerce.number({ invalid_type_error: 'Harus berupa angka' }).int('Harus bilangan bulat').min(1, 'Harus lebih dari 0').max(10_000_000_000),
      metode: metodeBayar,
      tanggal: tanggalBayar.optional(),
      catatan: z.string().trim().max(300).optional(),
      bukti: buktiSchema.optional(),
    }).parse(req.body);
    if (t.batal) throw conflict('Tagihan sudah dibatalkan.');
    if (!(t.sisa > 0)) throw conflict('Tagihan ini sudah lunas.');
    if (b.jumlah > t.sisa) throw invalid(`Melebihi sisa tagihan (Rp ${Number(t.sisa).toLocaleString('id-ID')}).`, 'jumlah');
    const [pend] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM pembayaran_klaim WHERE tagihan_id = $1 AND status = 'pending'`, [t.id]);
    if (pend!.n > 0) throw conflict('Pembayaran sebelumnya masih diperiksa admin.');
    const buf = b.bukti ? decodeBukti(b.bukti) : null;
    const [row] = await db.query<{ id: string }>(
      `INSERT INTO pembayaran_klaim (tagihan_id, diajukan_oleh, jumlah, metode, tanggal, catatan, bukti_nama, bukti_tipe, bukti_data)
       VALUES ($1,$2,$3,$4,COALESCE($5::date,(now() AT TIME ZONE 'Asia/Jakarta')::date),$6,$7,$8,$9) RETURNING id`,
      [t.id, req.auth!.userId, b.jumlah, b.metode, b.tanggal ?? null, b.catatan || null, b.bukti?.nama ?? null, b.bukti?.tipe ?? null, buf]);
    await audit(db, { actorId: req.auth!.userId, action: 'klaim_bayar_ajukan', entity: 'tagihan', entityId: t.id, meta: { jumlah: b.jumlah, metode: b.metode, bukti: !!buf }, ip: req.ip });
    res.status(201).json({ id: row!.id });
  }));

  const KLAIM_COLS = `k.id, k.tagihan_id, k.jumlah::float8 AS jumlah, k.metode, k.tanggal::text AS tanggal, k.catatan, k.bukti_nama, k.bukti_tipe, k.status,
    k.alasan_tolak, k.created_at, k.diputuskan_at`;

  // riwayat klaim satu tagihan (siswa: miliknya; staf: semua)
  r.get('/tagihan/:id/klaim', authorize('tagihan', 'read'), h(async (req, res) => {
    const t = await loadOne(req, idSchema.parse(req.params.id));
    res.json(await db.query(`SELECT ${KLAIM_COLS} FROM pembayaran_klaim k WHERE k.tagihan_id = $1 ORDER BY k.created_at DESC`, [t.id]));
  }));

  ruteSetujuiSemua(r, '/klaim', {
    izin: [authorize('tagihan', 'update'), (req, _res, next) => { staffOnly(req); next(); }],
    daftar: async () => {
      const rows = await db.query<{ id: string; nama: string; nomor: string; jumlah: number; metode: MetodeBayar; ada_bukti: boolean }>(
        `SELECT k.id, s.nama, t.nomor, k.jumlah::float8 AS jumlah, k.metode, k.bukti_data IS NOT NULL AS ada_bukti
         FROM pembayaran_klaim k JOIN tagihan t ON t.id = k.tagihan_id JOIN siswa s ON s.id = t.siswa_id WHERE k.status = 'pending' ORDER BY k.created_at, k.id`);
      return rows.map((k) => ({ id: k.id, judul: `${k.nama}, Rp ${k.jumlah.toLocaleString('id-ID')}`, ket: `${METODE_LABEL[k.metode]}, ${k.nomor}${k.ada_bukti ? '' : ', tanpa bukti'}`, boleh: true }));
    },
    setujui: (req, id) => putuskan(req, id, { decision: 'approve' }),
  });

  // antrean verifikasi untuk staf
  r.get('/klaim', authorize('tagihan', 'update'), h(async (req, res) => {
    staffOnly(req);
    const pq = pageQuery.parse(req.query);
    const f = z.object({ status: z.enum(['pending', 'disetujui', 'ditolak']).default('pending') }).parse(req.query);
    const args: unknown[] = [f.status];
    let q = '';
    if (pq.q) { args.push(likePattern(pq.q)); q = `AND (t.nomor ILIKE $2 OR t.siswa_nama ILIKE $2 OR t.no_induk ILIKE $2)`; }
    const from = `FROM pembayaran_klaim k JOIN (${TAGIHAN_SQL}) t ON t.id = k.tagihan_id WHERE k.status = $1 ${q}`;
    const [c] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args);
    const items = await db.query(
      `SELECT ${KLAIM_COLS}, t.nomor, t.siswa_nama, t.no_induk, t.deskripsi, t.sisa::float8 AS sisa ${from} ORDER BY k.created_at ASC LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json(paged(items, c!.n, pq));
  }));

  r.get('/klaim/:id/bukti', authorize('tagihan', 'read'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const [row] = await db.query<{ bukti_tipe: string | null; bukti_data: Buffer | null; tagihan_id: string }>('SELECT bukti_tipe, bukti_data, tagihan_id FROM pembayaran_klaim WHERE id = $1', [id]);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Bukti bayar tidak ditemukan.');
    await loadOne(req, row.tagihan_id); // siswa hanya boleh melihat milik tagihannya sendiri (404 bila bukan)
    if (!row.bukti_data) throw new AppError(404, 'NOT_FOUND', 'Pembayaran ini dikirim tanpa bukti.');
    res.set({ 'Content-Type': row.bukti_tipe!, 'Content-Disposition': 'inline; filename="bukti-bayar"', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    res.send(Buffer.from(row.bukti_data));
  }));

  async function putuskan(req: Request, id: string, b: { decision: 'approve' | 'reject'; alasan?: string }) {
    const a = req.auth!;
    if (b.decision === 'reject' && !b.alasan) throw invalid('Alasan penolakan wajib diisi.', 'alasan');
    await db.transaction(async (tx) => {
      const [k] = await tx.query<{ tagihan_id: string; jumlah: number; metode: string; tanggal: string; status: string; ada_bukti: boolean }>(
        `SELECT tagihan_id, jumlah::float8 AS jumlah, metode, tanggal::text AS tanggal, status, bukti_data IS NOT NULL AS ada_bukti FROM pembayaran_klaim WHERE id = $1 FOR UPDATE`, [id]);
      if (!k) throw new AppError(404, 'NOT_FOUND', 'Konfirmasi pembayaran tidak ditemukan.');
      if (k.status !== 'pending') throw conflict('Pembayaran ini sudah diputuskan.');
      if (b.decision === 'reject') {
        await tx.query(`UPDATE pembayaran_klaim SET status = 'ditolak', alasan_tolak = $2, diputuskan_oleh = $3, diputuskan_at = now() WHERE id = $1`, [id, b.alasan, a.userId]);
        await audit(tx, { actorId: a.userId, action: 'klaim_bayar_tolak', entity: 'tagihan', entityId: k.tagihan_id, meta: { alasan: b.alasan }, ip: req.ip });
        return;
      }
      await kunciTagihan(tx, k.tagihan_id);
      const [t] = await tx.query<{ sisa: number; batal: boolean }>(`SELECT t.sisa::float8 AS sisa, t.batal FROM (${TAGIHAN_SQL}) t WHERE t.id = $1`, [k.tagihan_id]);
      if (!t || t.batal) throw conflict('Tagihan sudah dibatalkan.');
      if (k.jumlah > t.sisa) throw conflict(`Jumlah melebihi sisa tagihan (Rp ${t.sisa.toLocaleString('id-ID')}). Tolak atau minta siswa mengajukan ulang.`);
      const [p] = await tx.query<{ id: string }>(
        `INSERT INTO pembayaran (tagihan_id, jumlah, metode, tanggal, catatan, dicatat_oleh) VALUES ($1,$2,$3,$4::date,$5,$6) RETURNING id`,
        [k.tagihan_id, k.jumlah, k.metode, k.tanggal, k.ada_bukti ? 'Dikonfirmasi dari bukti bayar siswa' : 'Dikonfirmasi siswa, tanpa bukti', a.userId]);
      await tx.query(`UPDATE pembayaran_klaim SET status = 'disetujui', diputuskan_oleh = $2, diputuskan_at = now(), pembayaran_id = $3 WHERE id = $1`, [id, a.userId, p!.id]);
      await audit(tx, { actorId: a.userId, action: 'klaim_bayar_setuju', entity: 'tagihan', entityId: k.tagihan_id, meta: { jumlah: k.jumlah }, ip: req.ip });
    });
  }

  r.post('/klaim/:id/decide', authorize('tagihan', 'update'), h(async (req, res) => {
    staffOnly(req);
    await putuskan(req, idSchema.parse(req.params.id), z.object({ decision: z.enum(['approve', 'reject']), alasan: z.string().trim().max(300).optional() }).parse(req.body));
    res.status(204).end();
  }));
}
