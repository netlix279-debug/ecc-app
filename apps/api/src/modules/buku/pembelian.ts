import { can, scopesOf, SUMBER_KAS, type SumberKas } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { likePattern, offsetOf, paged, pageQuery } from '../../core/paging';
import { authorize, type AuthContext } from '../../core/rbac';
import { batas, bolehProgram } from '../../core/scope';
import { hariIni, tanggalId } from '../../core/validators';
import { buatPengeluaran } from '../kas/service';

const idSchema = z.guid();
const qty = z.number({ error: 'Isi jumlahnya' }).int('Harus bilangan bulat').min(1, 'Minimal 1').max(10_000, 'Maksimal 10.000');
const tanpaDobel = (x: { buku_id: string }[]) => new Set(x.map((i) => i.buku_id)).size === x.length;

/** Harga beli hanya untuk yang mengisi harga buku atau melihat keuangan; Staff dan Front Office menerima bukunya saja. */
const lihatHarga = (a: AuthContext) => !!can(a.roles, 'harga_buku', 'update') || !!can(a.roles, 'dashboard_keuangan', 'read');

/** Buku yang datang untuk pembelian `x`, tanpa penerimaan yang dibatalkan. */
const DITERIMA = (buku = '') => `(SELECT COALESCE(sum(k.qty), 0)::int FROM penerimaan_buku_item k JOIN penerimaan_buku t ON t.id = k.penerimaan_id WHERE t.pembelian_id = x.id AND t.dibatalkan_at IS NULL ${buku})`;
const BELI_SQL = `SELECT y.*, CASE WHEN y.uang = 'pending' THEN 'menunggu' WHEN y.uang = 'rejected' THEN 'ditolak' WHEN y.uang = 'cancelled' THEN 'batal'
      WHEN y.diterima >= y.dipesan THEN 'diterima' WHEN y.ditutup_at IS NOT NULL THEN 'ditutup' WHEN y.diterima > 0 THEN 'sebagian' ELSE 'dipesan' END AS status
  FROM (SELECT x.id, x.pengeluaran_id, x.biaya_lain::float8 AS biaya_lain, x.catatan, x.ditutup_alasan, x.ditutup_at, ud.name AS ditutup_oleh_nama, p.nomor, p.program_id, pr.name AS program, p.penerima AS pemasok, p.jumlah::float8 AS jumlah, p.sumber, p.status AS uang,
      p.alasan, p.requested_by, ru.name AS requested_by_name, p.created_at, (SELECT sum(i.qty)::int FROM pembelian_buku_item i WHERE i.pembelian_id = x.id) AS dipesan, ${DITERIMA()} AS diterima,
      (SELECT string_agg(b.judul, ', ' ORDER BY b.judul) FROM pembelian_buku_item i JOIN buku b ON b.id = i.buku_id WHERE i.pembelian_id = x.id) AS judul
    FROM pembelian_buku x JOIN pengeluaran p ON p.id = x.pengeluaran_id JOIN programs pr ON pr.id = p.program_id LEFT JOIN users ru ON ru.id = p.requested_by LEFT JOIN users ud ON ud.id = x.ditutup_oleh) y`;
const STATUS = ['menunggu', 'dipesan', 'sebagian', 'diterima', 'ditutup', 'ditolak', 'batal'] as const;

interface Beli { id: string; pengeluaran_id: string; program_id: number; status: (typeof STATUS)[number]; uang: string; jumlah: number; biaya_lain: number; requested_by: string | null; diterima: number; dipesan: number; nomor: string }

export const sudahDiterima = async (db: Db, id: string) => (await db.query(`SELECT 1 FROM penerimaan_buku WHERE pembelian_id = $1 AND dibatalkan_at IS NULL LIMIT 1`, [id])).length > 0;

/** Buku yang dipesan, juga ditampilkan di rincian Pengeluaran supaya penyetuju tahu apa yang dibeli. */
export async function isiPembelian(db: Db, a: AuthContext, id: string) {
  const items = await db.query<{ buku_id: string; judul: string; level: string | null; qty: number; harga: number; diterima: number }>(
    `SELECT i.buku_id, b.judul, l.nama AS level, i.qty, i.harga::float8 AS harga, ${DITERIMA('AND k.buku_id = i.buku_id')} AS diterima
       FROM pembelian_buku x JOIN pembelian_buku_item i ON i.pembelian_id = x.id JOIN buku b ON b.id = i.buku_id LEFT JOIN levels l ON l.id = b.level_id WHERE x.id = $1 ORDER BY l.urutan NULLS LAST, b.judul`, [id]);
  const [x] = await db.query<{ biaya_lain: number; ditutup: boolean }>('SELECT biaya_lain::float8 AS biaya_lain, ditutup_at IS NOT NULL AS ditutup FROM pembelian_buku WHERE id = $1', [id]);
  return lihatHarga(a) ? { items, ditutup: x!.ditutup, biaya_lain: x!.biaya_lain } : { ditutup: x!.ditutup, items: items.map(({ harga: _, ...i }) => i) };
}

/** Pembelian buku: diajukan bersama uangnya sebagai pengeluaran, disetujui sekali di sana, lalu stok bertambah saat bukunya datang. */
export function pembelianRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));
  const actorOf = (req: Request) => req.auth!;

  function untukPembaca(a: AuthContext, x: Beli) {
    const urus = bolehProgram(a, 'pembelian_buku', 'create', x.program_id), jalan = x.status === 'dipesan' || x.status === 'sebagian';
    const { jumlah, biaya_lain, ...aman } = x;
    return {
      ...aman, ...(lihatHarga(a) ? { jumlah, biaya_lain } : {}), milik: x.requested_by === a.userId,
      boleh_terima: jalan && bolehProgram(a, 'pembelian_buku', 'update', x.program_id),
      boleh_batal: ['pending', 'approved'].includes(x.uang) && x.requested_by === a.userId && !x.diterima,
      // yang belum dibayar dan belum datang cukup dibatalkan
      boleh_tutup: urus && jalan && (x.uang === 'paid' || x.diterima > 0), boleh_batal_terima: urus && x.status !== 'ditutup',
    };
  }
  async function muat(d: Db, a: AuthContext, id: string, kunci = false): Promise<Beli> {
    if (kunci) {
      // pembelian dulu, lalu pengeluarannya, supaya tidak bertabrakan dengan pembatalan di menu Pengeluaran
      await d.query('SELECT 1 FROM pembelian_buku WHERE id = $1 FOR UPDATE', [id]);
      await d.query('SELECT 1 FROM pengeluaran WHERE id = (SELECT pengeluaran_id FROM pembelian_buku WHERE id = $1) FOR SHARE', [id]);
    }
    const args: unknown[] = [id];
    const b = batas(a, scopesOf(a.roles, 'pembelian_buku', 'read'), args, { program: 'y.program_id' });
    const [x] = await d.query<Beli>(`${BELI_SQL} WHERE y.id = $1 ${b ? `AND ${b}` : ''}`, args);
    if (!x) throw new AppError(404, 'NOT_FOUND', 'Pembelian tidak ditemukan.');
    return x;
  }

  r.get('/', authorize('pembelian_buku', 'read'), h(async (req, res) => {
    const a = actorOf(req), pq = pageQuery.parse(req.query);
    const f = z.object({ status: z.enum(STATUS).optional() }).parse(req.query);
    const args: unknown[] = [], w = ['true'];
    const b = batas(a, scopesOf(a.roles, 'pembelian_buku', 'read'), args, { program: 'y.program_id' });
    if (b) w.push(b);
    if (pq.q) { const q = `$${args.push(likePattern(pq.q))}`; w.push(`(y.nomor ILIKE ${q} OR y.pemasok ILIKE ${q} OR y.judul ILIKE ${q})`); }
    const dari = `FROM (${BELI_SQL}) y WHERE ${w.join(' AND ')} ${f.status ? `AND y.status = $${args.push(f.status)}` : ''}`;
    const [c] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${dari}`, args);
    const items = await db.query<Beli>(`SELECT y.* ${dari} ORDER BY CASE WHEN y.status IN ('menunggu','dipesan','sebagian') THEN 0 ELSE 1 END, y.created_at DESC, y.nomor DESC LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json({ ...paged(items.map((x) => untukPembaca(a, x)), c!.n, pq), canCreate: !!can(a.roles, 'pembelian_buku', 'create') });
  }));

  /** Buku yang bisa dipesan, yang stoknya paling sedikit di atas. */
  r.get('/pilihan', authorize('pembelian_buku', 'create'), h(async (req, res) => {
    const args: unknown[] = [];
    const b = batas(actorOf(req), scopesOf(actorOf(req).roles, 'pembelian_buku', 'create'), args, { program: 'b.program_id' });
    res.json({ items: await db.query(`SELECT b.id, b.judul, b.penerbit, b.program_id, l.nama AS level, b.stok, b.harga_beli::float8 AS harga_beli FROM buku b LEFT JOIN levels l ON l.id = b.level_id
      WHERE b.status = 'approved' AND b.program_id IS NOT NULL ${b ? `AND ${b}` : ''} ORDER BY b.stok, l.urutan NULLS LAST, b.judul`, args) });
  }));

  r.post('/', authorize('pembelian_buku', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    const b = z.object({
      program_id: z.number({ error: 'Pilih program' }).int().positive(), pemasok: z.string({ error: 'Wajib diisi' }).trim().min(2, 'Minimal 2 karakter').max(100),
      sumber: z.enum(Object.keys(SUMBER_KAS) as [SumberKas, ...SumberKas[]], { error: 'Pilih asal uangnya' }), catatan: z.string().trim().max(300).optional(),
      biaya_lain: z.number().int().min(0, 'Minimal 0').max(100_000_000).default(0),
      items: z.array(z.object({ buku_id: idSchema, qty, harga: z.number({ error: 'Isi harganya' }).int().min(0, 'Minimal 0').max(10_000_000) })).min(1, 'Pilih minimal satu buku').max(100).refine(tanpaDobel, 'Buku yang sama cukup satu baris'),
    }).parse(req.body);
    if (!bolehProgram(a, 'pembelian_buku', 'create', b.program_id)) throw invalid('Pilih program yang Anda pegang', 'program_id');
    const jumlah = b.items.reduce((n, i) => n + i.qty * i.harga, b.biaya_lain);
    if (jumlah < 1) throw invalid('Totalnya harus lebih dari 0', 'items');
    if (jumlah > 10_000_000_000) throw invalid('Totalnya terlalu besar', 'items');
    const id = await db.transaction(async (tx) => {
      const ada = await tx.query(`SELECT 1 FROM buku WHERE id = ANY($1::uuid[]) AND program_id = $2 AND status = 'approved'`, [b.items.map((i) => i.buku_id), b.program_id]);
      if (ada.length !== b.items.length) throw invalid('Ada buku yang tidak aktif atau bukan dari program ini. Muat ulang halamannya.', 'items');
      const keluar = await buatPengeluaran(tx, { kategori: 'buku', program_id: b.program_id, keterangan: `Pembelian buku, ${b.items.length} judul, ${b.items.reduce((n, i) => n + i.qty, 0)} buku`, penerima: b.pemasok, jumlah, sumber: b.sumber }, a.userId, req.ip);
      const [x] = await tx.query<{ id: string }>('INSERT INTO pembelian_buku (pengeluaran_id, biaya_lain, catatan) VALUES ($1,$2,$3) RETURNING id', [keluar, b.biaya_lain, b.catatan || null]);
      for (const i of b.items) await tx.query('INSERT INTO pembelian_buku_item (pembelian_id, buku_id, qty, harga) VALUES ($1,$2,$3,$4)', [x!.id, i.buku_id, i.qty, i.harga]);
      return { id: x!.id, pengeluaran_id: keluar };
    });
    res.status(201).json(id);
  }));

  r.get('/:id', authorize('pembelian_buku', 'read'), h(async (req, res) => {
    const a = actorOf(req), x = await muat(db, a, idSchema.parse(req.params.id));
    const [isi, terima] = await Promise.all([isiPembelian(db, a, x.id), db.query(
      `SELECT t.id, t.tanggal::text AS tanggal, t.catatan, u.name AS dicatat_oleh, t.created_at, t.dibatalkan_alasan, t.dibatalkan_at, d.name AS dibatalkan_oleh_nama,
          (SELECT json_agg(json_build_object('judul', b.judul, 'qty', k.qty) ORDER BY b.judul) FROM penerimaan_buku_item k JOIN buku b ON b.id = k.buku_id WHERE k.penerimaan_id = t.id) AS items
        FROM penerimaan_buku t LEFT JOIN users u ON u.id = t.dicatat_oleh LEFT JOIN users d ON d.id = t.dibatalkan_oleh WHERE t.pembelian_id = $1 ORDER BY t.created_at`, [x.id])]);
    res.json({ ...untukPembaca(a, x), ...isi, penerimaan: terima });
  }));

  /** Buku datang: boleh sebagian, tidak boleh melebihi yang dipesan. Stok dan harga beli terakhir langsung diperbarui. */
  r.post('/:id/terima', authorize('pembelian_buku', 'update'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    const b = z.object({
      tanggal: tanggalId.refine((s) => s <= hariIni(), 'Tanggal tidak boleh di masa depan').default(hariIni), catatan: z.string().trim().max(300).optional(),
      items: z.array(z.object({ buku_id: idSchema, qty })).min(1, 'Isi jumlah minimal satu buku').max(100).refine(tanpaDobel, 'Buku yang sama cukup satu baris'),
    }).parse(req.body);
    await db.transaction(async (tx) => {
      const x = await muat(tx, a, id, true);
      if (!untukPembaca(a, x).boleh_terima) throw conflict(x.status === 'menunggu' ? 'Pembelian ini belum disetujui.' : x.status === 'diterima' ? 'Semua buku pesanan ini sudah diterima.' : 'Pembelian ini sudah tidak menunggu buku.');
      const pesan = new Map((await isiPembelian(tx, a, id)).items.map((i) => [i.buku_id, i]));
      const [t] = await tx.query<{ id: string }>('INSERT INTO penerimaan_buku (pembelian_id, tanggal, catatan, dicatat_oleh) VALUES ($1,$2,$3,$4) RETURNING id', [id, b.tanggal, b.catatan || null, a.userId]);
      for (const i of [...b.items].sort((p, q) => (p.buku_id < q.buku_id ? -1 : 1))) {
        const k = pesan.get(i.buku_id);
        if (!k) throw invalid('Buku ini tidak ada di pesanan.', 'items');
        if (i.qty > k.qty - k.diterima) throw invalid(`${k.judul}: paling banyak ${k.qty - k.diterima} yang belum datang.`, 'items');
        await tx.query('INSERT INTO penerimaan_buku_item (penerimaan_id, buku_id, qty) VALUES ($1,$2,$3)', [t!.id, i.buku_id, i.qty]);
        await tx.query(`UPDATE buku SET stok = stok + $2::int, updated_at = now(), harga_beli = COALESCE((SELECT NULLIF(harga, 0) FROM pembelian_buku_item WHERE pembelian_id = $3 AND buku_id = $1), harga_beli) WHERE id = $1`, [i.buku_id, i.qty, id]);
      }
      await audit(tx, { actorId: a.userId, action: 'pembelian_buku_terima', entity: 'pembelian_buku', entityId: id, meta: { nomor: x.nomor, tanggal: b.tanggal, buku: b.items.reduce((n, i) => n + i.qty, 0) }, ip: req.ip });
    });
    res.status(201).json({ ok: true });
  }));

  /** Salah catat buku datang: stoknya dikurangi lagi. */
  r.post('/:id/terima/:terima/batal', authorize('pembelian_buku', 'create'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id), tid = idSchema.parse(req.params.terima);
    const { alasan } = z.object({ alasan: z.string({ error: 'Wajib diisi' }).trim().min(3, 'Minimal 3 karakter').max(300) }).parse(req.body);
    await db.transaction(async (tx) => {
      const x = await muat(tx, a, id, true);
      const [t] = await tx.query<{ batal: boolean }>('SELECT dibatalkan_at IS NOT NULL AS batal FROM penerimaan_buku WHERE id = $1 AND pembelian_id = $2', [tid, id]);
      if (!t) throw new AppError(404, 'NOT_FOUND', 'Catatan buku datang tidak ditemukan.');
      if (t.batal) throw conflict('Catatan ini sudah dibatalkan.');
      if (!untukPembaca(a, x).boleh_batal_terima) throw conflict('Pesanan ini sudah ditutup. Perbaiki stoknya lewat Stock opname.');
      const items = await tx.query<{ buku_id: string; qty: number; judul: string }>('SELECT k.buku_id, k.qty, b.judul FROM penerimaan_buku_item k JOIN buku b ON b.id = k.buku_id WHERE k.penerimaan_id = $1 ORDER BY k.buku_id FOR UPDATE OF b', [tid]);
      // hitungan fisik sesudahnya sudah membetulkan stoknya, jadi membatalkan di sini akan menguranginya dua kali
      const [opname] = await tx.query<{ judul: string }>(`SELECT b.judul FROM opname_buku_item i JOIN opname_buku o ON o.id = i.opname_id JOIN buku b ON b.id = i.buku_id
        WHERE o.status <> 'batal' AND i.buku_id = ANY($1::uuid[]) AND i.dihitung_at > (SELECT created_at FROM penerimaan_buku WHERE id = $2) LIMIT 1`, [items.map((i) => i.buku_id), tid]);
      if (opname) throw conflict(`${opname.judul} sudah dihitung di stock opname setelah buku ini dicatat datang, jadi stoknya dibetulkan lewat Stock opname.`);
      for (const i of items) {
        const [ok] = await tx.query('UPDATE buku SET stok = stok - $2::int, updated_at = now() WHERE id = $1 AND stok >= $2::int RETURNING id', [i.buku_id, i.qty]);
        if (!ok) throw conflict(`Stok ${i.judul} tinggal sedikit karena sudah terjual, jadi tidak bisa dibatalkan. Perbaiki lewat Stock opname.`);
      }
      await tx.query('UPDATE penerimaan_buku SET dibatalkan_alasan = $2, dibatalkan_oleh = $3, dibatalkan_at = now() WHERE id = $1', [tid, alasan, a.userId]);
      await audit(tx, { actorId: a.userId, action: 'pembelian_buku_batal_terima', entity: 'pembelian_buku', entityId: id, meta: { nomor: x.nomor, buku: items.reduce((n, i) => n + i.qty, 0), alasan }, ip: req.ip });
    });
    res.status(204).end();
  }));

  /** Sisa pesanan tidak akan datang. Uang yang kembali dicatat lewat Koreksi di Pengeluaran. */
  r.post('/:id/tutup', authorize('pembelian_buku', 'create'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    const { alasan } = z.object({ alasan: z.string({ error: 'Wajib diisi' }).trim().min(3, 'Minimal 3 karakter').max(300) }).parse(req.body);
    await db.transaction(async (tx) => {
      const x = await muat(tx, a, id, true);
      if (!untukPembaca(a, x).boleh_tutup) throw conflict('Pembelian ini tidak bisa ditutup.');
      await tx.query('UPDATE pembelian_buku SET ditutup_alasan = $2, ditutup_oleh = $3, ditutup_at = now() WHERE id = $1', [id, alasan, a.userId]);
      await audit(tx, { actorId: a.userId, action: 'pembelian_buku_tutup', entity: 'pembelian_buku', entityId: id, meta: { nomor: x.nomor, belum_datang: x.dipesan - x.diterima, alasan }, ip: req.ip });
    });
    res.status(204).end();
  }));
  return r;
}
