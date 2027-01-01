import { approverPerProgram, can, canApproveOwn, isApprover, PORTAL_ROLES, scopesOf, type ApprovalObject, type Module, type Scope } from '@ecc/shared';
import { pertemuanSejakMulai } from '../keuangan/coding';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { forbidden } from '../../core/errors';
import { h } from '../../core/http';
import { authorize } from '../../core/rbac';
import { batas, batasEnrollment, batasJadwal, batasSiswa, batasTagihan, enrollmentGuru } from '../../core/scope';
import { petugasBelumDitandai } from '../akademik/petugas';
import { batasUjian } from '../akademik/routes';
import { angkaDashboard } from '../alert/angka';
import { audit } from '../../core/audit';
import { listApprovable } from '../approval/engine';
import { batasPutusPegawai } from '../cuti/routes';
import { antreanPengeluaran } from '../kas/pengeluaran';
import { belumDitutup, PENGELUARAN_BULANAN, tutupSampai } from '../kas/service';
import { masihGratis, privatHampirHabis, TAGIHAN_SEDIKIT_SQL } from '../keuangan/service';
import { antreanPayroll } from '../payroll/routes';
import { siswaBertagihanHariIni } from './hari-ini';
import { laporanSiswaRoutes } from './siswa-laporan';
import { sedangCuti } from '../siswa/jadwal';
import { jumlahTanpaPengganti } from '../cuti/service';
import { getSetting } from '../siswa/service';
import { absensiBelumDisimpan, hariIniWib, pertemuanAntara, pertemuanTerakhir } from '../pertemuan/service';
import { AKRUAL_BARIS } from './akrual';
import { dashboardKoordinator } from './koordinator';
import { laporanPrincipal, rincianUang } from './laporan';
import { listResetRequests } from '../auth/reset';

const KATEGORI = ['course_fee', 'buku', 'ujian', 'registrasi', 'lainnya'] as const;
type Kat = (typeof KATEGORI)[number];
const zero = (): Record<Kat | 'total', number> => ({ course_fee: 0, buku: 0, ujian: 0, registrasi: 0, lainnya: 0, total: 0 });
const plusBulan = (iso: string, n: number) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
const WIB = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;

const AKRUAL_SQL = `SELECT bln::text AS bln, kat, sum(amt)::float8 AS amt FROM (${AKRUAL_BARIS}) x WHERE bln >= $1::date AND bln <= $2::date GROUP BY bln, kat`;
const KAS_SQL = `
  SELECT bln::text AS bln, kat, sum(amt)::float8 AS amt FROM (
    SELECT date_trunc('month', p.tanggal_buku)::date AS bln, t.jenis AS kat, p.jumlah::float8 AS amt FROM pembayaran p JOIN tagihan t ON t.id = p.tagihan_id
    UNION ALL SELECT date_trunc('month', (decided_at AT TIME ZONE 'Asia/Jakarta'))::date, 'registrasi', biaya FROM registrasi rg WHERE status = 'approved' AND NOT dibebaskan AND biaya > 0 AND NOT EXISTS (SELECT 1 FROM tagihan tg WHERE tg.siswa_id = rg.siswa_id AND tg.jenis = 'registrasi' AND tg.created_at <= rg.decided_at)
  ) x WHERE bln >= $1::date AND bln <= $2::date GROUP BY bln, kat`;

export function dashboardRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  r.get('/keuangan', authorize('dashboard_keuangan', 'read'), h(async (req, res) => {
    const q = z.object({ bulan: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() }).parse(req.query);
    const [{ now }] = await db.query<{ now: string }>(`SELECT to_char(${WIB}, 'YYYY-MM') AS now`) as any;
    const bulan = q.bulan ?? now;
    const [{ start, end }] = await db.query<{ start: string; end: string }>(
      `SELECT (($1 || '-01')::date - interval '5 months')::date::text AS start, ($1 || '-01')::date::text AS "end"`, [bulan]) as any;
    const [ak, ks, keluar] = await Promise.all([db.query<{ bln: string; kat: Kat; amt: number }>(AKRUAL_SQL, [start, end]), db.query<{ bln: string; kat: Kat; amt: number }>(KAS_SQL, [start, end]),
      db.query<{ bln: string; kategori: string; total: number }>(PENGELUARAN_BULANAN, [start, new Date(Date.parse(plusBulan(end, 1)) - 864e5).toISOString().slice(0, 10)])]);
    const keluarBulan = (m: string) => keluar.filter((x) => x.bln.slice(0, 7) === m);
    const totalKeluar = (m: string) => keluarBulan(m).reduce((n, x) => n + x.total, 0);
    const months: string[] = [];
    for (let i = 0; i < 6; i++) { const d = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1 + i, 1)); months.push(d.toISOString().slice(0, 7)); }
    const agg = (rows: typeof ak) => {
      const per: Record<string, ReturnType<typeof zero>> = Object.fromEntries(months.map((m) => [m, zero()]));
      for (const x of rows) { const m = String(x.bln).slice(0, 7); const b = per[m]; if (b && KATEGORI.includes(x.kat)) { b[x.kat] += x.amt; b.total += x.amt; } }
      for (const b of Object.values(per)) for (const k of Object.keys(b) as (keyof typeof b)[]) b[k] = Math.round(b[k]);
      return per;
    };
    const A = agg(ak), K = agg(ks);
    const [piutang] = await db.query<{ total: number; n: number; lewat_n: number; lewat_total: number }>(
      `SELECT COALESCE(sum(t.sisa),0)::float8 AS total, count(*)::int AS n,
              count(*) FILTER (WHERE t.jatuh_tempo::date < ${WIB})::int AS lewat_n, COALESCE(sum(t.sisa) FILTER (WHERE t.jatuh_tempo::date < ${WIB}),0)::float8 AS lewat_total
         FROM (SELECT t.jatuh_tempo::text AS jatuh_tempo, (t.jumlah - COALESCE(p.total, 0))::float8 AS sisa
                 FROM tagihan t LEFT JOIN (SELECT tagihan_id, sum(jumlah) AS total FROM pembayaran GROUP BY tagihan_id) p ON p.tagihan_id = t.id WHERE NOT t.batal) t WHERE t.sisa > 0`);
    res.json({
      ...(await rincianUang(db, bulan)),
      bulan, bulan_ini: { akrual: A[bulan] ?? zero(), kas: K[bulan] ?? zero() },
      seri: months.map((m) => ({ bulan: m, akrual: A[m]!.total, kas: K[m]!.total, pengeluaran: totalKeluar(m) })),
      pengeluaran: { total: totalKeluar(bulan), per_kategori: keluarBulan(bulan).filter((x) => x.total !== 0).map(({ kategori, total }) => ({ kategori, total })).sort((x, y) => y.total - x.total) },
      piutang: { total: piutang!.total, jumlah_tagihan: piutang!.n, lewat_jatuh_tempo: { jumlah_tagihan: piutang!.lewat_n, total: piutang!.lewat_total } },
    });
  }));

  /** Laporan dan bahan keputusan. Untuk Principal, SA, dan Admin (keputusan pemilik). */
  r.get('/principal', authorize('dashboard_principal', 'read'), h(async (req, res) => {
    const q = z.object({ bulan: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() }).parse(req.query);
    res.json(await laporanPrincipal(db, q.bulan ?? hariIniWib().slice(0, 7), await angkaDashboard(db)));
  }));
  /** Berkasnya disusun di browser dari laporan yang sudah terbuka; di sini hanya dicatat siapa yang mengunduh atau mencetak. */
  r.post('/principal/unduh', authorize('dashboard_principal', 'read'), h(async (req, res) => {
    const b = z.object({ bulan: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), cara: z.enum(['csv', 'cetak']) }).parse(req.body);
    await audit(db, { actorId: req.auth!.userId, action: 'unduh_laporan_principal', entity: 'laporan', meta: b, ip: req.ip });
    res.status(204).end();
  }));

  /** Beranda Koordinator Program dan Koordinator Level: siapa yang perlu ditindaklanjuti, tanpa nominal uang. */
  r.get('/koordinator', authorize('dashboard_koordinator', 'read'), h(async (req, res) => {
    res.json(await dashboardKoordinator(db, req.auth!, req.scopes!, await angkaDashboard(db)));
  }));

  r.get('/siswa', authorize('dashboard_siswa', 'read'), h(async (req, res) => {
    const auth = req.auth!, scopes = req.scopes!;
    // tiap kueri punya daftar parameter sendiri, dan angkanya hanya dari program, level, atau kelas yang dipegang, bukan dari program lain yang diikuti siswanya
    const isi = (f: (args: unknown[]) => string | null) => { const args: unknown[] = []; const b = f(args); return { w: b ? `AND ${b}` : '', args }; };
    const siswa = isi((x) => batasSiswa(auth, scopes, 's', x)), enr = isi((x) => batasEnrollment(auth, scopes, x));
    const abs30 = isi((x) => batas(auth, scopes, x, { program: 'j.program_id', level: 'j.level_id', kelas: (p) => `EXISTS (SELECT 1 FROM guru ga WHERE ga.id = j.guru_id AND ga.user_id = ${p})` }));
    const nil = isi((x) => batas(auth, scopes, x, { program: 'l.program_id', level: 'l.id',
      kelas: (p) => `EXISTS (SELECT 1 FROM enrollment e WHERE e.siswa_id = s.id AND e.status = 'active' AND e.level_id = k.level_id AND ${enrollmentGuru(p)})` }));
    const [tot] = await db.query<{ aktif: number; cuti: number }>(`SELECT count(*)::int AS aktif, count(*) FILTER (WHERE ${sedangCuti('s.id', WIB)})::int AS cuti FROM siswa s WHERE s.status = 'active' ${siswa.w}`, siswa.args);
    const perProgram = await db.query(
      `SELECT p.name AS program, count(DISTINCT s.id)::int AS siswa FROM enrollment e JOIN siswa s ON s.id = e.siswa_id AND s.status = 'active' JOIN programs p ON p.id = e.program_id
        WHERE e.status = 'active' ${enr.w} GROUP BY p.id, p.name ORDER BY p.id`, enr.args);
    const abs = await db.query<{ status: string; n: number }>(
      `SELECT a.status, count(*)::int AS n FROM absensi a JOIN jadwal j ON j.id = a.jadwal_id WHERE a.tanggal >= ${WIB} - 30 ${abs30.w} GROUP BY a.status`, abs30.args);
    const absensi = { hadir: 0, izin: 0, sakit: 0, alpa: 0 } as Record<string, number>;
    for (const a of abs) absensi[a.status] = a.n;
    const total = Object.values(absensi).reduce((x, y) => x + y, 0);
    const nilai = await db.query(
      `SELECT p.name AS program, l.nama AS level, round(avg(n.nilai), 1)::float8 AS rata_rata, count(DISTINCT n.siswa_id)::int AS siswa
         FROM nilai n JOIN siswa s ON s.id = n.siswa_id JOIN komponen_nilai k ON k.id = n.komponen_id JOIN levels l ON l.id = k.level_id JOIN programs p ON p.id = l.program_id WHERE true ${nil.w}
        GROUP BY p.id, p.name, l.id, l.nama, l.urutan ORDER BY p.id, l.urutan LIMIT 30`, nil.args);
    const alpa = await db.query(
      `SELECT s.nama, s.no_induk, count(*)::int AS alpa FROM absensi a JOIN siswa s ON s.id = a.siswa_id JOIN jadwal j ON j.id = a.jadwal_id WHERE a.status = 'alpa' AND a.tanggal >= ${WIB} - 30 ${abs30.w}
        GROUP BY s.id, s.nama, s.no_induk ORDER BY alpa DESC, s.nama LIMIT 5`, abs30.args);
    const lihatReg = scopesOf(auth.roles, 'registrasi', 'read');
    const reg = isi((x) => batas(auth, lihatReg, x, { program: 'rp.program_id' }));
    const [pending] = lihatReg.length ? await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM registrasi r WHERE r.status IN ('pending','needs_revision') ${reg.w ? `AND EXISTS (SELECT 1 FROM registrasi_program rp WHERE rp.registrasi_id = r.id ${reg.w})` : ''}`, reg.args) : [undefined];
    res.json({
      siswa_aktif: tot!.aktif, siswa_cuti: tot!.cuti, per_program: perProgram, registrasi_menunggu: pending?.n ?? null,
      absensi: { ...absensi, total, persen_hadir: total ? Math.round((absensi.hadir! / total) * 1000) / 10 : null }, nilai_per_level: nilai, sering_alpa: alpa,
    });
  }));

  /** Beranda guru: kelas yang ia ajar hari ini (termasuk sebagai pengganti) dan pertemuan 14 hari terakhir yang absensinya belum diisi. */
  r.get('/guru', h(async (req, res) => {
    if (!req.auth!.roles.includes('Guru')) throw forbidden();
    const rows = await pertemuanTerakhir(db, { program_ids: [], level_ids: [], userId: req.auth!.userId });
    res.json({ hari_ini: rows.filter((x) => x.hari_ini), belum: rows.filter((x) => !x.hari_ini && !x.terisi && x.siswa > 0) });
  }));

  /** Langkah menyiapkan portal untuk pertama kali. Setiap langkah tercentang sendiri dari datanya. */
  r.get('/persiapan', h(async (req, res) => {
    if (!req.auth!.roles.some((x) => x === 'SA' || x === 'Admin')) throw forbidden();
    const [d] = await db.query<Record<string, boolean>>(
      `SELECT EXISTS (SELECT 1 FROM ruang WHERE aktif) AS ruang,
              EXISTS (SELECT 1 FROM levels WHERE status = 'approved' AND nama <> 'Placement Test') AS level,
              EXISTS (SELECT 1 FROM guru WHERE status = 'approved') AS guru,
              EXISTS (SELECT 1 FROM jadwal WHERE status = 'approved' AND tanggal_selesai >= ${WIB}) AS jadwal,
              EXISTS (SELECT 1 FROM tarif) AS tarif, EXISTS (SELECT 1 FROM buku WHERE status = 'approved') AS buku`);
    res.json({ pembayaran: !!(await getSetting(db, 'info_pembayaran'))?.trim(), whatsapp: !!(await getSetting(db, 'kontak_wa'))?.trim(), ...d });
  }));

  /**
   * Isi beranda per peran. Tiap bagian hanya diisi bila perannya boleh membaca data itu, sebatas program atau levelnya; selain itu null.
   * Beranda yang berbeda per peran muncul dari hak aksesnya, jadi tidak ada daftar peran di sini.
   */
  r.get('/ringkasan', h(async (req, res) => {
    const auth = req.auth!;
    if (!auth.roles.some((x) => PORTAL_ROLES.includes(x))) throw forbidden();
    const hak = (m: Module): Scope[] => scopesOf(auth.roles, m, 'read');
    /** Menjalankan `f` bila modulnya boleh dibaca. */
    const bila = async <T>(m: Module, f: (scopes: Scope[], args: unknown[]) => Promise<T>): Promise<T | null> => { const s = hak(m); return s.length ? f(s, []) : null; };
    const dan = (b: string | null) => (b ? `AND ${b}` : '');

    // rekap uang: yang memegang dashboard keuangan. Kasir hanya uang hari ini setelah tutup buku; koordinator melihat jumlah siswa, bukan nominal (keputusan pemilik)
    const rekapUang = hak('dashboard_keuangan').length > 0, kasir = auth.roles.includes('FrontOffice');
    // yang menghitung uang loket baru melihat angka sistem setelah hari ini ditutup, supaya hitungannya tidak mengikuti angka itu
    const sudahTutup = !rekapUang && kasir && ((await tutupSampai(db)) ?? '') >= hariIniWib();

    const uang = !rekapUang && !sudahTutup ? null : bila('pembayaran', async (s, args) => {
      const b = dan(batasTagihan(auth, s, args));
      const rows = await db.query<{ metode: string; jenis: string; total: number; n: number }>(
        `SELECT p.metode, t.jenis, sum(p.jumlah)::float8 AS total, (count(*) FILTER (WHERE p.jumlah > 0))::int AS n FROM pembayaran p JOIN (${TAGIHAN_SEDIKIT_SQL}) t ON t.id = p.tagihan_id WHERE p.tanggal_buku = ${WIB} ${b} GROUP BY p.metode, t.jenis`, args);
      const per = (k: 'metode' | 'jenis') => Object.entries(rows.reduce<Record<string, number>>((o, x) => ({ ...o, [x[k]]: (o[x[k]] ?? 0) + x.total }), {})).map(([nama, total]) => ({ nama, total })).sort((x, y) => y.total - x.total);
      return { total: rows.reduce((n, x) => n + x.total, 0), jumlah: rows.reduce((n, x) => n + x.n, 0), per_metode: per('metode'), per_jenis: per('jenis') };
    });
    const ujian = bila('ujian', async (s, args) => {
      const b = dan(batasUjian(auth, s, args));
      return db.query(
        `SELECT u.id, u.nama, u.jenis, p.name AS program, l.nama AS level, u.tanggal::text AS tanggal, left(u.jam_mulai::text, 5) || '-' || left(u.jam_selesai::text, 5) AS jam, (SELECT ru.kode FROM ruang ru WHERE ru.id = u.ruang_id) AS ruang,
                (SELECT count(*)::int FROM ujian_peserta x WHERE x.ujian_id = u.id) AS peserta
           FROM ujian u JOIN programs p ON p.id = u.program_id LEFT JOIN levels l ON l.id = u.level_id
          WHERE u.aktif AND u.tanggal BETWEEN ${WIB} AND ${WIB} + 30 ${b} ORDER BY u.tanggal, u.jam_mulai, u.nama LIMIT 5`, args);
    });
    const perLevel = bila('dashboard_siswa', async (s, args) => {
      const b = dan(batasEnrollment(auth, s, args));
      return db.query(
        `SELECT p.name AS program, l.nama AS level, count(DISTINCT s.id)::int AS siswa FROM enrollment e JOIN siswa s ON s.id = e.siswa_id AND s.status = 'active' JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
          WHERE e.status = 'active' ${b} GROUP BY p.id, p.name, l.id, l.nama, l.urutan ORDER BY p.id, l.urutan`, args);
    });
    const pendaftaran = bila('registrasi', async (s, args) => {
      const b = batas(auth, s, args, { program: 'rp.program_id' });
      const [x] = await db.query(
        `SELECT count(*) FILTER (WHERE r.status = 'pending')::int AS menunggu, count(*) FILTER (WHERE r.status = 'needs_revision')::int AS revisi,
                count(*) FILTER (WHERE r.status = 'approved' AND (r.decided_at AT TIME ZONE 'Asia/Jakarta')::date >= date_trunc('month', ${WIB})::date)::int AS disetujui_bulan_ini
           FROM registrasi r ${b ? `WHERE EXISTS (SELECT 1 FROM registrasi_program rp WHERE rp.registrasi_id = r.id AND ${b})` : ''}`, args);
      return hak('dashboard_siswa').length ? x : { ...x, disetujui_bulan_ini: null }; // rekap bulanan bukan untuk Front Office dan Staff
    });
    // guru punya daftar kelasnya sendiri di /guru
    const kelas = bila('jadwal', async (s) => {
      const luas = s.filter((x) => x !== 'own');
      if (!luas.length) return null;
      const hari = hariIniWib();
      return (await pertemuanAntara(db, batasJadwal(auth, luas), hari, hari)).filter((x) => !x.libur && !x.ditiadakan)
        .map((x) => ({ jadwal_id: x.jadwal_id, jam_mulai: x.jam_mulai, jam_selesai: x.jam_selesai, program: x.program, level: x.level, guru: x.guru, ruang: x.ruang, siswa: x.siswa, terisi: x.terisi }));
    });
    const [uang_hari_ini, ujian_dekat, siswa_per_level, daftar, kelas_hari_ini, siswa_bertagihan] = await Promise.all([uang, ujian, perLevel, pendaftaran, kelas, siswaBertagihanHariIni(db, auth)]);
    res.json({ uang_hari_ini, ujian_dekat, siswa_per_level, pendaftaran: daftar, kelas_hari_ini, siswa_bertagihan });
  }));

  laporanSiswaRoutes(db, r);

  /** Jumlah pekerjaan yang menunggu tindakan pengguna ini (untuk badge menu dan kartu "Perlu tindakan"). Hanya yang benar-benar boleh ia putuskan. */
  r.get('/antrean', h(async (req, res) => {
    const a = req.auth!, uid = a.userId;
    const n = async (sql: string, args: unknown[] = []) => Number(((await db.query<{ n: number }>(sql, args))[0] as any)?.n ?? 0);
    /** Syarat "bukan buatan sendiri", kecuali bagi yang boleh menyetujui buatannya. */
    const bukanSendiri = (objek: ApprovalObject, kolom: string, args: unknown[]) => { if (canApproveOwn(a.roles, objek)) return ''; args.push(uid); return `AND ${kolom} IS DISTINCT FROM $${args.length}::uuid`; };
    const hitung = async (objek: ApprovalObject, f: (args: unknown[]) => string) => { if (!isApprover(a.roles, objek)) return 0; const args: unknown[] = []; return n(f(args), args); };
    const milikProgram = (args: unknown[]) => { args.push(a.program_ids); return `$${args.length}::int[]`; };
    const pesan = (objek: 'pesan' | 'blast_tagihan', jenis: string) => hitung(objek, (args) =>
      `SELECT count(*)::int AS n FROM pesan WHERE status = 'pending' AND jenis = '${jenis}' ${bukanSendiri(objek, 'created_by', args)} ${approverPerProgram(a.roles, objek) ? `AND program_ids <> '{}' AND program_ids::int[] <@ ${milikProgram(args)}` : ''}`);
    const siswaDiurus = (args: unknown[]) => batasSiswa(a, scopesOf(a.roles, 'siswa', 'update').filter((x) => x !== 'own'), 's', args) ?? 'true';
    const ubahJadwal = scopesOf(a.roles, 'jadwal', 'update'), periksaBayar = scopesOf(a.roles, 'pembayaran', 'update');
    // hanya bagi yang boleh mengisi absensi baru: guru untuk kelasnya, SA, Admin, dan Staff untuk semua kelas
    const isiAbsensi = scopesOf(a.roles, 'absensi', 'create');
    const klaim = async () => { const args: unknown[] = []; const b = batasTagihan(a, periksaBayar, args); return n(`SELECT count(*)::int AS n FROM pembayaran_klaim k JOIN (${TAGIHAN_SEDIKIT_SQL}) t ON t.id = k.tagihan_id WHERE k.status = 'pending' ${b ? `AND ${b}` : ''}`, args); };
    /** Program siswa aktif yang memenuhi `syarat` dan boleh ditagih akun ini. */
    const enrollmentPerlu = async (syarat: string) => {
      const args: unknown[] = [], cakupan = scopesOf(a.roles, 'tagihan', 'create');
      if (!cakupan.length) return 0;
      const b = batas(a, cakupan, args, { program: 'e.program_id' });
      return n(`SELECT count(*)::int AS n FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE e.status = 'active' AND s.status = 'active' AND ${syarat} ${b ? `AND ${b}` : ''}`, args);
    };
    const out = {
      ...(await antreanPengeluaran(db, a)),
      ...(await antreanPayroll(db, a)),
      stok_opname: await hitung('stok_opname', (args) => `SELECT count(*)::int AS n FROM opname_buku o WHERE o.status = 'pending' ${bukanSendiri('stok_opname', 'o.diajukan_oleh', args)} ${approverPerProgram(a.roles, 'stok_opname') ? `AND o.program_id = ANY(${milikProgram(args)})` : ''}`),
      petugas_ujian: await petugasBelumDitandai(db, a),
      koreksi_kas: await hitung('koreksi_kas', (args) => `SELECT count(*)::int AS n FROM koreksi_kas WHERE status = 'pending' ${bukanSendiri('koreksi_kas', 'requested_by', args)}`),
      selisih_kas: await hitung('selisih_kas', (args) => `SELECT count(*)::int AS n FROM tutup_buku WHERE status = 'perlu_diperiksa' ${bukanSendiri('selisih_kas', 'ditutup_oleh', args)}`),
      tutup_buku: can(a.roles, 'tutup_buku', 'create') ? await belumDitutup(db) : 0,
      registrasi: await hitung('registrasi_siswa', (args) => `SELECT count(*)::int AS n FROM registrasi r WHERE r.status = 'pending' ${bukanSendiri('registrasi_siswa', 'r.requested_by', args)}
        ${approverPerProgram(a.roles, 'registrasi_siswa') ? `AND NOT EXISTS (SELECT 1 FROM registrasi_program rp WHERE rp.registrasi_id = r.id AND rp.program_id <> ALL (${milikProgram(args)}))` : ''}`),
      approval: isApprover(a.roles, 'buku') ? (await listApprovable(db, a)).total : 0,
      gratis_habis: await enrollmentPerlu(`${masihGratis('e')} AND ${pertemuanSejakMulai('e')} >= e.pertemuan_gratis`),
      privat_habis: await enrollmentPerlu(privatHampirHabis('e')),
      tarif: await hitung('tarif', (args) => `SELECT count(*)::int AS n FROM tarif_usulan WHERE status = 'pending' ${bukanSendiri('tarif', 'requested_by', args)}`),
      perubahan_siswa: await hitung('ubah_data_siswa', (args) => `SELECT count(*)::int AS n FROM siswa_perubahan c JOIN siswa s ON s.id = c.siswa_id WHERE c.status = 'pending' AND ${siswaDiurus(args)}`),
      pesan: await pesan('pesan', 'umum'),
      cuti: await hitung('cuti_siswa', (args) => `SELECT count(*)::int AS n FROM cuti_siswa c JOIN siswa s ON s.id = c.siswa_id WHERE c.status = 'pending' AND ${siswaDiurus(args)}`)
        + await hitung('cuti_pegawai', (args) => `SELECT count(*)::int AS n FROM cuti_pegawai c WHERE c.status = 'pending' ${bukanSendiri('cuti_pegawai', 'c.user_id', args)} AND ${batasPutusPegawai(a, args)}`),
      // izinnya sama dengan mengatur guru pengganti di /pertemuan
      pengganti: ubahJadwal.length ? await jumlahTanpaPengganti(db, ubahJadwal.includes('all') ? null : a.program_ids) : 0,
      klaim_bayar: periksaBayar.length ? await klaim() : 0,
      blast_tagihan: await pesan('blast_tagihan', 'tagihan'),
      reset_password: can(a.roles, 'access', 'update') ? (await listResetRequests(db, a)).length : 0,
      absensi: isiAbsensi.length ? await absensiBelumDisimpan(db, batasJadwal(a, isiAbsensi)) : 0,
    };
    res.json(out);
  }));

  return r;
}
