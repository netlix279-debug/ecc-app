import { canDecide, isApprover } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { offsetOf, paged, pageQuery } from '../../core/paging';
import { authorize } from '../../core/rbac';
import { hariIni, tanggalId } from '../../core/validators';
import { hitungKas, plusHari, tutupSampai } from './service';

const idSchema = z.guid();
const uang = z.number({ error: 'Wajib diisi' }).int('Harus bilangan bulat').min(0, 'Tidak boleh negatif').max(10_000_000_000);
const catatan = z.string().trim().max(500);

/** `koreksi` = pengaruh koreksi yang disetujui sesudahnya terhadap uang tunai hari itu. */
const TUTUP_SQL = `SELECT t.id, t.dari::text AS dari, t.tanggal::text AS tanggal, t.kas_awal::float8 AS kas_awal, t.uang_fisik::float8 AS uang_fisik, t.belum_tercatat::float8 AS belum_tercatat, t.disetor::float8 AS disetor,
    t.tunai_masuk::float8 AS tunai_masuk, t.tunai_keluar::float8 AS tunai_keluar, t.qris::float8 AS qris, t.transfer::float8 AS transfer, t.selisih::float8 AS selisih, t.catatan, t.status,
    t.ditutup_oleh, uo.name AS ditutup_oleh_nama, t.ditutup_at, up.name AS diperiksa_oleh_nama, t.diperiksa_at, t.hasil, ub.name AS dibuka_oleh_nama, t.dibuka_at, t.dibuka_alasan,
    (COALESCE((SELECT sum(b.jumlah) FROM pembayaran b WHERE b.tutup_id = t.id AND b.metode = 'tunai'), 0)
      - COALESCE((SELECT sum(b.jumlah) FROM pengeluaran_bayar b WHERE b.tutup_id = t.id AND b.sumber = 'loket'), 0))::float8 AS koreksi,
    (t.ditutup_at AT TIME ZONE 'Asia/Jakarta')::date::text AS hari_tutup
  FROM tutup_buku t LEFT JOIN users uo ON uo.id = t.ditutup_oleh LEFT JOIN users up ON up.id = t.diperiksa_oleh LEFT JOIN users ub ON ub.id = t.dibuka_oleh`;

export function tutupBukuRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));
  const actorOf = (req: Request) => req.auth!;
  const memutuskan = (req: Request, x: { ditutup_oleh: string | null }) => canDecide({ id: actorOf(req).userId, roles: actorOf(req).roles }, 'selisih_kas', x.ditutup_oleh ?? '').allowed;

  /** Yang menghitung uang melihat angka sistem hanya untuk tutup buku yang ia buat hari ini. Yang lama tinggal tanggal, selisih, dan statusnya. */
  function untukPembaca(x: any, req: Request) {
    const { hari_tutup, ...isi } = x;
    const rinci = req.scope !== 'own' || hari_tutup === hariIni();
    return {
      ...isi, ...(rinci ? {} : { kas_awal: null, uang_fisik: null, belum_tercatat: null, disetor: null, tunai_masuk: null, tunai_keluar: null, qris: null, transfer: null }), rinci,
      milik: x.ditutup_oleh === actorOf(req).userId, boleh_periksa: x.status === 'perlu_diperiksa' && memutuskan(req, x), boleh_buka: x.status !== 'dibuka' && memutuskan(req, x),
    };
  }
  const lingkup = (req: Request, args: unknown[]) => (req.scope === 'own' ? `t.ditutup_oleh = $${args.push(actorOf(req).userId)}` : 'true');
  async function muatSatu(d: Db, req: Request, id: string) {
    const args: unknown[] = [id];
    const [x] = await d.query<any>(`${TUTUP_SQL} WHERE t.id = $1 AND ${lingkup(req, args)}`, args);
    if (!x) throw new AppError(404, 'NOT_FOUND', 'Tutup buku tidak ditemukan.');
    return x;
  }

  /** Tutup buku terakhir yang berlaku; sisa uangnya menjadi uang awal berikutnya. */
  const terakhir = async (d: Db) => (await d.query<{ id: string; tanggal: string; sisa: number }>(
    `SELECT id, tanggal::text AS tanggal, (uang_fisik - belum_tercatat - disetor)::float8 AS sisa FROM tutup_buku WHERE status <> 'dibuka' ORDER BY tanggal DESC LIMIT 1`))[0];

  /** Yang perlu diketahui sebelum menghitung. Angka uang dari sistem sengaja tidak ada di sini: uang fisik dihitung dulu. */
  r.get('/siap', authorize('tutup_buku', 'create'), h(async (_req, res) => {
    const kini = hariIni();
    const [akhir, sampai] = [await terakhir(db), await tutupSampai(db)];
    const n = async (sql: string) => (await db.query<{ n: number }>(sql))[0]!.n;
    res.json({
      hari_ini: kini, tutup_sampai: sampai, dari: sampai ? plusHari(sampai, 1) : kini, pertama: !akhir, kas_awal: akhir?.sisa ?? null, sudah: !!sampai && sampai >= kini,
      menunggu: {
        pendaftaran_tunai: await n(`SELECT count(*)::int AS n FROM registrasi WHERE status IN ('pending','needs_revision') AND metode = 'tunai'`),
        konfirmasi_tunai: await n(`SELECT count(*)::int AS n FROM pembayaran_klaim WHERE status = 'pending' AND metode = 'tunai'`),
        pengeluaran_loket: await n(`SELECT count(*)::int AS n FROM pengeluaran WHERE status = 'approved' AND sumber = 'loket'`),
      },
    });
  }));

  const isian = z.object({ tanggal: tanggalId.optional(), kas_awal: uang.optional(), uang_fisik: uang, belum_tercatat: uang.default(0), disetor: uang.default(0), catatan: catatan.optional(), /** selisih yang tampil di popup ringkasan */ selisih: z.number().int().optional() });
  /** Memeriksa isian lalu menghitung selisihnya; dipakai popup ringkasan dan saat benar-benar menutup. */
  async function hitungTutup(d: Db, b: z.infer<typeof isian>, sampai: string | null) {
    const kini = hariIni(), tanggal = b.tanggal ?? kini;
    if (tanggal > kini) throw invalid('Tanggal tutup buku tidak boleh di masa depan.', 'tanggal');
    if (b.belum_tercatat > b.uang_fisik) throw invalid('Tidak boleh lebih besar dari uang yang dihitung.', 'belum_tercatat');
    if (b.belum_tercatat > 0 && !b.catatan) throw invalid('Tulis uang apa yang belum tercatat.', 'catatan');
    if (b.disetor > b.uang_fisik) throw invalid('Tidak boleh lebih besar dari uang yang dihitung.', 'disetor');
    if (sampai && tanggal <= sampai) throw conflict(`Tanggal ${tanggal.split('-').reverse().join('/')} sudah ditutup.`, 'tanggal');
    const akhir = await terakhir(d);
    if (!akhir && b.kas_awal === undefined) throw invalid('Wajib diisi pada tutup buku pertama', 'kas_awal');
    const dari = sampai ? plusHari(sampai, 1) : tanggal, awal = akhir ? akhir.sisa : b.kas_awal!;
    const k = await hitungKas(d, dari, tanggal);
    return { dari, tanggal, kas_awal: awal, uang_fisik: b.uang_fisik, belum_tercatat: b.belum_tercatat, disetor: b.disetor, ...k, selisih: b.uang_fisik - b.belum_tercatat - (awal + k.tunai_masuk - k.tunai_keluar) };
  }

  /** Ringkasan sebelum menutup (permintaan pemilik). Angka sistem baru tampil setelah uangnya dihitung, dan hitungan itu dicatat supaya pemeriksa tahu bila angkanya diganti sesudah melihat selisihnya. */
  r.post('/ringkasan', authorize('tutup_buku', 'create'), h(async (req, res) => {
    const x = await hitungTutup(db, isian.parse(req.body), await tutupSampai(db));
    await audit(db, { actorId: actorOf(req).userId, action: 'tutup_buku_hitung', entity: 'tutup_buku', meta: { tanggal: x.tanggal, uang_fisik: x.uang_fisik, belum_tercatat: x.belum_tercatat, selisih: x.selisih }, ip: req.ip });
    res.json(x);
  }));

  r.post('/', authorize('tutup_buku', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    const b = isian.parse(req.body);
    const id = await db.transaction(async (tx) => {
      // menunggu pencatatan yang sedang berjalan, dan menahan yang baru sampai hari ini selesai ditutup
      const x = await hitungTutup(tx, b, await tutupSampai(tx, 'UPDATE'));
      if (b.selisih !== undefined && b.selisih !== x.selisih) throw conflict('Ada uang yang baru dicatat, jadi hitungannya berubah. Klik Tutup buku lagi untuk melihat ringkasan terbaru.');
      if (x.selisih !== 0 && !b.catatan) throw invalid('Jelaskan kenapa ada selisih.', 'catatan');
      const status = x.selisih !== 0 || b.belum_tercatat > 0 ? 'perlu_diperiksa' : 'cocok';
      const [row] = await tx.query<{ id: string }>(
        `INSERT INTO tutup_buku (dari, tanggal, kas_awal, uang_fisik, belum_tercatat, disetor, tunai_masuk, tunai_keluar, qris, transfer, selisih, catatan, status, ditutup_oleh)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
        [x.dari, x.tanggal, x.kas_awal, b.uang_fisik, b.belum_tercatat, b.disetor, x.tunai_masuk, x.tunai_keluar, x.qris, x.transfer, x.selisih, b.catatan || null, status, a.userId]);
      await tx.query('UPDATE kas_kunci SET tutup_sampai = $1', [x.tanggal]);
      await audit(tx, { actorId: a.userId, action: 'tutup_buku', entity: 'tutup_buku', entityId: row!.id, meta: { dari: x.dari, tanggal: x.tanggal, uang_fisik: b.uang_fisik, selisih: x.selisih }, ip: req.ip });
      return row!.id;
    });
    res.status(201).json(untukPembaca(await muatSatu(db, req, id), req));
  }));

  r.get('/', authorize('tutup_buku', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const f = z.object({ status: z.enum(['cocok', 'perlu_diperiksa', 'diperiksa', 'dibuka']).optional() }).parse(req.query);
    const args: unknown[] = [];
    const w = [lingkup(req, args)];
    if (f.status) w.push(`t.status = $${args.push(f.status)}`);
    const [c] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM tutup_buku t WHERE ${w.join(' AND ')}`, args);
    const items = await db.query(`${TUTUP_SQL} WHERE ${w.join(' AND ')} ORDER BY ${f.status === 'perlu_diperiksa' ? 't.tanggal, t.ditutup_at' : 't.tanggal DESC, t.ditutup_at DESC'} LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json(paged(items.map((x) => untukPembaca(x, req)), c!.n, pq));
  }));

  /** Rincian satu tutup buku. Daftar uang keluar dari loket dan koreksinya hanya untuk yang memeriksa. */
  r.get('/:id', authorize('tutup_buku', 'read'), h(async (req, res) => {
    const x = await muatSatu(db, req, idSchema.parse(req.params.id));
    if (req.scope === 'own') return void res.json(untukPembaca(x, req));
    const [keluar, koreksi, penerima, hitungan] = await Promise.all([
      db.query(`SELECT p.nomor, p.keterangan, b.jumlah::float8 AS jumlah, u.name AS oleh FROM pengeluaran_bayar b JOIN pengeluaran p ON p.id = b.pengeluaran_id LEFT JOIN users u ON u.id = b.dicatat_oleh
        WHERE b.hitung_tutup AND b.sumber = 'loket' AND b.tanggal_buku BETWEEN $1::date AND $2::date ORDER BY b.created_at`, [x.dari, x.tanggal]),
      db.query(`SELECT k.alasan, k.decided_at, sum(y.jumlah)::float8 AS jumlah FROM (
          SELECT koreksi_id, jumlah FROM pembayaran WHERE tutup_id = $1 AND metode = 'tunai' UNION ALL SELECT koreksi_id, -jumlah FROM pengeluaran_bayar WHERE tutup_id = $1 AND sumber = 'loket') y
        JOIN koreksi_kas k ON k.id = y.koreksi_id GROUP BY k.id, k.alasan, k.decided_at ORDER BY k.decided_at`, [x.id]),
      db.query(`SELECT u.name AS nama, sum(b.jumlah)::float8 AS tunai, count(*) FILTER (WHERE b.jumlah > 0)::int AS n FROM pembayaran b LEFT JOIN users u ON u.id = b.dicatat_oleh
        WHERE b.hitung_tutup AND b.metode = 'tunai' AND b.tanggal_buku BETWEEN $1::date AND $2::date GROUP BY u.id, u.name ORDER BY 2 DESC`, [x.dari, x.tanggal]),
      // hitungan yang sempat diperiksa lalu diganti sebelum bukunya ditutup
      db.query(`SELECT y.uang_fisik, y.belum_tercatat, y.selisih, min(y.created_at) AS pada FROM (
          SELECT l.created_at, (l.meta->>'uang_fisik')::float8 AS uang_fisik, (l.meta->>'belum_tercatat')::float8 AS belum_tercatat, (l.meta->>'selisih')::float8 AS selisih FROM audit_logs l JOIN tutup_buku t ON t.id = $1
          WHERE l.action = 'tutup_buku_hitung' AND l.meta->>'tanggal' = t.tanggal::text AND l.created_at <= t.ditutup_at
            AND l.created_at > COALESCE((SELECT max(s.ditutup_at) FROM tutup_buku s WHERE s.ditutup_at < t.ditutup_at), '-infinity')) y
        WHERE (y.uang_fisik, y.belum_tercatat) IS DISTINCT FROM ($2::float8, $3::float8) GROUP BY 1, 2, 3 ORDER BY 4`, [x.id, x.uang_fisik, x.belum_tercatat]),
    ]);
    res.json({ ...untukPembaca(x, req), keluar, koreksi_rinci: koreksi, penerima, hitungan });
  }));

  /** Penjelasan dari yang menghitung, setelah ia melihat selisihnya. Angkanya sendiri tidak bisa diubah. */
  r.patch('/:id/catatan', authorize('tutup_buku', 'create'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const b = z.object({ catatan: catatan.min(1, 'Wajib diisi') }).parse(req.body);
    const rows = await db.query(`UPDATE tutup_buku SET catatan = $2 WHERE id = $1 AND ditutup_oleh = $3 AND status = 'perlu_diperiksa' RETURNING id`, [id, b.catatan, actorOf(req).userId]);
    if (!rows.length) throw conflict('Catatan hanya bisa diisi oleh yang menutup buku, selama selisihnya belum diperiksa.');
    await audit(db, { actorId: actorOf(req).userId, action: 'tutup_buku_catatan', entity: 'tutup_buku', entityId: id, meta: b, ip: req.ip });
    res.status(204).end();
  }));

  /** Barisnya dikunci; yang menutup buku tidak memutuskan miliknya sendiri, kecuali Admin dan SA. */
  async function ambilUntukPutusan(tx: Db, req: Request, id: string) {
    if (!isApprover(actorOf(req).roles, 'selisih_kas')) throw forbidden('Selisih kas diperiksa HR & Keuangan, Principal, Admin, atau SA.');
    const [t] = await tx.query<{ tanggal: string; dari: string; status: string; ditutup_oleh: string | null }>('SELECT tanggal::text AS tanggal, dari::text AS dari, status, ditutup_oleh FROM tutup_buku WHERE id = $1 FOR UPDATE', [id]);
    if (!t) throw new AppError(404, 'NOT_FOUND', 'Tutup buku tidak ditemukan.');
    if (!memutuskan(req, t)) throw forbidden('Tutup buku yang Anda buat harus diperiksa orang lain.');
    return t;
  }

  r.post('/:id/periksa', authorize('tutup_buku', 'read'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const b = z.object({ hasil: catatan.min(3, 'Tulis hasil pemeriksaannya') }).parse(req.body);
    await db.transaction(async (tx) => {
      const t = await ambilUntukPutusan(tx, req, id);
      if (t.status !== 'perlu_diperiksa') throw conflict('Tutup buku ini tidak menunggu pemeriksaan.');
      await tx.query(`UPDATE tutup_buku SET status = 'diperiksa', hasil = $2, diperiksa_oleh = $3, diperiksa_at = now() WHERE id = $1`, [id, b.hasil, actorOf(req).userId]);
      await audit(tx, { actorId: actorOf(req).userId, action: 'tutup_buku_periksa', entity: 'tutup_buku', entityId: id, meta: { tanggal: t.tanggal, hasil: b.hasil }, ip: req.ip });
    });
    res.status(204).end();
  }));

  /** Membuka lagi hari yang terakhir ditutup, misalnya karena salah hitung. Hari yang lebih lama dibetulkan lewat koreksi. */
  r.post('/:id/buka', authorize('tutup_buku', 'read'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const b = z.object({ alasan: catatan.min(3, 'Alasan wajib diisi') }).parse(req.body);
    await db.transaction(async (tx) => {
      await tutupSampai(tx, 'UPDATE');
      const t = await ambilUntukPutusan(tx, req, id);
      if (t.status === 'dibuka') throw conflict('Hari ini sudah dibuka.');
      if ((await terakhir(tx))?.id !== id) throw conflict('Hanya tutup buku terakhir yang bisa dibuka lagi. Untuk hari yang lebih lama, ajukan koreksi pembayaran.');
      const [k] = await tx.query('SELECT 1 FROM pembayaran WHERE tutup_id = $1 UNION ALL SELECT 1 FROM pengeluaran_bayar WHERE tutup_id = $1 LIMIT 1', [id]);
      if (k) throw conflict('Sudah ada koreksi untuk hari ini, jadi tidak bisa dibuka lagi. Selesaikan sisanya lewat koreksi.');
      await tx.query(`UPDATE tutup_buku SET status = 'dibuka', dibuka_oleh = $2, dibuka_at = now(), dibuka_alasan = $3 WHERE id = $1`, [id, actorOf(req).userId, b.alasan]);
      const sampai = (await terakhir(tx))?.tanggal ?? null;
      await tx.query('UPDATE kas_kunci SET tutup_sampai = $1', [sampai]);
      // uang yang tadinya terdorong ke hari berikutnya karena hari ini terkunci kembali ke tanggalnya
      for (const tabel of ['pembayaran', 'pengeluaran_bayar'])
        await tx.query(`UPDATE ${tabel} SET tanggal_buku = tanggal WHERE hitung_tutup AND tanggal_buku > $1::date AND tanggal BETWEEN $2::date AND $1::date`, [t.tanggal, t.dari]);
      await audit(tx, { actorId: actorOf(req).userId, action: 'tutup_buku_buka', entity: 'tutup_buku', entityId: id, meta: { tanggal: t.tanggal, alasan: b.alasan }, ip: req.ip });
    });
    res.status(204).end();
  }));
  return r;
}
