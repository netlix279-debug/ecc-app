import { can, canApproveOwn, canCreateRequest, canDecide, dariPayroll, isApprover, KATEGORI_PENGELUARAN, objekPengeluaran, scopesOf, SUMBER_KAS, type ApprovalObject, type KategoriPengeluaran, type SumberKas } from '@ecc/shared';
import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import { buktiSchema, decodeBukti, kirimBukti } from '../../core/bukti';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { ruteSetujuiSemua } from '../../core/massal';
import { likePattern, offsetOf, paged, pageQuery } from '../../core/paging';
import { authorize, type AuthContext } from '../../core/rbac';
import { hariIni, tanggalBayar } from '../../core/validators';
import { angkaDashboard } from '../alert/angka';
import { isiPembelian, sudahDiterima } from '../buku/pembelian';
import { buatPengeluaran, cekLaci, rp } from './service';

const idSchema = z.guid();
const kategori = z.enum(Object.keys(KATEGORI_PENGELUARAN) as [KategoriPengeluaran, ...KategoriPengeluaran[]], { error: 'Pilih jenis pengeluaran' });
const sumber = z.enum(Object.keys(SUMBER_KAS) as [SumberKas, ...SumberKas[]], { error: 'Pilih asal uangnya' });
const nominal = z.number({ error: 'Wajib diisi' }).int('Harus bilangan bulat').min(1, 'Harus lebih dari 0').max(10_000_000_000);
const bulan = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Format bulan YYYY-MM');
const MAKS_LAMPIRAN = 5;
const OBJEK: readonly ApprovalObject[] = ['pengeluaran', 'pengeluaran_besar', 'pengeluaran_gaji'];

const PENGELUARAN_SQL = `SELECT p.id, p.nomor, p.kategori, p.program_id, pr.name AS program, p.keterangan, p.penerima, p.jumlah::float8 AS jumlah, p.sumber, p.periode::text AS periode, p.status, p.alasan,
    p.requested_by, ru.name AS requested_by_name, p.created_at, du.name AS decided_by_name, p.decided_at,
    (SELECT sum(b.jumlah)::float8 FROM pengeluaran_bayar b WHERE b.pengeluaran_id = p.id) AS dibayar,
    (SELECT max(b.tanggal)::text FROM pengeluaran_bayar b WHERE b.pengeluaran_id = p.id AND b.jumlah > 0) AS tanggal_bayar,
    (SELECT count(*)::int FROM pengeluaran_bukti b WHERE b.pengeluaran_id = p.id) AS lampiran, EXISTS (SELECT 1 FROM payroll y WHERE y.pengeluaran_id = p.id) OR EXISTS (SELECT 1 FROM thr y WHERE y.pengeluaran_id = p.id) AS dari_payroll,
    (SELECT x.id FROM pembelian_buku x WHERE x.pengeluaran_id = p.id) AS pembelian_id
  FROM pengeluaran p LEFT JOIN programs pr ON pr.id = p.program_id LEFT JOIN users ru ON ru.id = p.requested_by LEFT JOIN users du ON du.id = p.decided_by`;

/** Pengeluaran `p` yang boleh dilihat akun ini. Yang membayar dari loket juga melihat yang menunggu dibayar dari loket dan yang pernah ia bayar. */
export function batasPengeluaran(a: AuthContext, args: unknown[]): string {
  const s = scopesOf(a.roles, 'pengeluaran', 'read');
  if (s.includes('all')) return 'true';
  const saya = `$${args.push(a.userId)}`;
  const boleh = s.length ? [`p.requested_by = ${saya}`] : [];
  if (s.includes('program')) boleh.push(`p.program_id = ANY($${args.push(a.program_ids)}::int[])`);
  if (can(a.roles, 'bayar_pengeluaran', 'create')) boleh.push(`(p.status = 'approved' AND p.sumber = 'loket')`, `EXISTS (SELECT 1 FROM pengeluaran_bayar b WHERE b.pengeluaran_id = p.id AND b.dicatat_oleh = ${saya})`);
  return boleh.length ? `(${boleh.join(' OR ')})` : 'false';
}

/** Pengeluaran `p` yang boleh diputuskan akun ini, sama aturannya dengan `canDecide`. */
function bisaDiputuskan(a: AuthContext, batas: number, args: unknown[]): string {
  const b = `$${args.push(batas)}::bigint`, saya = `$${args.push(a.userId)}::uuid`;
  const syarat: Partial<Record<ApprovalObject, string>> = { pengeluaran: `p.kategori NOT IN ('gaji','thr') AND p.jumlah < ${b}`, pengeluaran_besar: `p.kategori NOT IN ('gaji','thr') AND p.jumlah >= ${b}`, pengeluaran_gaji: `p.kategori IN ('gaji','thr')` };
  const boleh = OBJEK.filter((o) => isApprover(a.roles, o)).map((o) => `(${syarat[o]}${canApproveOwn(a.roles, o) ? '' : ` AND p.requested_by IS DISTINCT FROM ${saya}`})`);
  // kedua parameter selalu dipakai, supaya jumlahnya tetap sama walau tidak ada yang boleh
  return `(${boleh.join(' OR ') || 'false'}) AND ${b} IS NOT NULL AND ${saya} IS NOT NULL`;
}
export async function antreanPengeluaran(db: Db, a: AuthContext) {
  const n = async (sql: string, args: unknown[] = []) => (await db.query<{ n: number }>(sql, args))[0]!.n;
  const putus: unknown[] = [];
  const bayar = can(a.roles, 'bayar_pengeluaran', 'create');
  return {
    pengeluaran: OBJEK.some((o) => isApprover(a.roles, o)) ? await n(`SELECT count(*)::int AS n FROM pengeluaran p WHERE p.status = 'pending' AND ${bisaDiputuskan(a, (await angkaDashboard(db)).pengeluaran_besar, putus)}`, putus) : 0,
    bayar_pengeluaran: bayar ? await n(`SELECT count(*)::int AS n FROM pengeluaran WHERE status = 'approved' ${bayar === 'all' ? '' : `AND sumber = 'loket'`}`) : 0,
  };
}

interface Baris { id: string; nomor: string; kategori: string; keterangan: string; jumlah: number; sumber: SumberKas; status: string; requested_by: string | null; dibayar: number | null; dari_payroll: boolean; pembelian_id: string | null }

/** Pengeluaran: diajukan, disetujui sekali, lalu dibayar. Yang sudah diajukan tidak bisa diubah; batalkan lalu ajukan lagi. */
export function pengeluaranRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));
  const actorOf = (req: Request) => req.auth!;
  const putusan = (a: AuthContext, x: Pick<Baris, 'kategori' | 'jumlah' | 'requested_by'>, batas: number) => canDecide({ id: a.userId, roles: a.roles }, objekPengeluaran(x.kategori, x.jumlah, batas), x.requested_by ?? '');
  const bolehBayar = (a: AuthContext, s: string) => { const c = can(a.roles, 'bayar_pengeluaran', 'create'); return c === 'all' || (c !== null && s === 'loket'); };

  function untukPembaca<T extends Baris>(x: T, a: AuthContext, batas: number) {
    const milik = x.requested_by === a.userId, putus = putusan(a, x, batas).allowed;
    return {
      ...x, milik, besar: objekPengeluaran(x.kategori, x.jumlah, batas) === 'pengeluaran_besar',
      boleh_putus: x.status === 'pending' && putus, boleh_bayar: x.status === 'approved' && bolehBayar(a, x.sumber),
      boleh_batal: !x.dari_payroll && ((['pending', 'approved'].includes(x.status) && milik) || (x.status === 'approved' && putus)),
      boleh_lampir: !dariPayroll(x.kategori) && ['pending', 'approved', 'paid'].includes(x.status) && (milik || bolehBayar(a, x.sumber)),
    };
  }
  async function muatSatu(d: Db, a: AuthContext, id: string) {
    const args: unknown[] = [id];
    const [x] = await d.query<Baris>(`${PENGELUARAN_SQL} WHERE p.id = $1 AND ${batasPengeluaran(a, args)}`, args);
    if (!x) throw new AppError(404, 'NOT_FOUND', 'Pengeluaran tidak ditemukan.');
    return x;
  }
  /** Mengunci barisnya, supaya klik ganda atau dua orang bersamaan tidak memproses dua kali. */
  async function kunci(tx: Db, a: AuthContext, id: string) {
    await tx.query('SELECT 1 FROM pengeluaran WHERE id = $1 FOR UPDATE', [id]);
    return muatSatu(tx, a, id);
  }

  r.get('/', authorize('pengeluaran', 'read'), h(async (req, res) => {
    const a = actorOf(req), pq = pageQuery.parse(req.query);
    const f = z.object({ status: z.enum(['pending', 'approved', 'paid', 'rejected', 'cancelled']).optional(), kategori: kategori.optional(), bulan: bulan.optional() }).parse(req.query);
    const args: unknown[] = [];
    const w = [batasPengeluaran(a, args)];
    if (f.status) w.push(`p.status = $${args.push(f.status)}`);
    if (f.kategori) w.push(`p.kategori = $${args.push(f.kategori)}`);
    if (f.bulan) w.push(`to_char(p.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') = $${args.push(f.bulan)}`);
    if (pq.q) { const q = `$${args.push(likePattern(pq.q))}`; w.push(`(p.nomor ILIKE ${q} OR p.keterangan ILIKE ${q} OR p.penerima ILIKE ${q})`); }
    const [c] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM pengeluaran p WHERE ${w.join(' AND ')}`, args);
    const items = await db.query<Baris>(
      `${PENGELUARAN_SQL} WHERE ${w.join(' AND ')} ORDER BY CASE p.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, p.created_at DESC, p.nomor DESC LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    const batas = (await angkaDashboard(db)).pengeluaran_besar;
    res.json({
      ...paged(items.map((x) => untukPembaca(x, a, batas)), c!.n, pq), batas,
      canCreate: !!can(a.roles, 'pengeluaran', 'create'), canRingkas: !!can(a.roles, 'dashboard_keuangan', 'read'),
      wajib_program: can(a.roles, 'pengeluaran', 'create') === 'program',
    });
  }));

  /** Uang keluar satu bulan. Hanya untuk yang boleh melihat keuangan secara keseluruhan. */
  r.get('/ringkas', authorize('dashboard_keuangan', 'read'), h(async (req, res) => {
    const b = z.object({ bulan: bulan.default(() => hariIni().slice(0, 7)) }).parse(req.query).bulan;
    const [per_kategori, [tunggu]] = await Promise.all([
      db.query<{ kategori: string; total: number }>(
        `SELECT p.kategori, sum(b.jumlah)::float8 AS total FROM pengeluaran_bayar b JOIN pengeluaran p ON p.id = b.pengeluaran_id WHERE to_char(b.tanggal_buku, 'YYYY-MM') = $1 GROUP BY 1 HAVING sum(b.jumlah) <> 0 ORDER BY 2 DESC`, [b]),
      db.query<{ n: number; total: number }>(`SELECT count(*)::int AS n, COALESCE(sum(jumlah), 0)::float8 AS total FROM pengeluaran WHERE status = 'approved'`),
    ]);
    res.json({ bulan: b, total: per_kategori.reduce((n, x) => n + x.total, 0), per_kategori, belum_dibayar: tunggu });
  }));

  const penyetuju: RequestHandler = (req, _res, next) => next(OBJEK.some((o) => isApprover(actorOf(req).roles, o)) ? undefined : forbidden('Pengeluaran disetujui HR & Keuangan, Principal, Admin, atau SA.'));
  async function putuskan(req: Request, id: string, b: { decision: 'approve' | 'reject'; reason?: string }) {
    const a = actorOf(req);
    if (b.decision === 'reject' && !b.reason) throw invalid('Alasan penolakan wajib diisi.', 'reason');
    await db.transaction(async (tx) => {
      const x = await kunci(tx, a, id);
      if (x.status !== 'pending') throw conflict('Pengeluaran ini sudah diproses.');
      const batas = (await angkaDashboard(tx)).pengeluaran_besar;
      const chk = putusan(a, x, batas);
      if (!chk.allowed) throw forbidden(chk.reason === 'SELF_APPROVAL' ? 'Anda tidak boleh menyetujui pengajuan sendiri.' : dariPayroll(x.kategori) ? 'Gaji dan THR disetujui Principal atau SA.' : `Pengeluaran mulai ${rp(batas)} disetujui Principal, Admin, atau SA.`);
      await tx.query('UPDATE pengeluaran SET status = $2, alasan = $3, decided_by = $4, decided_at = now() WHERE id = $1', [id, b.decision === 'approve' ? 'approved' : 'rejected', b.reason || null, a.userId]);
      await audit(tx, { actorId: a.userId, action: `pengeluaran_${b.decision}`, entity: 'pengeluaran', entityId: id, meta: { nomor: x.nomor, jumlah: x.jumlah, alasan: b.reason }, ip: req.ip });
    });
  }
  ruteSetujuiSemua(r, '', {
    izin: [penyetuju],
    daftar: async (req) => {
      const a = actorOf(req), batas = (await angkaDashboard(db)).pengeluaran_besar, args: unknown[] = [];
      const rows = await db.query<Baris>(`${PENGELUARAN_SQL} WHERE p.status = 'pending' AND ${batasPengeluaran(a, args)} ORDER BY p.created_at, p.id`, args);
      return rows.map((x) => ({ id: x.id, judul: x.keterangan, ket: `${rp(x.jumlah)}, ${KATEGORI_PENGELUARAN[x.kategori as KategoriPengeluaran]}`, boleh: putusan(a, x, batas).allowed }));
    },
    setujui: (req, id) => putuskan(req, id, { decision: 'approve' }),
  });

  r.post('/', authorize('pengeluaran', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    const b = z.object({
      kategori, jumlah: nominal, sumber, keterangan: z.string().trim().max(200).default(''), penerima: z.string().trim().max(100).optional(),
      program_id: z.number().int().positive().nullable().optional(),
    }).parse(req.body);
    // totalnya dibuat otomatis begitu Payroll disetujui, supaya gaji tidak tercatat dua kali
    if (dariPayroll(b.kategori)) throw invalid('Gaji dan THR masuk ke sini otomatis setelah disetujui di Payroll.', 'kategori');
    if (b.kategori === 'buku') throw invalid('Pembelian buku diajukan di menu Buku, tab Pembelian, supaya stoknya ikut bertambah.', 'kategori');
    if (b.keterangan.length < 3) throw invalid('Minimal 3 karakter', 'keterangan');
    if (req.scope === 'program' && !(b.program_id && a.program_ids.includes(b.program_id))) throw invalid('Pilih program yang Anda pegang', 'program_id');
    if (b.program_id && !(await db.query('SELECT 1 FROM programs WHERE id = $1', [b.program_id])).length) throw invalid('Program tidak ditemukan.', 'program_id');
    const id = await db.transaction((tx) => buatPengeluaran(tx, { ...b, program_id: b.program_id ?? null, penerima: b.penerima || null }, a.userId, req.ip));
    res.status(201).json({ id });
  }));

  r.get('/:id', authorize('pengeluaran', 'read'), h(async (req, res) => {
    const a = actorOf(req), x = await muatSatu(db, a, idSchema.parse(req.params.id));
    const [bayar, bukti] = await Promise.all([
      db.query(`SELECT b.id, b.jumlah::float8 AS jumlah, b.sumber, b.tanggal::text AS tanggal, b.tanggal_buku::text AS tanggal_buku, b.catatan, u.name AS dicatat_oleh, k.jenis AS jenis_koreksi,
          EXISTS (SELECT 1 FROM pengeluaran_bayar y JOIN koreksi_kas ky ON ky.id = y.koreksi_id WHERE y.membalik = b.id AND ky.jenis = 'salah_catat')
            OR (b.jumlah < 0 AND EXISTS (SELECT 1 FROM koreksi_kas kx WHERE kx.pengeluaran_bayar_id = b.id AND kx.jenis = 'salah_catat' AND kx.status = 'approved')) AS dibatalkan,
          EXISTS (SELECT 1 FROM koreksi_kas kt WHERE kt.pengeluaran_bayar_id = b.id AND kt.status = 'pending') AS menunggu_koreksi,
          b.jumlah > 0 AND EXISTS (SELECT 1 FROM pengeluaran_bayar pa WHERE pa.id = k.pengeluaran_bayar_id AND pa.jumlah < 0) AS pemulihan
        FROM pengeluaran_bayar b LEFT JOIN users u ON u.id = b.dicatat_oleh LEFT JOIN koreksi_kas k ON k.id = b.koreksi_id WHERE b.pengeluaran_id = $1 ORDER BY b.created_at, b.id`, [x.id]),
      db.query('SELECT b.id, b.nama, b.tipe, u.name AS oleh, b.created_at FROM pengeluaran_bukti b LEFT JOIN users u ON u.id = b.diunggah_oleh WHERE b.pengeluaran_id = $1 ORDER BY b.created_at', [x.id]),
    ]);
    res.json({ ...untukPembaca(x, a, (await angkaDashboard(db)).pengeluaran_besar), bayar, bukti, pembelian: x.pembelian_id ? await isiPembelian(db, a, x.pembelian_id) : null, boleh_koreksi: a.roles.includes('SA') || canCreateRequest(a.roles, 'koreksi_kas') });
  }));

  r.post('/:id/decide', penyetuju, h(async (req, res) => {
    await putuskan(req, idSchema.parse(req.params.id), z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(300).optional() }).parse(req.body));
    res.status(204).end();
  }));

  /** Dibatalkan pengajunya sebelum dibayar, atau oleh penyetujunya setelah disetujui (dengan alasan). */
  r.post('/:id/cancel', authorize('pengeluaran', 'read'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    const b = z.object({ alasan: z.string().trim().max(300).optional() }).parse(req.body ?? {});
    await db.transaction(async (tx) => {
      const x = await kunci(tx, a, id);
      if (!['pending', 'approved'].includes(x.status)) throw conflict('Pengeluaran ini sudah tidak bisa dibatalkan.');
      if (x.dari_payroll) throw conflict('Pengeluaran ini berasal dari Payroll yang sudah disetujui, jadi tidak bisa dibatalkan di sini.');
      if (x.pembelian_id && await sudahDiterima(tx, x.pembelian_id)) throw conflict('Bukunya sudah datang dan masuk stok, jadi pembelian ini tidak bisa dibatalkan.');
      if (!untukPembaca(x, a, (await angkaDashboard(tx)).pengeluaran_besar).boleh_batal) throw forbidden('Pengeluaran ini hanya bisa dibatalkan oleh pengajunya.');
      if (x.requested_by !== a.userId && !b.alasan) throw invalid('Alasan wajib diisi.', 'alasan');
      await tx.query(`UPDATE pengeluaran SET status = 'cancelled', alasan = $2 WHERE id = $1`, [id, b.alasan || null]);
      await audit(tx, { actorId: a.userId, action: 'pengeluaran_batal', entity: 'pengeluaran', entityId: id, meta: { nomor: x.nomor, alasan: b.alasan }, ip: req.ip });
    });
    res.status(204).end();
  }));

  /** Mencatat uang yang benar-benar keluar, paling banyak sebesar yang disetujui. */
  r.post('/:id/bayar', authorize('bayar_pengeluaran', 'create'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    const b = z.object({ jumlah: nominal, sumber: sumber.optional(), tanggal: tanggalBayar.default(hariIni), catatan: z.string().trim().max(300).optional() }).parse(req.body);
    const buku = await db.transaction(async (tx) => {
      const x = await kunci(tx, a, id);
      if (x.status === 'paid') throw conflict('Pengeluaran ini sudah dibayar.');
      if (x.status !== 'approved') throw conflict('Pengeluaran ini belum disetujui.');
      const dari = b.sumber ?? x.sumber;
      if (!bolehBayar(a, dari) || !bolehBayar(a, x.sumber)) throw forbidden('Front Office hanya membayar dari kas loket.');
      if (dariPayroll(x.kategori) && dari === 'loket') throw invalid('Gaji dan THR tidak dibayar dari kas loket.', 'sumber');
      const sisa = x.jumlah - (x.dibayar ?? 0);
      if (dariPayroll(x.kategori) && b.jumlah !== sisa) throw invalid(`Gaji dan THR dibayar sekaligus, jadi jumlahnya harus ${rp(sisa)}.`, 'jumlah');
      if (b.jumlah > sisa) throw invalid(`Melebihi yang disetujui (${rp(sisa)}). Ajukan pengeluaran baru untuk kekurangannya.`, 'jumlah');
      if (dari === 'loket') await cekLaci(tx, b.jumlah);
      const [p] = await tx.query<{ buku: string }>(
        'INSERT INTO pengeluaran_bayar (pengeluaran_id, jumlah, sumber, tanggal, catatan, dicatat_oleh) VALUES ($1,$2,$3,$4,$5,$6) RETURNING tanggal_buku::text AS buku', [id, b.jumlah, dari, b.tanggal, b.catatan || null, a.userId]);
      await tx.query(`UPDATE pengeluaran SET status = 'paid' WHERE id = $1`, [id]);
      await audit(tx, { actorId: a.userId, action: 'pengeluaran_bayar', entity: 'pengeluaran', entityId: id, meta: { nomor: x.nomor, jumlah: b.jumlah, sumber: dari, tanggal: b.tanggal }, ip: req.ip });
      return p!.buku;
    });
    res.status(201).json({ tanggal: b.tanggal, tanggal_buku: buku });
  }));

  r.post('/:id/bukti', authorize('pengeluaran', 'read'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    const { bukti: b } = z.object({ bukti: buktiSchema }).parse(req.body);
    const buf = decodeBukti(b);
    await db.transaction(async (tx) => {
      const x = await kunci(tx, a, id);
      if (!untukPembaca(x, a, 1).boleh_lampir) throw forbidden(dariPayroll(x.kategori) ? 'Gaji dan THR tidak memakai lampiran, supaya gaji perorangan tidak terbuka di sini.' : 'Lampiran tidak bisa ditambahkan di sini.');
      const [c] = await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM pengeluaran_bukti WHERE pengeluaran_id = $1', [id]);
      if (c!.n >= MAKS_LAMPIRAN) throw conflict(`Maksimal ${MAKS_LAMPIRAN} lampiran.`);
      await tx.query('INSERT INTO pengeluaran_bukti (pengeluaran_id, nama, tipe, data, diunggah_oleh) VALUES ($1,$2,$3,$4,$5)', [id, b.nama, b.tipe, buf, a.userId]);
      await audit(tx, { actorId: a.userId, action: 'pengeluaran_lampiran', entity: 'pengeluaran', entityId: id, meta: { nama: b.nama }, ip: req.ip });
    });
    res.status(201).json({ ok: true });
  }));

  r.get('/:id/bukti/:bid', authorize('pengeluaran', 'read'), h(async (req, res) => {
    const x = await muatSatu(db, actorOf(req), idSchema.parse(req.params.id));
    const [b] = await db.query<{ tipe: string; data: Buffer }>('SELECT tipe, data FROM pengeluaran_bukti WHERE id = $1 AND pengeluaran_id = $2', [idSchema.parse(req.params.bid), x.id]);
    if (!b) throw new AppError(404, 'NOT_FOUND', 'Lampiran tidak ditemukan.');
    kirimBukti(res, b.tipe, b.data);
  }));
  return r;
}
