import { ALAMAT_MIN, MAKS_DAFTAR_ONLINE, approverPerProgram, canCreateRequest, canDecide, can, BULAN_TIPE, PRIVAT, TIPE_BAYAR, TIDAK_SEKOLAH, TIPE_DAFTAR, type MetodeBayar, type Role } from '@ecc/shared';
import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { batasi } from '../../core/limit';
import { likePattern, offsetOf, paged, pageQuery, tanpaJumlah } from '../../core/paging';
import { authorize } from '../../core/rbac';
import { batas, tahuJumlahSiswa } from '../../core/scope';
import { emailId, metodeBayar, passwordBaru } from '../../core/validators';
import {
  alokasiPembayaran, billEnrollment, bukuTanpaHarga, bukuUntuk, createRegistrasiTagihan, defaultPeriode, findTarif, isPlacement, jatahGratis, levelPrivat, periksaPilihanBuku, pilihanBuku, pilihanBukuSchema, TIPE_LABEL, type PilihanBuku, type TarifTipe,
} from '../keuangan/service';
import { jadwalUntuk, setJadwal } from './jadwal';
import {
  ageOn, assertLevelsValid, biodataShape, createSiswa, emailOtomatis, getSetting, hashOptional, newKode, nextNoInduk, programPick, sudahTerdaftar, validateBiodata, type Biodata,
} from './service';
import { namaResmi } from '../sekolah/service';

const MAX_BUKTI = 2 * 1024 * 1024;
const buktiSchema = z.object({ nama: z.string().trim().min(1).max(120), tipe: z.enum(['image/jpeg', 'image/png', 'application/pdf']), data: z.string().min(10) });
const idSchema = z.guid();

/** Memeriksa isi file (bukan sekadar tipe yang diklaim) agar yang tersimpan benar-benar JPG, PNG, atau PDF. */
/** Metode bayar dan bukti dari pendaftar atau staf. Statusnya diperiksa di UPDATE yang sama, supaya kiriman yang bersamaan dengan keputusan tidak membuka lagi pendaftaran yang sudah diputuskan. */
async function simpanBukti(db: Db, id: string, metode?: MetodeBayar, bukti?: z.infer<typeof buktiSchema>) {
  const [row] = await db.query(
    `UPDATE registrasi SET metode = coalesce($2, metode), bukti_nama = coalesce($3, bukti_nama), bukti_tipe = coalesce($4, bukti_tipe), bukti_data = coalesce($5, bukti_data), status = 'pending'
      WHERE id = $1 AND status IN ('pending','needs_revision') RETURNING id`, [id, metode ?? null, bukti?.nama ?? null, bukti?.tipe ?? null, bukti ? decodeBukti(bukti) : null]);
  if (!row) throw conflict('Pendaftaran ini sudah diputuskan.');
}

function decodeBukti(b: z.infer<typeof buktiSchema>) {
  const buf = Buffer.from(b.data, 'base64');
  if (buf.length === 0 || buf.length > MAX_BUKTI) throw invalid('Ukuran bukti bayar maksimal 2 MB.', 'bukti');
  const magic = { 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'application/pdf': [0x25, 0x50, 0x44, 0x46] }[b.tipe];
  if (!magic.every((v, i) => buf[i] === v)) throw invalid('Isi file tidak sesuai tipe (JPG, PNG, atau PDF).', 'bukti');
  return buf;
}

const tipeBayar = z.enum(TIPE_DAFTAR);
const createSchema = z.object({
  ...biodataShape,
  programs: z.array(programPick.extend({ tipe: tipeBayar.default('bulanan') })).min(1).max(3),
  password: passwordBaru.optional(),
  bukti: buktiSchema.optional(),
  metode: metodeBayar,
  /** Buku yang dibeli pendaftar. Buku lain di level itu tercatat tidak dibeli. */
  buku_beli: z.array(z.guid()).max(30).optional(),
  /** Izin dikirimi promosi; boleh tidak diberikan. */
  setuju_promosi: z.boolean().default(false),
});
/** Keputusan staf saat siswa diterima. Sama untuk persetujuan pendaftaran dari web dan pendaftaran yang diinput di portal. */
const keputusanShape = {
  waive: z.boolean().optional(),
  periode: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Format bulan YYYY-MM').optional(),
  dibayar: z.number().int().min(0).max(1_000_000_000).optional(),
  diskon: z.array(z.object({ program_id: z.number().int().positive(), nominal: z.number().int().min(0).max(100_000_000), alasan: z.string().trim().max(200).optional() })).max(3).optional(),
  jadwal: z.array(z.object({ program_id: z.number().int().positive(), jadwal_ids: z.array(z.guid()).max(10) })).max(3).optional(),
  ...pilihanBukuSchema,
};
/** Di portal email boleh dikosongkan: diisi otomatis dari nomor induk. Di web tetap wajib karena dipakai untuk Cek status. */
const portalSchema = createSchema.extend({ ...keputusanShape, email: z.preprocess((v) => (v === '' || v === null ? undefined : v), emailId.optional()) });
type IsiDaftar = Omit<z.infer<typeof createSchema>, 'email'> & { email?: string };

/**
 * Batas bersama untuk web umum. Setiap pendaftaran boleh membawa bukti 2 MB, jadi jumlah seluruhnya ikut dibatasi, bukan hanya per alamat IP.
 * Dipanggil sebelum pekerjaan berat, lalu sekali lagi dengan kunci di dalam transaksinya supaya kiriman bersamaan tidak lolos.
 */
async function cekKuotaOnline(db: Db, kunci = false) {
  if (kunci) await db.query(`SELECT pg_advisory_xact_lock(hashtext('registrasi-online'))`);
  const [x] = await db.query<{ sejam: number; sehari: number }>(
    `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS sejam, count(*)::int AS sehari FROM registrasi WHERE requested_by IS NULL AND created_at > now() - interval '1 day'`);
  if (x!.sejam >= MAKS_DAFTAR_ONLINE.sejam || x!.sehari >= MAKS_DAFTAR_ONLINE.sehari)
    throw new AppError(429, 'TOO_MANY_REQUESTS', 'Pendaftaran online sedang sangat ramai. Coba lagi nanti, atau hubungi admin ECC supaya didaftarkan langsung.');
}

/** `lanjut` berjalan di transaksi yang sama: bila gagal, pendaftarannya juga tidak tersimpan. */
async function insertRegistrasi<T = undefined>(db: Db, input: IsiDaftar, requestedBy: string | null, ip?: string, lanjut?: (tx: Db, id: string, noInduk?: string) => Promise<T>) {
  const { programs: pilihanProgram, password, bukti, metode, buku_beli, setuju_promosi, ...bio } = input;
  validateBiodata(bio as Biodata);
  if (!bio.kelas_sekolah) throw invalid('Pilih kelasnya, atau Lainnya bila tidak bersekolah.', 'kelas_sekolah');
  if (!bio.sekolah && bio.kelas_sekolah !== TIDAK_SEKOLAH) throw invalid('Wajib diisi', 'sekolah');
  if (ageOn(bio.tgl_lahir) >= 18 && !bio.hp) throw invalid('Wajib diisi untuk pendaftar dewasa (agar admin bisa menghubungi).', 'hp');
  if (!bio.alamat || (bio.alamat as string).length < ALAMAT_MIN) throw invalid(bio.alamat ? `Minimal ${ALAMAT_MIN} karakter` : 'Wajib diisi', 'alamat');
  bio.sekolah = await namaResmi(db, bio.sekolah as string | null);
  await assertLevelsValid(db, pilihanProgram);
  // level privat selalu dibayar per paket pertemuan
  const programs: typeof pilihanProgram = [];
  for (const p of pilihanProgram) {
    const privat = await levelPrivat(db, p.level_id);
    if (p.tipe === PRIVAT && !privat) throw invalid(`${TIPE_LABEL[PRIVAT]} tidak tersedia untuk level ini.`, 'programs');
    programs.push({ ...p, tipe: privat ? PRIVAT : p.tipe });
  }
  const rincian = await ringkasanBiaya(db, programs);
  for (const [i, p] of programs.entries())
    if (p.tipe !== 'bulanan' && hargaTipe(rincian.items[i]!, p.tipe) === null) throw invalid(`${TIPE_LABEL[p.tipe]} tidak tersedia untuk program ini.`, 'programs');
  const pilihan = new Map<string, PilihanBuku>(rincian.items.flatMap((i) => i.buku).map((b) => [b.id, buku_beli?.includes(b.id) ? 'beli' : 'tidak']));
  const biaya = Number(await getSetting(db, 'biaya_registrasi')) || 0;
  const kode = newKode();
  const passwordHash = await hashOptional(password);
  const buf = bukti ? decodeBukti(bukti) : null;
  return db.transaction(async (tx) => {
    if (!requestedBy) await cekKuotaOnline(tx, true);
    // kiriman ganda (klik dua kali) untuk orang yang sama diproses bergantian, lalu yang kedua ditolak
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`registrasi:${bio.nama.toLowerCase()}|${bio.tgl_lahir}`]);
    if (await sudahTerdaftar(tx, bio)) throw conflict(bio.email ? 'Siswa dengan nama, tanggal lahir, dan email ini sudah terdaftar atau sedang diproses.' : 'Siswa dengan nama dan tanggal lahir ini sudah terdaftar. Bila memang orang yang berbeda, isi emailnya.', 'nama');
    const noInduk = bio.email ? undefined : await nextNoInduk(tx);
    const email = bio.email ?? await emailOtomatis(tx, noInduk!);
    const [r] = await tx.query<{ id: string }>(
      `INSERT INTO registrasi (kode, nama, tgl_lahir, jenis_kelamin, alamat, hp, email, sekolah, wali_nama, wali_hp, wali_hubungan, password_hash, biaya,
                               bukti_nama, bukti_tipe, bukti_data, requested_by, metode,
                               kelas_sekolah, asal_info, tujuan_kursus, setuju_promosi)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::uuid,$18,$19,$20,$21,$22) RETURNING id`,
      [kode, bio.nama, bio.tgl_lahir, bio.jenis_kelamin, bio.alamat, bio.hp, email, bio.sekolah, bio.wali_nama, bio.wali_hp, bio.wali_hubungan,
       passwordHash, biaya, bukti?.nama ?? null, bukti?.tipe ?? null, buf, requestedBy, metode,
       bio.kelas_sekolah, bio.asal_info, bio.tujuan_kursus, setuju_promosi],
    );
    for (const p of programs) await tx.query('INSERT INTO registrasi_program (registrasi_id, program_id, level_id, tipe) VALUES ($1,$2,$3,$4)', [r!.id, p.program_id, p.level_id, rincian.items.find((i) => i.program_id === p.program_id)!.placement ? 'bulanan' : p.tipe]);
    await simpanPilihanBuku(tx, r!.id, pilihan);
    await audit(tx, { actorId: requestedBy, action: lanjut ? 'registrasi_langsung' : 'registrasi_submit', entity: 'registrasi', entityId: r!.id, meta: { kode }, ip });
    const hasil = await lanjut?.(tx, r!.id, noInduk);
    return { id: r!.id, kode, biaya, hasil, total: totalPendaftaran({ ...rincian, items: rincian.items.map((x, i) => ({ ...x, tipe: programs[i]!.tipe })) }, pilihan) };
  });
}

async function simpanPilihanBuku(tx: Db, regId: string, m: Map<string, PilihanBuku>) {
  for (const [id, p] of m)
    await tx.query('INSERT INTO registrasi_buku (registrasi_id, buku_id, pilihan) VALUES ($1,$2,$3) ON CONFLICT (registrasi_id, buku_id) DO UPDATE SET pilihan = $3', [regId, id, p]);
}
/** Pendaftaran sebelum pembedaan wajib/opsional dihapus tidak mencatat buku wajib yang dibeli; `buku.wajib` hanya dibaca di sini agar totalnya tidak berubah. */
const bacaPilihanBuku = async (db: Db, regId: string) =>
  new Map((await db.query<{ buku_id: string; pilihan: PilihanBuku }>(
    `SELECT buku_id, pilihan FROM registrasi_buku WHERE registrasi_id = $1
     UNION ALL
     SELECT DISTINCT b.id, 'beli' FROM registrasi_program rp JOIN levels l ON l.id = rp.level_id AND l.nama <> 'Placement Test'
       JOIN buku b ON b.program_id = rp.program_id AND (b.level_id = rp.level_id OR b.level_id IS NULL) AND b.status = 'approved' AND b.wajib
      WHERE rp.registrasi_id = $1 AND NOT EXISTS (SELECT 1 FROM registrasi_buku x WHERE x.registrasi_id = $1 AND x.buku_id = b.id)`, [regId])).map((x) => [x.buku_id, x.pilihan]));
const bacaPicks = (db: Db, regId: string) =>
  db.query<{ program_id: number; level_id: string; tipe: TarifTipe }>('SELECT program_id, level_id, tipe FROM registrasi_program WHERE registrasi_id = $1 ORDER BY program_id', [regId]);

const hargaTipe = (i: { opsi: { tipe: TarifTipe; harga: number }[]; privat: number | null }, tipe: TarifTipe) => (tipe === PRIVAT ? i.privat : i.opsi.find((o) => o.tipe === tipe)?.harga ?? null);
/** Total yang harus dibayar pendaftar: registrasi + course fee sesuai paket + buku yang dibeli. */
function totalPendaftaran(r: Awaited<ReturnType<typeof ringkasanBiaya>>, pilihan: Map<string, PilihanBuku>, registrasi = r.biaya_registrasi) {
  return r.items.reduce((t, i) => t + (hargaTipe(i, i.tipe) ?? 0)
    + i.buku.reduce((s, b) => s + (pilihanBuku(b, pilihan) === 'beli' ? b.harga : 0), 0), registrasi);
}

/** Level yang pertemuan awalnya gratis bagi siswa level ber-`dapat_coding`, atau null bila belum ada. */
async function codingGratis(db: Db): Promise<{ level: string; pertemuan: number } | null> {
  const [l] = await db.query<{ level: string; pertemuan: number }>(`SELECT nama AS level, pertemuan_gratis AS pertemuan FROM levels WHERE status = 'approved' AND pertemuan_gratis > 0 ORDER BY program_id, urutan LIMIT 1`);
  return l ?? null;
}

/** Ringkasan biaya per program: registrasi (sekali), course fee (bulanan, paket, dan paket privat yang tarifnya ada), dan buku. Placement Test hanya membayar registrasi. */
export async function ringkasanBiaya(db: Db, picks: { program_id: number; level_id: string; tipe?: TarifTipe }[], lama?: { siswaId: string; levels: string[] }) {
  // siswa lama: jatah pertemuan gratisnya ikut melihat program yang sudah diikuti, dan hanya didapat sekali
  const levels = [...picks.map((x) => x.level_id), ...(lama?.levels ?? [])];
  const items = [];
  for (const p of picks) {
    const [row] = await db.query<{ program: string; level: string; dapat_coding: boolean; level_privat: boolean }>(
      `SELECT pr.name AS program, l.nama AS level, l.dapat_coding, l.privat AS level_privat FROM programs pr JOIN levels l ON l.program_id = pr.id WHERE pr.id = $1 AND l.id = $2`, [p.program_id, p.level_id]);
    if (!row) throw invalid('Program atau level tidak valid.', 'programs');
    const placement = isPlacement(row.level);
    const opsi: { tipe: TarifTipe; bulan: number; harga: number }[] = [];
    // pertemuan gratis: belum ada biaya kursus sampai siswa memilih lanjut berbayar
    const gratis = placement ? null : await jatahGratis(db, p.level_id, levels, lama?.siswaId);
    if (gratis) opsi.push({ tipe: 'bulanan', bulan: 1, harga: 0 });
    else if (!placement && !row.level_privat) for (const tipe of TIPE_BAYAR) {
      const harga = await findTarif(db, p.program_id, p.level_id, tipe);
      if (harga !== null) opsi.push({ tipe, bulan: BULAN_TIPE[tipe], harga });
    }
    // terpisah dari opsi, karena opsi hanya berisi pilihan jumlah bulan
    const privat = !row.level_privat && p.tipe !== PRIVAT ? null : await findTarif(db, p.program_id, p.level_id, PRIVAT);
    items.push({
      ...p, tipe: p.tipe ?? (row.level_privat ? PRIVAT : 'bulanan'), opsi, privat, program: row.program, level: row.level, placement, coding_gratis: row.dapat_coding ? await codingGratis(db) : null, pertemuan_gratis: gratis,
      course_fee: opsi.find((o) => o.tipe === 'bulanan')?.harga ?? null,
      buku: placement ? [] : (await bukuUntuk(db, p.program_id, p.level_id)).map(({ id, judul, harga_jual }) => ({ id, judul, harga: harga_jual })),
      buku_tanpa_harga: placement ? [] : await bukuTanpaHarga(db, p.program_id, p.level_id),
    });
  }
  return { biaya_registrasi: Number(await getSetting(db, 'biaya_registrasi')) || 0, periode: defaultPeriode(), items };
}

/** Ringkasan biaya untuk staf: ditambah stok buku dan jadwal yang bisa dipilih. Keduanya tidak ikut di ringkasan publik. */
export async function denganJadwalStok(db: Db, base: Awaited<ReturnType<typeof ringkasanBiaya>>) {
  const items = [];
  const stok = new Map((await db.query<{ id: string; stok: number }>('SELECT id, stok FROM buku WHERE id = ANY($1::uuid[])', [base.items.flatMap((i) => i.buku.map((k) => k.id))])).map((x) => [x.id, x.stok]));
  for (const i of base.items) items.push({ ...i, buku: i.buku.map((k) => ({ ...k, stok: stok.get(k.id) })), jadwal: await jadwalUntuk(db, i.program_id, i.level_id, i.tipe === PRIVAT) });
  return items;
}
const bacaQueryPicks = (q: unknown) => String(q ?? '').split(',').filter(Boolean).slice(0, 3).map((x) => {
  const [pid, lid] = x.split(':');
  return { program_id: z.coerce.number().int().positive().parse(pid), level_id: z.guid().parse(lid) };
});

/* ================= publik (tanpa login) ================= */
export function publicRoutes(db: Db) {
  const r = Router();
  const limiter = batasi({ limit: 30 });
  // halaman Cek status memeriksa ulang sendiri selama menunggu, jadi hanya kode/email yang salah yang dihitung
  const limiterStatus = batasi({ limit: 30, gagal: (res) => res.statusCode >= 400 });

  /** Pilihan kolom Sekolah. Hanya nama dan jenjang. */
  r.get('/sekolah', h(async (_req, res) => {
    res.json({ items: await db.query('SELECT nama, jenjang FROM sekolah WHERE aktif ORDER BY nama') });
  }));

  r.get('/info', h(async (_req, res) => {
    res.json({
      programs: await db.query('SELECT id, code, name FROM programs ORDER BY id'),
      levels: await db.query(`SELECT l.id, l.program_id, l.nama, l.privat, l.dapat_coding FROM levels l
                               WHERE l.status = 'approved' AND (NOT l.privat OR EXISTS (SELECT 1 FROM tarif t WHERE t.program_id = l.program_id AND t.tipe = '${PRIVAT}' AND (t.level_id = l.id OR t.level_id IS NULL))) ORDER BY l.program_id, l.urutan`),
      coding_gratis: await codingGratis(db),
      biaya_registrasi: Number(await getSetting(db, 'biaya_registrasi')) || 0,
      info_pembayaran: await getSetting(db, 'info_pembayaran'),
      kontak_wa: await getSetting(db, 'kontak_wa'),
    });
  }));

  /** Halaman depan dan formulir: harga mulai dan pilihan jadwal per program. Tanpa nama guru, ruang, jumlah siswa, dan kelas privat. */
  r.get('/program', h(async (_req, res) => {
    const programs = await db.query<{ id: number; code: string; name: string; mulai: number | null; paket: boolean }>(
      `SELECT p.id, p.code, p.name,
              (SELECT min(coalesce(k.harga, u.harga))::float8 FROM levels l
                 LEFT JOIN tarif k ON k.program_id = p.id AND k.level_id = l.id AND k.tipe = 'bulanan'
                 LEFT JOIN tarif u ON u.program_id = p.id AND u.level_id IS NULL AND u.tipe = 'bulanan'
                WHERE l.program_id = p.id AND l.status = 'approved' AND l.nama <> 'Placement Test') AS mulai,
              EXISTS (SELECT 1 FROM tarif t WHERE t.program_id = p.id AND t.tipe LIKE 'paket%') AS paket
         FROM programs p ORDER BY p.id`);
    const jadwal = await db.query<{ program_id: number; level_id: string; level: string; hari: number; jam_mulai: string; jam_selesai: string }>(
      `SELECT j.program_id, j.level_id, l.nama AS level, j.hari, left(j.jam_mulai::text, 5) AS jam_mulai, left(j.jam_selesai::text, 5) AS jam_selesai
         FROM jadwal j JOIN levels l ON l.id = j.level_id
        WHERE j.status = 'approved' AND NOT j.privat AND l.status = 'approved' AND j.tanggal_selesai >= (now() AT TIME ZONE 'Asia/Jakarta')::date
        GROUP BY j.program_id, j.level_id, l.nama, l.urutan, j.hari, j.jam_mulai, j.jam_selesai ORDER BY l.urutan, l.nama, j.hari, j.jam_mulai`);
    res.json({ biaya_registrasi: Number(await getSetting(db, 'biaya_registrasi')) || 0, programs: programs.map((p) => ({ ...p, jadwal: jadwal.filter((j) => j.program_id === p.id) })) });
  }));

  r.get('/biaya', h(async (req, res) => {
    res.json(await ringkasanBiaya(db, bacaQueryPicks(req.query.picks)));
  }));

  r.post('/registrasi', limiter, h(async (req, res) => {
    const input = createSchema.parse(req.body);
    if (!input.password) throw invalid('Wajib diisi', 'password');
    await cekKuotaOnline(db);
    const out = await insertRegistrasi(db, input, null, req.ip);
    res.status(201).json({ kode: out.kode, biaya: out.biaya, total: out.total });
  }));

  const statusSchema = z.object({ kode: z.string().trim().min(5).max(30), email: z.string().trim().toLowerCase().email() });
  async function findOwn(kode: string, email: string) {
    const [row] = await db.query<{ id: string; status: string; nama: string; reason: string | null; biaya: number; dibebaskan: boolean; has_bukti: boolean; metode: MetodeBayar | null }>(
      `SELECT id, status, nama, reason, biaya::float8 AS biaya, dibebaskan, bukti_data IS NOT NULL AS has_bukti, metode FROM registrasi WHERE upper(kode) = upper($1) AND lower(email) = $2`, [kode, email]);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Kode atau email tidak cocok.');
    return row;
  }
  r.post('/registrasi/status', limiterStatus, h(async (req, res) => {
    const b = statusSchema.parse(req.body);
    const { id, ...row } = await findOwn(b.kode, b.email);
    const buka = row.status === 'pending' || row.status === 'needs_revision';
    const total = buka ? totalPendaftaran(await ringkasanBiaya(db, await bacaPicks(db, id)), await bacaPilihanBuku(db, id), row.dibebaskan ? 0 : row.biaya) : null;
    // disetujui: email untuk masuk bisa berbeda bila email pendaftarnya sudah menjadi akun lain
    const [akun] = row.status === 'approved' ? await db.query<{ email: string }>('SELECT u.email FROM registrasi r JOIN siswa s ON s.id = r.siswa_id JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL WHERE r.id = $1', [id]) : [];
    res.json({ ...row, total, ...(akun ? { email_masuk: akun.email } : {}) });
  }));
  /** Pendaftar memilih metode bayar dan, bila ada, mengunggah buktinya. */
  r.post('/registrasi/bukti', limiter, h(async (req, res) => {
    const b = statusSchema.extend({ metode: metodeBayar.optional(), bukti: buktiSchema.optional() }).parse(req.body);
    if (!b.metode && !b.bukti) throw invalid('Pilih metode pembayaran', 'metode');
    const row = await findOwn(b.kode, b.email);
    await simpanBukti(db, row.id, b.metode, b.bukti);
    await audit(db, { action: 'registrasi_bukti', entity: 'registrasi', entityId: row.id, ip: req.ip });
    res.status(204).end();
  }));
  return r;
}

/* ================= portal ================= */
const actorOf = (req: Request) => req.auth!;
const mayCreate = (roles: readonly Role[]) => roles.includes('SA') || canCreateRequest(roles, 'registrasi_siswa');

const LIST_COLS = `r.id, r.kode, r.status, r.nama, r.email, r.hp, r.tgl_lahir::text AS tgl_lahir, r.biaya::float8 AS biaya, r.dibebaskan,
  r.bukti_data IS NOT NULL AS has_bukti, r.metode, r.requested_by, ru.name AS requested_by_name, r.reason, r.created_at, r.decided_at, r.siswa_id`;

/** Biodata pendaftar hanya untuk yang mengurus siswa. HR & Keuangan mencocokkan uangnya, jadi cukup nama, program, biaya, dan bukti. */
export const lihatBiodata = (roles: readonly Role[]) => can(roles, 'siswa', 'read') !== null;
/** Biaya, cara bayar, dan bukti transfer hanya untuk yang membaca pembayaran. Staff cukup tahu buktinya sudah ada atau belum. */
const lihatUang = (roles: readonly Role[]) => can(roles, 'pembayaran', 'read') !== null;
const TANPA_BIODATA = ['id', 'kode', 'status', 'nama', 'biaya', 'dibebaskan', 'has_bukti', 'metode', 'bukti_nama', 'bukti_tipe', 'requested_by', 'requested_by_name', 'reason', 'created_at', 'decided_at'];
const UANG = ['biaya', 'dibebaskan', 'metode', 'bukti_nama', 'bukti_tipe'];
const saringReg = (roles: readonly Role[]) => (row: any) => ({
  ...Object.fromEntries(Object.entries(row).filter(([k]) => (lihatBiodata(roles) || TANPA_BIODATA.includes(k)) && (lihatUang(roles) || !UANG.includes(k)))),
  perlu_bukti: row.biaya > 0 && !row.dibebaskan,
});
const uangSaja: RequestHandler = (req, _res, next) => next(lihatUang(req.auth!.roles) ? undefined : forbidden('Biaya dan bukti bayar hanya untuk Front Office, Koordinator Program, HR & Keuangan, dan pimpinan.'));

interface DecideBody { periode?: string; dibayar?: number; metode?: MetodeBayar; diskon?: { program_id: number; nominal: number; alasan?: string }[];
  jadwal?: { program_id: number; jadwal_ids: string[] }[]; buku?: { buku_id: string; pilihan: PilihanBuku }[]; buku_alasan?: string }

/** Setelah siswa dibuat: jadwal per program, tagihan registrasi, course fee pertama (bulanan atau paket), dan buku; lalu satu pembayaran dibagi berurutan. */
async function tagihanAwal(tx: Db, o: { siswaId: string; reg: any; bebas: boolean; a: { userId: string }; b: DecideBody; ip?: string }) {
  const { siswaId, reg, bebas, a, b } = o;
  const actor = a.userId;
  const tipe = new Map((await bacaPicks(tx, reg.id)).map((p) => [p.program_id, p.tipe]));
  for (const d of b.diskon ?? []) {
    if (d.nominal > 0 && (tipe.get(d.program_id) ?? 'bulanan') !== 'bulanan') throw invalid('Paket tidak bisa diberi diskon manual; harga paket sudah termasuk diskon.', 'diskon');
    if (d.nominal > 0 && !d.alasan) throw invalid('Alasan diskon wajib diisi.', 'diskon');
    await tx.query(`UPDATE enrollment SET diskon_cf = $3::bigint, diskon_cf_alasan = $4 WHERE siswa_id = $1 AND program_id = $2`, [siswaId, d.program_id, d.nominal, d.nominal > 0 ? d.alasan : null]);
  }
  const ids: string[] = [];
  if (Number(reg.biaya) > 0 && !bebas) ids.push(await createRegistrasiTagihan(tx, siswaId, Number(reg.biaya), actor));
  const pilihan = await bacaPilihanBuku(tx, reg.id);
  const periode = b.periode ? `${b.periode}-01` : defaultPeriode();
  const enrs = await tx.query<any>(
    `SELECT e.id, e.siswa_id, e.program_id, e.level_id, e.gratis, e.privat, p.name AS program, l.nama AS level FROM enrollment e
       JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id WHERE e.siswa_id = $1 ORDER BY e.program_id`, [siswaId]);
  const tersedia = (await Promise.all(enrs.filter((e) => !isPlacement(e.level)).map((e) => bukuUntuk(tx, e.program_id, e.level_id)))).flat();
  const keputusan = periksaPilihanBuku(tersedia, b.buku ?? [], b.buku_alasan);
  await simpanPilihanBuku(tx, reg.id, keputusan);
  for (const [k, v] of keputusan) pilihan.set(k, v);
  for (const e of enrs) {
    const j = b.jadwal?.find((x) => x.program_id === e.program_id);
    // daftar kosong = sengaja ditentukan nanti; tidak dikirim sama sekali = staf belum memilih
    if (!j && (await jadwalUntuk(tx, e.program_id, e.level_id, e.privat)).length) throw invalid(`Pilih jadwal ${e.program} ${e.level}, atau tandai "Tentukan nanti".`, 'jadwal');
    await setJadwal(tx, e.id, j?.jadwal_ids ?? []);
    const r = await billEnrollment(tx, e, { periode, actor, tipe: tipe.get(e.program_id), buku: pilihan, alasanGratis: b.buku_alasan });
    if (r.bukuHabis.length) throw conflict(`Stok buku habis: ${r.bukuHabis.join(', ')}. Tambah stok di menu Buku, atau pilih "Tidak beli".`, 'buku');
    ids.push(...r.ids);
  }
  let total = 0;
  for (const id of ids) total += (await tx.query<{ jumlah: number }>('SELECT jumlah::float8 AS jumlah FROM tagihan WHERE id = $1', [id]))[0]!.jumlah;
  const dibayar = b.dibayar ?? (reg.bukti_data ? total : 0);
  // lebih bayar: minta pendaftar kirim bukti ulang atau tolak; kurang bayar: sisanya tetap jadi tagihan terbuka
  if (dibayar > total) throw conflict(`Jumlah dibayar (${dibayar}) melebihi total tagihan (${total}). Tolak atau minta bukti ulang, atau isi jumlah yang benar.`);
  if (dibayar > 0) await alokasiPembayaran(tx, ids, dibayar, { metode: b.metode ?? reg.metode ?? (reg.bukti_data ? 'transfer' : 'tunai'), catatan: `Pembayaran pendaftaran ${reg.kode}`, actor });
  return { total, dibayar };
}

/** Pendaftaran `reg` menjadi siswa aktif: biodata, akun, program, jadwal, tagihan, dan pembayaran pertamanya. */
async function terima(tx: Db, reg: any, b: DecideBody & { waive?: boolean; reason?: string }, a: { userId: string; roles: readonly Role[] }, ip?: string, noInduk?: string) {
  if (b.diskon?.some((x) => x.nominal > 0) && !can(a.roles, 'diskon_daftar', 'update')) throw forbidden('Diskon hanya boleh diberikan Front Office, Koordinator Program, Admin, atau SA.');
  if (b.waive && !can(a.roles, 'keringanan', 'update')) throw forbidden('Pembebasan biaya hanya boleh diberikan Koordinator Program, Admin, atau SA.');
  if (b.buku?.some((x) => x.pilihan === 'gratis') && !can(a.roles, 'buku_gratis', 'update')) throw forbidden('Buku gratis hanya boleh diberikan Front Office, Koordinator Program, Admin, atau SA.');
  const bebas = reg.dibebaskan || b.waive === true;
  // bukti opsional: tanpa bukti, staf menyatakan uang yang benar-benar diterima, minimal biaya registrasinya.
  // Peran yang tidak menerima uang (Staff) tidak menyatakannya; tagihannya terbuka sampai Front Office mencatat pembayarannya.
  if (can(a.roles, 'pembayaran', 'create') === null) b = { ...b, dibayar: 0 };
  else if (!bebas && !reg.bukti_data && (b.dibayar ?? 0) < Number(reg.biaya))
    throw conflict(`Belum ada bukti pembayaran. Isi jumlah yang sudah diterima, minimal biaya registrasi (Rp ${Number(reg.biaya).toLocaleString('id-ID')})${can(a.roles, 'keringanan', 'update') ? ', atau bebaskan biayanya' : ''}.`, 'dibayar');
  const picks = (await bacaPicks(tx, reg.id)).map((p) => ({ ...p, privat: p.tipe === PRIVAT }));
  await assertLevelsValid(tx, picks, true);
  const bio: Biodata = {
    nama: reg.nama, tgl_lahir: reg.tgl_lahir instanceof Date ? reg.tgl_lahir.toISOString().slice(0, 10) : String(reg.tgl_lahir).slice(0, 10),
    jenis_kelamin: reg.jenis_kelamin, alamat: reg.alamat, hp: reg.hp, email: reg.email, sekolah: reg.sekolah,
    wali_nama: reg.wali_nama, wali_hp: reg.wali_hp, wali_hubungan: reg.wali_hubungan,
    kelas_sekolah: reg.kelas_sekolah, asal_info: reg.asal_info, tujuan_kursus: reg.tujuan_kursus,
  };
  const { id: siswaId, noInduk: no_induk, emailMasuk: email_masuk } = await createSiswa(tx, bio, picks, { noInduk, passwordHash: reg.password_hash, gantiPassword: !!reg.requested_by, actorId: a.userId, ip, promosi: reg.setuju_promosi });
  const uang = await tagihanAwal(tx, { siswaId, reg, bebas, a, b, ip });
  await tx.query(
    `UPDATE registrasi SET status = 'approved', siswa_id = $2, decided_by = $3, decided_at = now(), password_hash = NULL,
            dibebaskan = $4, dibebaskan_oleh = CASE WHEN $4 AND NOT dibebaskan THEN $3 ELSE dibebaskan_oleh END, reason = $5 WHERE id = $1`,
    [reg.id, siswaId, a.userId, bebas, b.reason ?? null]);
  return { siswa_id: siswaId, no_induk, email_masuk, ...uang };
}

export function registrasiRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));
  /** Pendaftaran `r` yang boleh dilihat: Koordinator Program hanya yang memilih programnya. Yang di luar cakupan dianggap tidak ada. */
  const batasReg = (req: Request, args: unknown[]) => {
    const b = batas(actorOf(req), req.scopes!, args, { program: 'rp.program_id' });
    return b ? `EXISTS (SELECT 1 FROM registrasi_program rp WHERE rp.registrasi_id = r.id AND ${b})` : 'true';
  };
  async function cekReg(req: Request): Promise<string> {
    const id = idSchema.parse(req.params.id);
    const args: unknown[] = [id];
    if (!(await db.query(`SELECT 1 FROM registrasi r WHERE r.id = $1 AND ${batasReg(req, args)}`, args)).length) throw new AppError(404, 'NOT_FOUND', 'Pendaftaran tidak ditemukan.');
    return id;
  }
  /** Program yang dipegang bila cakupannya hanya program, untuk menyembunyikan rincian program lain. */
  const punyaSaja = (req: Request) => (req.scopes!.includes('all') ? null : actorOf(req).program_ids);
  const canView = authorize('registrasi', 'read'), canEdit = authorize('registrasi', 'update');

  const PROGRAM_LAIN = 'Pendaftaran ini juga memilih program yang tidak Anda pegang. Yang bisa memutuskan: Front Office, Admin, atau SA.';
  /** Menyetujui membuat tagihan dan mencatat uang untuk semua programnya, jadi Koordinator Program harus memegang semuanya. */
  async function semuaProgramDipegang(d: Db, req: Request, id: string) {
    const a = actorOf(req);
    return !approverPerProgram(a.roles, 'registrasi_siswa') || (await bacaPicks(d, id)).every((p) => a.program_ids.includes(p.program_id));
  }
  /** Untuk tombol di portal. `alasan` menjelaskan kenapa tidak bisa memutuskan. */
  async function wewenang(req: Request, reg: { id: string; status: string; requested_by: string | null }) {
    const a = actorOf(req);
    const chk = canDecide({ id: a.userId, roles: a.roles }, 'registrasi_siswa', reg.requested_by ?? '');
    const alasan = chk.reason === 'NOT_APPROVER' ? null : !chk.allowed ? 'Pendaftaran ini Anda input sendiri, jadi disetujui orang lain.' : (await semuaProgramDipegang(db, req, reg.id)) ? null : PROGRAM_LAIN;
    return { canDecide: chk.allowed && !alasan, alasan, canDiskon: !!can(a.roles, 'diskon_daftar', 'update'), canGratis: !!can(a.roles, 'buku_gratis', 'update'), canBebas: !!can(a.roles, 'keringanan', 'update') };
  }

  r.get('/', canView, h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const status = z.enum(['pending', 'approved', 'rejected', 'needs_revision', 'cancelled', 'all']).default('all').parse(req.query.status);
    const args: unknown[] = [];
    const w: string[] = [batasReg(req, args)];
    if (status !== 'all') { args.push(status); w.push(`r.status = $${args.length}`); }
    if (pq.q) { args.push(likePattern(pq.q)); w.push(`(r.nama ILIKE $${args.length} OR r.kode ILIKE $${args.length} ${lihatBiodata(actorOf(req).roles) ? `OR r.email ILIKE $${args.length} OR coalesce(r.hp,'') ILIKE $${args.length}` : ''})`); }
    const from = `FROM registrasi r LEFT JOIN users ru ON ru.id = r.requested_by WHERE ${w.join(' AND ')}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args);
    const items = await db.query(`SELECT ${LIST_COLS} ${from} ORDER BY ${status === 'pending' ? 'r.created_at' : 'r.created_at DESC'}, r.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    const hal = paged(items.map(saringReg(actorOf(req).roles)), n!, pq);
    // antrean yang perlu dikerjakan tetap dihitung; jumlah semua pendaftar tidak
    const antrean = status === 'pending' || status === 'needs_revision';
    res.json({ ...(antrean || tahuJumlahSiswa(actorOf(req)) || !lihatBiodata(actorOf(req).roles) ? hal : tanpaJumlah(hal)), canCreate: mayCreate(actorOf(req).roles) });
  }));

  /** Biaya, stok buku, dan jadwal untuk halaman pendaftaran di portal. Harganya sama dengan yang tampil di web publik. */
  r.get('/pilihan', authorize('registrasi', 'create'), h(async (req, res) => {
    const base = await ringkasanBiaya(db, bacaQueryPicks(req.query.picks));
    res.json({ ...base, items: await denganJadwalStok(db, base) });
  }));

  r.get('/:id', canView, h(async (req, res) => {
    const id = await cekReg(req);
    const [row] = await db.query(
      `SELECT ${LIST_COLS}, r.jenis_kelamin, r.alamat, r.sekolah, r.wali_nama, r.wali_hp, r.wali_hubungan, r.bukti_nama, r.bukti_tipe, r.kelas_sekolah, r.asal_info, r.tujuan_kursus,
              r.setuju_promosi
         FROM registrasi r LEFT JOIN users ru ON ru.id = r.requested_by WHERE r.id = $1`, [id]);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Pendaftaran tidak ditemukan.');
    const programs = await db.query(
      `SELECT rp.program_id, p.name AS program, rp.level_id, l.nama AS level, rp.tipe FROM registrasi_program rp
         JOIN programs p ON p.id = rp.program_id JOIN levels l ON l.id = rp.level_id WHERE rp.registrasi_id = $1 AND ($2::int[] IS NULL OR rp.program_id = ANY($2)) ORDER BY rp.program_id`, [id, punyaSaja(req)]);
    res.json({ item: saringReg(actorOf(req).roles)(row), programs, ...(await wewenang(req, row as { id: string; status: string; requested_by: string | null })) });
  }));

  /** Ringkasan biaya untuk pendaftaran ini (dipakai dialog persetujuan). */
  r.get('/:id/ringkasan', canView, uangSaja, h(async (req, res) => {
    const id = await cekReg(req);
    const punya = punyaSaja(req);
    const picks = (await bacaPicks(db, id)).filter((p) => !punya || punya.includes(p.program_id));
    const base = await ringkasanBiaya(db, picks);
    const [reg] = await db.query<{ biaya: number; dibebaskan: boolean; bukti: boolean; metode: MetodeBayar | null }>('SELECT biaya::float8 AS biaya, dibebaskan, metode, bukti_data IS NOT NULL AS bukti FROM registrasi WHERE id = $1', [id]);
    if (!reg) throw new AppError(404, 'NOT_FOUND', 'Pendaftaran tidak ditemukan.');
    const pilihan = await bacaPilihanBuku(db, id);
    res.json({ ...base, items: await denganJadwalStok(db, base), biaya_registrasi: reg.biaya, dibebaskan: reg.dibebaskan, ada_bukti: reg.bukti, metode: reg.metode, buku_pilihan: Object.fromEntries(pilihan) });
  }));

  r.get('/:id/bukti', canView, uangSaja, h(async (req, res) => {
    const [row] = await db.query<{ bukti_tipe: string | null; bukti_data: Buffer | null; bukti_nama: string | null }>(
      'SELECT bukti_tipe, bukti_data, bukti_nama FROM registrasi WHERE id = $1', [await cekReg(req)]);
    if (!row?.bukti_data) throw new AppError(404, 'NOT_FOUND', 'Bukti bayar belum diunggah.');
    res.set({ 'Content-Type': row.bukti_tipe!, 'Content-Disposition': `inline; filename="bukti-bayar"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    res.send(Buffer.from(row.bukti_data));
  }));

  /** Pendaftaran yang diinput staf langsung menjadi siswa, tanpa persetujuan (keputusan pemilik). */
  r.post('/', authorize('registrasi', 'create'), h(async (req, res) => {
    const a = actorOf(req);
    if (!mayCreate(a.roles)) throw forbidden('Peran Anda tidak boleh membuat pendaftaran.');
    const { waive, periode, dibayar, diskon, jadwal, buku, buku_alasan, ...isi } = portalSchema.parse(req.body);
    const { hasil, ...out } = await insertRegistrasi(db, isi, a.userId, req.ip, async (tx, id, noInduk) => {
      const [reg] = await tx.query('SELECT * FROM registrasi WHERE id = $1', [id]);
      return terima(tx, reg, { waive, periode, dibayar, diskon, jadwal, buku, buku_alasan, metode: isi.metode }, a, req.ip, noInduk);
    });
    // Staff tidak menerima nominal tagihan
    res.status(201).json({ id: out.id, kode: out.kode, siswa_id: hasil!.siswa_id, no_induk: hasil!.no_induk, email_masuk: hasil!.email_masuk, ...(lihatUang(a.roles) ? { total: hasil!.total, dibayar: hasil!.dibayar } : {}) });
  }));

  r.post('/:id/bukti', canEdit, h(async (req, res) => {
    const id = await cekReg(req);
    const b = buktiSchema.parse(req.body);
    await simpanBukti(db, id, undefined, b);
    await audit(db, { actorId: actorOf(req).userId, action: 'registrasi_bukti', entity: 'registrasi', entityId: id, ip: req.ip });
    res.status(204).end();
  }));

  r.post('/:id/decide', canEdit, h(async (req, res) => {
    const a = actorOf(req);
    const id = await cekReg(req);
    const b = z.object({ decision: z.enum(['approve', 'reject', 'revise']), reason: z.string().trim().max(500).optional(), metode: metodeBayar.optional(), ...keputusanShape,
    }).parse(req.body);
    if (b.decision !== 'approve' && !b.reason) throw new AppError(400, 'VALIDATION', 'Alasan wajib diisi untuk penolakan atau permintaan revisi.');
    await db.transaction(async (tx) => {
      const [reg] = await tx.query<any>('SELECT * FROM registrasi WHERE id = $1 FOR UPDATE', [id]);
      if (!reg) throw new AppError(404, 'NOT_FOUND', 'Pendaftaran tidak ditemukan.');
      if (reg.status !== 'pending') throw conflict('Pendaftaran ini sudah diputuskan atau perlu revisi dari pendaftar.');
      const chk = canDecide({ id: a.userId, roles: a.roles }, 'registrasi_siswa', reg.requested_by ?? '');
      if (!chk.allowed) throw forbidden(chk.reason === 'SELF_APPROVAL' ? 'Anda tidak boleh menyetujui pendaftaran buatan sendiri.' : 'Pendaftaran diputuskan Front Office, Koordinator Program, Admin, atau SA.');
      if (!(await semuaProgramDipegang(tx, req, id))) throw forbidden(PROGRAM_LAIN);
      if (b.decision === 'approve') {
        await terima(tx, reg, b, a, req.ip);
      } else {
        const st = b.decision === 'reject' ? 'rejected' : 'needs_revision';
        await tx.query(`UPDATE registrasi SET status = $2, decided_by = $3, decided_at = now(), reason = $4 ${st === 'rejected' ? ', password_hash = NULL' : ''} WHERE id = $1`, [id, st, a.userId, b.reason]);
      }
      await audit(tx, { actorId: a.userId, action: `registrasi_${b.decision}`, entity: 'registrasi', entityId: id, ip: req.ip });
    });
    res.status(204).end();
  }));

  r.post('/:id/cancel', canEdit, h(async (req, res) => {
    const a = actorOf(req);
    const id = await cekReg(req);
    const [reg] = await db.query<{ status: string; requested_by: string | null }>('SELECT status, requested_by FROM registrasi WHERE id = $1', [id]);
    if (!reg) throw new AppError(404, 'NOT_FOUND', 'Pendaftaran tidak ditemukan.');
    if (reg.status !== 'pending' && reg.status !== 'needs_revision') throw conflict('Pendaftaran ini sudah diputuskan.');
    if (reg.requested_by !== a.userId) throw forbidden('Hanya pembuat pendaftaran yang bisa membatalkannya.');
    const [batal] = await db.query(`UPDATE registrasi SET status = 'cancelled', decided_at = now(), password_hash = NULL WHERE id = $1 AND status IN ('pending','needs_revision') RETURNING id`, [id]);
    if (!batal) throw conflict('Pendaftaran ini sudah diputuskan.');
    await audit(db, { actorId: a.userId, action: 'registrasi_cancel', entity: 'registrasi', entityId: id, ip: req.ip });
    res.status(204).end();
  }));

  // pengaturan biaya & info pembayaran: Admin/SA
  r.get('/settings/all', canView, h(async (_req, res) => {
    res.json({ biaya_registrasi: Number(await getSetting(db, 'biaya_registrasi')) || 0, info_pembayaran: await getSetting(db, 'info_pembayaran'), kontak_wa: await getSetting(db, 'kontak_wa') });
  }));
  r.put('/settings/all', h(async (req, res) => {
    if (!actorOf(req).roles.some((x) => x === 'SA' || x === 'Admin')) throw forbidden();
    const b = z.object({ biaya_registrasi: z.number().int().min(0).max(100_000_000), info_pembayaran: z.string().trim().max(1000), kontak_wa: z.string().trim().regex(/^(\+?\d{8,15})?$/, 'Isi nomor saja, contoh 6281234567890').optional() }).parse(req.body);
    const lama = { biaya_registrasi: Number(await getSetting(db, 'biaya_registrasi')) || 0, info_pembayaran: await getSetting(db, 'info_pembayaran') };
    for (const [k, v] of Object.entries({ biaya_registrasi: String(b.biaya_registrasi), info_pembayaran: b.info_pembayaran, ...(b.kontak_wa !== undefined ? { kontak_wa: b.kontak_wa.replace(/^\+/, '') } : {}) }))
      await db.query(`INSERT INTO settings (key, value, updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now(), updated_by = $3`, [k, v, actorOf(req).userId]);
    await audit(db, { actorId: actorOf(req).userId, action: 'settings_update', entity: 'settings', meta: { keys: ['biaya_registrasi', 'info_pembayaran', 'kontak_wa'], ...(b.info_pembayaran !== (lama.info_pembayaran ?? '') ? { info_pembayaran: { dari: lama.info_pembayaran, menjadi: b.info_pembayaran } } : {}), ...(b.biaya_registrasi !== lama.biaya_registrasi ? { biaya_registrasi: { dari: lama.biaya_registrasi, menjadi: b.biaya_registrasi } } : {}) }, ip: req.ip });
    res.status(204).end();
  }));
  return r;
}
