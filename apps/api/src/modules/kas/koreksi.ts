import { canCreateRequest, canDecide, dariPayroll, isApprover, METODE_BAYAR, METODE_LABEL, scopesOf, SUMBER_KAS, type MetodeBayar, type SumberKas } from '@ecc/shared';
import type { Request, RequestHandler, Router } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { ruteSetujuiSemua } from '../../core/massal';
import { offsetOf, paged, pageQuery } from '../../core/paging';
import { batasTagihan } from '../../core/scope';
import { hariIni } from '../../core/validators';
import { kunciTagihan, KWITANSI_SQL, SISA_DITUTUP, TAGIHAN_SEDIKIT_SQL } from '../keuangan/service';
import { batasPengeluaran } from './pengeluaran';
import { cekLaci, rp, tutupSampai } from './service';

const idSchema = z.guid();
interface Koreksi { pembayaran_id: string | null; pengeluaran_bayar_id: string | null; jenis: 'salah_catat' | 'uang_kembali'; jumlah: number; cara: string; tagihan_id: string | null; alasan: string }
/** Baris uang yang dibetulkan. `jumlah` negatif = uang kembali yang salah catat. `induk` = tagihan atau pengeluarannya; `cara` = metode bayar atau asal uangnya. */
interface Asal { id: string; induk: string; jumlah: number; cara: string; tanggal: string; tanggal_buku: string; hitung_tutup: boolean; tutup_id: string | null; dibalik: boolean; kembali: number }

const labelCara = (x: { pembayaran_id: string | null }, cara: string) => (x.pembayaran_id ? METODE_LABEL[cara as MetodeBayar] : SUMBER_KAS[cara as SumberKas]);
const LIHAT_SQL = `SELECT k.id, k.jenis, k.jumlah::float8 AS jumlah, k.cara, k.tagihan_id, k.alasan, k.status, k.reason, k.requested_by, ru.name AS requested_by_name, k.created_at, du.name AS decided_by_name, k.decided_at,
    k.pembayaran_id, k.pengeluaran_bayar_id, COALESCE(kw.nomor, x.nomor) AS nomor, COALESCE(s.nama, x.keterangan) AS untuk, COALESCE(kw.jumlah, b.jumlah)::float8 AS jumlah_lama, COALESCE(kw.metode, b.sumber) AS cara_lama,
    COALESCE(kw.tanggal, b.tanggal::text) AS tanggal, tt.nomor AS tagihan_tujuan, st.nama AS siswa_tujuan
  FROM koreksi_kas k
  LEFT JOIN (${KWITANSI_SQL}) kw ON kw.id = k.pembayaran_id LEFT JOIN tagihan t ON t.id = kw.tagihan_id LEFT JOIN siswa s ON s.id = t.siswa_id
  LEFT JOIN pengeluaran_bayar b ON b.id = k.pengeluaran_bayar_id LEFT JOIN pengeluaran x ON x.id = b.pengeluaran_id
  LEFT JOIN tagihan tt ON tt.id = k.tagihan_id LEFT JOIN siswa st ON st.id = tt.siswa_id
  LEFT JOIN users ru ON ru.id = k.requested_by LEFT JOIN users du ON du.id = k.decided_by`;

/**
 * Koreksi uang yang sudah tercatat. Baris lamanya tidak pernah diubah:
 * - salah_catat: baris pembalik, lalu baris yang benar (bila jumlahnya bukan 0), keduanya pada tanggal aslinya;
 * - uang_kembali: baris negatif hari ini, karena uangnya baru bergerak hari ini;
 * - salah_catat atas uang kembali: hanya bisa dibatalkan (jumlah 0), dengan baris positif sebesar uang kembalinya pada tanggal yang sama.
 * Dipasang di router keuangan (sudah terautentikasi).
 */
export function koreksiRoutes(db: Db, r: Router) {
  const actorOf = (req: Request) => req.auth!;
  const bolehAjukan = (req: Request) => actorOf(req).roles.includes('SA') || canCreateRequest(actorOf(req).roles, 'koreksi_kas');
  const pengaju: RequestHandler = (req, _res, next) => next(bolehAjukan(req) ? undefined : forbidden('Peran Anda tidak boleh mengajukan koreksi pembayaran.'));
  const penyetuju: RequestHandler = (req, _res, next) => next(isApprover(actorOf(req).roles, 'koreksi_kas') ? undefined : forbidden('Koreksi disetujui HR & Keuangan, Principal, Admin, atau SA.'));
  const pengajuAtauPenyetuju: RequestHandler = (req, _res, next) => next(bolehAjukan(req) || isApprover(actorOf(req).roles, 'koreksi_kas') ? undefined : forbidden());

  async function muatAsal(d: Db, k: Pick<Koreksi, 'pembayaran_id' | 'pengeluaran_bayar_id'>): Promise<Asal> {
    const [tabel, induk, cara] = k.pembayaran_id ? ['pembayaran', 'tagihan_id', 'metode'] : ['pengeluaran_bayar', 'pengeluaran_id', 'sumber'];
    /** baris uang kembali `x` ternyata salah catat dan sudah dibatalkan */
    const dibatalkan = (x: string) => `EXISTS (SELECT 1 FROM koreksi_kas k WHERE k.${k.pembayaran_id ? 'pembayaran_id' : 'pengeluaran_bayar_id'} = ${x}.id AND k.jenis = 'salah_catat' AND k.status = 'approved')`;
    const [x] = await d.query<Asal>(
      `SELECT p.id, p.${induk} AS induk, p.jumlah::float8 AS jumlah, p.${cara} AS cara, p.tanggal::text AS tanggal, p.tanggal_buku::text AS tanggal_buku, p.hitung_tutup, p.tutup_id,
              EXISTS (SELECT 1 FROM ${tabel} b JOIN koreksi_kas k ON k.id = b.koreksi_id WHERE b.membalik = p.id AND k.jenis = 'salah_catat')
                OR (p.jumlah < 0 AND ${dibatalkan('p')}) AS dibalik,
              COALESCE((SELECT -sum(b.jumlah) FROM ${tabel} b WHERE b.membalik = p.id AND NOT ${dibatalkan('b')}), 0)::float8 AS kembali
         FROM ${tabel} p WHERE p.id = $1 AND CASE WHEN p.jumlah < 0 THEN EXISTS (SELECT 1 FROM koreksi_kas k WHERE k.id = p.koreksi_id AND k.jenis = 'uang_kembali')
          ELSE NOT EXISTS (SELECT 1 FROM koreksi_kas k JOIN ${tabel} a ON a.id = k.${k.pembayaran_id ? 'pembayaran_id' : 'pengeluaran_bayar_id'} WHERE k.id = p.koreksi_id AND a.jumlah < 0) END`, [k.pembayaran_id ?? k.pengeluaran_bayar_id]);
    if (!x) throw new AppError(404, 'NOT_FOUND', 'Pembayaran tidak ditemukan.');
    return x;
  }

  const uangKeluar = async (d: Db, id: string) => (await d.query<{ jumlah: number; dibayar: number; kategori: string }>(
    'SELECT p.jumlah::float8 AS jumlah, p.kategori, COALESCE((SELECT sum(b.jumlah) FROM pengeluaran_bayar b WHERE b.pengeluaran_id = p.id), 0)::float8 AS dibayar FROM pengeluaran p WHERE p.id = $1', [id]))[0]!;
  const tagihanTerkini = async (d: Db, id: string) => (await d.query<{ sisa: number; batal: boolean; diskon: number; diskon_alasan: string | null }>(`SELECT t.sisa, t.batal, t.diskon, t.diskon_alasan FROM (${TAGIHAN_SEDIKIT_SQL}) t WHERE t.id = $1`, [id]))[0];
  /** Sisa yang tadinya ditutup karena uang kembali ini dibuka lagi supaya pembayarannya muat. */
  const bukaSisa = (t: { diskon: number; diskon_alasan: string | null }, n: number) => t.diskon >= n && !!t.diskon_alasan?.startsWith(SISA_DITUTUP);
  /** Gaji dan THR dianggap dibayar hanya bila seluruhnya keluar; yang kembali harus bisa dibayarkan lagi. */
  async function segarkanGaji(tx: Db, id: string) {
    const x = await uangKeluar(tx, id);
    if (dariPayroll(x.kategori)) await tx.query('UPDATE pengeluaran SET status = $2 WHERE id = $1', [id, x.dibayar >= x.jumlah ? 'paid' : 'approved']);
  }
  const KEMBALI_PENUH = 'Uangnya kembali penuh';

  /** Diperiksa saat diajukan dan sekali lagi saat disetujui, karena sisanya bisa berubah di antaranya. */
  async function periksa(d: Db, k: Koreksi, p: Asal) {
    if (p.dibalik) throw conflict('Pembayaran ini sudah dikoreksi. Koreksi catatan penggantinya.');
    if (p.jumlah < 0) {
      if (k.jenis !== 'salah_catat' || k.jumlah !== 0 || k.tagihan_id) throw invalid('Uang kembali yang salah catat dibatalkan dulu, lalu dicatat lagi dengan benar.', 'jumlah');
      if (k.pengeluaran_bayar_id) {
        const x = await uangKeluar(d, p.induk);
        if (x.dibayar - p.jumlah > x.jumlah) throw conflict('Pengeluaran ini sudah dibayar lagi, jadi uang kembalinya tidak bisa dibatalkan. Koreksi dulu pembayaran yang baru.');
        return;
      }
      const t = await tagihanTerkini(d, p.induk);
      if (!t || t.batal) throw conflict('Tagihannya sudah dibatalkan, jadi uang kembalinya tidak bisa dibatalkan.');
      if (-p.jumlah > t.sisa && !bukaSisa(t, -p.jumlah)) throw conflict('Tagihannya sudah dibayar lagi atau diberi diskon, jadi uang kembalinya tidak bisa dibatalkan. Koreksi dulu pembayaran yang baru.');
      return;
    }
    if (k.jenis === 'uang_kembali') {
      if (k.jumlah < 1) throw invalid('Harus lebih dari 0', 'jumlah');
      if (k.jumlah > p.jumlah - p.kembali) throw invalid(`Paling banyak ${rp(p.jumlah - p.kembali)}.`, 'jumlah');
      if (k.pembayaran_id && k.cara === 'tunai') await cekLaci(d, k.jumlah);
      return;
    }
    if (p.kembali > 0) throw conflict('Sebagian uangnya sudah dikembalikan, jadi catatan ini tidak bisa diubah lagi.');
    const tujuan = k.tagihan_id ?? p.induk;
    if (k.jumlah === p.jumlah && k.cara === p.cara && tujuan === p.induk) throw invalid('Belum ada yang berbeda dari catatan sekarang.', 'jumlah');
    if (k.pengeluaran_bayar_id) {
      const x = await uangKeluar(d, p.induk), muat = x.jumlah - (x.dibayar - p.jumlah);
      if (k.jumlah > muat) throw invalid(`Melebihi yang disetujui (${rp(muat)}).`, 'jumlah');
      return;
    }
    if (k.jumlah === 0) return;
    const [t] = await d.query<{ sisa: number; batal: boolean }>(`SELECT t.sisa, t.batal FROM (${TAGIHAN_SEDIKIT_SQL}) t WHERE t.id = $1`, [tujuan]);
    if (!t || t.batal) throw invalid('Tagihan tujuannya tidak ada atau sudah dibatalkan.', 'tagihan_id');
    const muat = t.sisa + (tujuan === p.induk ? p.jumlah : 0);
    if (k.jumlah > muat) throw invalid(`Melebihi sisa tagihannya (${rp(Math.max(0, muat))}).`, 'jumlah');
  }

  const koreksiSchema = z.object({
    pembayaran_id: idSchema.optional(), pengeluaran_bayar_id: idSchema.optional(), jenis: z.enum(['salah_catat', 'uang_kembali']),
    jumlah: z.number({ error: 'Wajib diisi' }).int('Harus bilangan bulat').min(0, 'Tidak boleh negatif').max(10_000_000_000), cara: z.string({ error: 'Wajib dipilih' }), tagihan_id: idSchema.nullable().optional(),
    alasan: z.string({ error: 'Wajib diisi' }).trim().min(3, 'Alasan wajib diisi').max(300),
  }).refine((b) => !b.pembayaran_id !== !b.pengeluaran_bayar_id, 'Pilih satu pembayaran');

  r.post('/koreksi', pengaju, h(async (req, res) => {
    const a = actorOf(req), b = koreksiSchema.parse(req.body);
    const k: Koreksi = { ...b, pembayaran_id: b.pembayaran_id ?? null, pengeluaran_bayar_id: b.pengeluaran_bayar_id ?? null, tagihan_id: b.jenis === 'salah_catat' && b.pembayaran_id ? b.tagihan_id ?? null : null };
    if (!(k.pembayaran_id ? (METODE_BAYAR as readonly string[]) : Object.keys(SUMBER_KAS)).includes(k.cara)) throw invalid('Pilih salah satu', 'cara');
    const p = await muatAsal(db, k);
    // yang di luar cakupannya dianggap tidak ada
    const args: unknown[] = [k.pembayaran_id ? [p.induk, ...(k.tagihan_id ? [k.tagihan_id] : [])] : p.induk];
    const terlihat = k.pembayaran_id
      ? await db.query(`SELECT 1 FROM (${TAGIHAN_SEDIKIT_SQL}) t WHERE t.id = ANY($1::uuid[]) AND ${batasTagihan(a, scopesOf(a.roles, 'pembayaran', 'read'), args) ?? 'true'}`, args)
      : await db.query(`SELECT 1 FROM pengeluaran p WHERE p.id = $1 AND ${batasPengeluaran(a, args)}`, args);
    if (terlihat.length < (k.pembayaran_id && k.tagihan_id && k.tagihan_id !== p.induk ? 2 : 1)) throw new AppError(404, 'NOT_FOUND', 'Pembayaran atau tagihan tidak ditemukan.');
    await periksa(db, k, p);
    const [row] = await db.query<{ id: string }>(
      `INSERT INTO koreksi_kas (pembayaran_id, pengeluaran_bayar_id, jenis, jumlah, cara, tagihan_id, alasan, requested_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id`,
      [k.pembayaran_id, k.pengeluaran_bayar_id, k.jenis, k.jumlah, k.cara, k.tagihan_id, k.alasan, a.userId]);
    if (!row) throw conflict('Masih ada koreksi yang menunggu untuk pembayaran ini.');
    await audit(db, { actorId: a.userId, action: 'koreksi_ajukan', entity: 'koreksi_kas', entityId: row.id, meta: { ...k }, ip: req.ip });
    res.status(201).json({ id: row.id });
  }));

  /** Penyetuju melihat semuanya, pengaju melihat pengajuannya sendiri. */
  r.get('/koreksi', pengajuAtauPenyetuju, h(async (req, res) => {
    const a = actorOf(req), pq = pageQuery.parse(req.query);
    const f = z.object({ status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional() }).parse(req.query);
    const args: unknown[] = [], w = ['true'];
    if (!isApprover(a.roles, 'koreksi_kas')) w.push(`k.requested_by = $${args.push(a.userId)}`);
    if (f.status) w.push(`k.status = $${args.push(f.status)}`);
    const [c] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM koreksi_kas k WHERE ${w.join(' AND ')}`, args);
    const items = await db.query<any>(`${LIHAT_SQL} WHERE ${w.join(' AND ')} ORDER BY ${f.status === 'pending' ? 'k.created_at' : 'k.created_at DESC'}, k.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json(paged(items.map((x) => ({ ...x, cara: labelCara(x, x.cara), cara_lama: labelCara(x, x.cara_lama), milik: x.requested_by === a.userId, boleh: x.status === 'pending' && canDecide({ id: a.userId, roles: a.roles }, 'koreksi_kas', x.requested_by ?? '').allowed })), c!.n, pq));
  }));

  async function terapkan(tx: Db, id: string, k: Koreksi, p: Asal, oleh: string) {
    const uang = k.pembayaran_id ? { tabel: 'pembayaran', induk: 'tagihan_id', cara: 'metode' } : { tabel: 'pengeluaran_bayar', induk: 'pengeluaran_id', cara: 'sumber' };
    const sampai = await tutupSampai(tx, 'SHARE');
    // Hari yang masih terbuka cukup dibetulkan di harinya. Hari yang sudah ditutup tidak disentuh: barisnya masuk laporan hari berikutnya,
    // tidak ikut hitungan uang loket, dan menunjuk tutup buku yang dijelaskannya.
    const terbuka = p.hitung_tutup && (!sampai || p.tanggal_buku > sampai);
    const tutup = terbuka ? null : p.hitung_tutup
      ? (await tx.query<{ id: string }>(`SELECT id FROM tutup_buku WHERE status <> 'dibuka' AND $1::date BETWEEN dari AND tanggal`, [p.tanggal_buku]))[0]?.id ?? null : p.tutup_id;
    // jamnya dibuat berurutan, karena nomor kwitansi mengikuti urutan pencatatan
    let urut = 0;
    const tambah = (x: { induk: string; jumlah: number; cara: string; tanggal: string; buku: string | null; hitung: boolean; tutup: string | null; membalik: string | null; catatan: string }) => tx.query(
      `INSERT INTO ${uang.tabel} (${uang.induk}, jumlah, ${uang.cara}, tanggal, tanggal_buku, hitung_tutup, tutup_id, membalik, koreksi_id, catatan, dicatat_oleh, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, clock_timestamp() + $12 * interval '1 ms')`,
      [x.induk, x.jumlah, x.cara, x.tanggal, x.buku, x.hitung, x.tutup, x.membalik, id, x.catatan, oleh, urut++]);
    if (k.jenis === 'uang_kembali') {
      await tambah({ induk: p.induk, jumlah: -k.jumlah, cara: k.cara, tanggal: hariIni(), buku: null, hitung: true, tutup: null, membalik: p.id, catatan: k.alasan });
      if (!k.pengeluaran_bayar_id) return;
      await segarkanGaji(tx, p.induk);
      // bukunya tidak jadi dibeli
      if ((await uangKeluar(tx, p.induk)).dibayar <= 0) await tx.query('UPDATE pembelian_buku SET ditutup_alasan = $2, ditutup_oleh = $3, ditutup_at = now() WHERE pengeluaran_id = $1 AND ditutup_at IS NULL', [p.induk, KEMBALI_PENUH, oleh]);
      return;
    }
    const sama = { tanggal: p.tanggal, buku: terbuka ? p.tanggal_buku : null, hitung: terbuka, tutup };
    if (p.jumlah < 0) {
      if (k.pembayaran_id) {
        const t = (await tagihanTerkini(tx, p.induk))!;
        if (-p.jumlah > t.sisa) await tx.query('UPDATE tagihan SET diskon = diskon - $2::bigint, jumlah = jumlah + $2::bigint, diskon_alasan = CASE WHEN diskon = $2::bigint THEN NULL ELSE diskon_alasan END WHERE id = $1', [p.induk, -p.jumlah]);
      }
      await tambah({ ...sama, induk: p.induk, jumlah: -p.jumlah, cara: p.cara, membalik: null, catatan: `Uang kembali yang salah catat: ${k.alasan}` });
      if (k.pengeluaran_bayar_id) {
        await segarkanGaji(tx, p.induk);
        await tx.query('UPDATE pembelian_buku SET ditutup_alasan = NULL, ditutup_oleh = NULL, ditutup_at = NULL WHERE pengeluaran_id = $1 AND ditutup_alasan = $2', [p.induk, KEMBALI_PENUH]);
      }
      return;
    }
    await tambah({ ...sama, induk: p.induk, jumlah: -p.jumlah, cara: p.cara, membalik: p.id, catatan: k.alasan });
    if (k.jumlah > 0) await tambah({ ...sama, induk: k.tagihan_id ?? p.induk, jumlah: k.jumlah, cara: k.cara, membalik: null, catatan: `Pengganti catatan yang salah: ${k.alasan}` });
    else if (k.pengeluaran_bayar_id) await tx.query(`UPDATE pengeluaran SET status = 'approved' WHERE id = $1`, [p.induk]);
    if (k.pengeluaran_bayar_id) await segarkanGaji(tx, p.induk);
  }

  async function putuskan(req: Request, id: string, b: { decision: 'approve' | 'reject'; reason?: string }) {
    const a = actorOf(req);
    if (b.decision === 'reject' && !b.reason) throw invalid('Alasan penolakan wajib diisi.', 'reason');
    await db.transaction(async (tx) => {
      const [k] = await tx.query<Koreksi & { status: string; requested_by: string | null }>(
        'SELECT pembayaran_id, pengeluaran_bayar_id, jenis, jumlah::float8 AS jumlah, cara, tagihan_id, alasan, status, requested_by FROM koreksi_kas WHERE id = $1 FOR UPDATE', [id]);
      if (!k) throw new AppError(404, 'NOT_FOUND', 'Koreksi tidak ditemukan.');
      if (k.status !== 'pending') throw conflict('Koreksi ini sudah diproses.');
      const chk = canDecide({ id: a.userId, roles: a.roles }, 'koreksi_kas', k.requested_by ?? '');
      if (!chk.allowed) throw forbidden(chk.reason === 'SELF_APPROVAL' ? 'Anda tidak boleh menyetujui koreksi sendiri.' : 'Koreksi disetujui HR & Keuangan, Principal, Admin, atau SA.');
      if (b.decision === 'approve') {
        const { induk } = await muatAsal(tx, k);
        if (k.pembayaran_id) for (const t of [...new Set([induk, k.tagihan_id ?? induk])].sort()) await kunciTagihan(tx, t);
        // pembelian bukunya dulu, urutannya sama dengan saat mencatat buku datang
        else await tx.query('SELECT 1 FROM pembelian_buku WHERE pengeluaran_id = $1 FOR UPDATE', [induk]);
        if (!k.pembayaran_id) await tx.query('SELECT 1 FROM pengeluaran WHERE id = $1 FOR UPDATE', [induk]);
        const p = await muatAsal(tx, k);
        await periksa(tx, k, p);
        await terapkan(tx, id, k, p, a.userId);
      }
      await tx.query('UPDATE koreksi_kas SET status = $2, reason = $3, decided_by = $4, decided_at = now() WHERE id = $1', [id, b.decision === 'approve' ? 'approved' : 'rejected', b.reason || null, a.userId]);
      await audit(tx, { actorId: a.userId, action: `koreksi_${b.decision}`, entity: 'koreksi_kas', entityId: id, meta: { jenis: k.jenis, jumlah: k.jumlah, alasan: b.reason ?? k.alasan }, ip: req.ip });
    });
  }
  ruteSetujuiSemua(r, '/koreksi', {
    izin: [penyetuju],
    daftar: async (req) => {
      const a = actorOf(req);
      const rows = await db.query<any>(`${LIHAT_SQL} WHERE k.status = 'pending' ORDER BY k.created_at, k.id`);
      return rows.map((x) => ({ id: x.id, judul: `${x.nomor}, ${x.untuk}`, boleh: canDecide({ id: a.userId, roles: a.roles }, 'koreksi_kas', x.requested_by ?? '').allowed,
        ket: x.jumlah_lama < 0 ? `Uang kembali ${rp(-x.jumlah_lama)} dibatalkan` : x.jenis === 'uang_kembali' ? `Uang kembali ${rp(x.jumlah)}, ${labelCara(x, x.cara)}` : x.jumlah === 0 ? `${rp(x.jumlah_lama)} dibatalkan` : `${rp(x.jumlah_lama)}, ${labelCara(x, x.cara_lama)} menjadi ${rp(x.jumlah)}, ${labelCara(x, x.cara)}` }));
    },
    setujui: (req, id) => putuskan(req, id, { decision: 'approve' }),
  });
  r.post('/koreksi/:id/decide', penyetuju, h(async (req, res) => {
    await putuskan(req, idSchema.parse(req.params.id), z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(300).optional() }).parse(req.body));
    res.status(204).end();
  }));
  r.post('/koreksi/:id/cancel', pengaju, h(async (req, res) => {
    const rows = await db.query(`UPDATE koreksi_kas SET status = 'cancelled', decided_at = now() WHERE id = $1 AND requested_by = $2 AND status = 'pending' RETURNING id`, [idSchema.parse(req.params.id), actorOf(req).userId]);
    if (!rows.length) throw new AppError(404, 'NOT_FOUND', 'Koreksi tidak ditemukan.');
    res.status(204).end();
  }));
}
