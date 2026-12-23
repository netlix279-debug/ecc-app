import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { forbidden } from '../../core/errors';
import { h } from '../../core/http';
import { authorize } from '../../core/rbac';
import { siswaScopeSql } from '../../core/scope';
import { getSetting } from '../siswa/service';
import { pesertaJadwal } from '../siswa/jadwal';
import { listResetRequests } from '../auth/reset';

const KATEGORI = ['course_fee', 'buku', 'ujian', 'registrasi'] as const;
type Kat = (typeof KATEGORI)[number];
const zero = (): Record<Kat | 'total', number> => ({ course_fee: 0, buku: 0, ujian: 0, registrasi: 0, total: 0 });
const WIB = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;

/**
 * Pengakuan pendapatan (akrual) per bulan: course fee dibagi rata ke bulan yang dicakup, buku saat tagihan dibuat,
 * ujian pada bulan ujian, registrasi saat tagihannya dibuat (pendaftaran lama tanpa tagihan: saat diverifikasi). Kas = uang yang benar-benar diterima (tanggal pembayaran).
 */
const AKRUAL_SQL = `
  SELECT bln::text AS bln, kat, sum(amt)::float8 AS amt FROM (
    SELECT (date_trunc('month', t.periode_mulai) + make_interval(months => g))::date AS bln, 'course_fee'::text AS kat, t.jumlah::float8 / t.periode_bulan AS amt
      FROM tagihan t, generate_series(0, 23) g WHERE t.jenis = 'course_fee' AND NOT t.batal AND g < t.periode_bulan
    UNION ALL SELECT date_trunc('month', (t.created_at AT TIME ZONE 'Asia/Jakarta'))::date, 'buku', t.jumlah FROM tagihan t WHERE t.jenis = 'buku' AND NOT t.batal
    UNION ALL SELECT date_trunc('month', COALESCE(u.tanggal, (t.created_at AT TIME ZONE 'Asia/Jakarta')::date))::date, 'ujian', t.jumlah FROM tagihan t LEFT JOIN ujian u ON u.id = t.ujian_id WHERE t.jenis = 'ujian' AND NOT t.batal
    UNION ALL SELECT date_trunc('month', (t.created_at AT TIME ZONE 'Asia/Jakarta'))::date, 'registrasi', t.jumlah FROM tagihan t WHERE t.jenis = 'registrasi' AND NOT t.batal
    UNION ALL SELECT date_trunc('month', (decided_at AT TIME ZONE 'Asia/Jakarta'))::date, 'registrasi', biaya FROM registrasi rg WHERE status = 'approved' AND NOT dibebaskan AND biaya > 0 AND NOT EXISTS (SELECT 1 FROM tagihan tg WHERE tg.siswa_id = rg.siswa_id AND tg.jenis = 'registrasi')
  ) x WHERE bln >= $1::date AND bln <= $2::date GROUP BY bln, kat`;
const KAS_SQL = `
  SELECT bln::text AS bln, kat, sum(amt)::float8 AS amt FROM (
    SELECT date_trunc('month', p.tanggal)::date AS bln, t.jenis AS kat, p.jumlah::float8 AS amt FROM pembayaran p JOIN tagihan t ON t.id = p.tagihan_id
    UNION ALL SELECT date_trunc('month', (decided_at AT TIME ZONE 'Asia/Jakarta'))::date, 'registrasi', biaya FROM registrasi rg WHERE status = 'approved' AND NOT dibebaskan AND biaya > 0 AND NOT EXISTS (SELECT 1 FROM tagihan tg WHERE tg.siswa_id = rg.siswa_id AND tg.jenis = 'registrasi')
  ) x WHERE bln >= $1::date AND bln <= $2::date GROUP BY bln, kat`;

export function dashboardRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  r.get('/keuangan', authorize('dashboard_keuangan', 'read'), h(async (req, res) => {
    const q = z.object({ bulan: z.string().regex(/^\d{4}-\d{2}$/).optional() }).parse(req.query);
    const [{ now }] = await db.query<{ now: string }>(`SELECT to_char(${WIB}, 'YYYY-MM') AS now`) as any;
    const bulan = q.bulan ?? now;
    const [{ start, end }] = await db.query<{ start: string; end: string }>(
      `SELECT (($1 || '-01')::date - interval '5 months')::date::text AS start, ($1 || '-01')::date::text AS "end"`, [bulan]) as any;
    const [ak, ks] = await Promise.all([db.query<{ bln: string; kat: Kat; amt: number }>(AKRUAL_SQL, [start, end]), db.query<{ bln: string; kat: Kat; amt: number }>(KAS_SQL, [start, end])]);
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
         FROM (SELECT t.jatuh_tempo::text AS jatuh_tempo, (t.jumlah - COALESCE((SELECT sum(jumlah) FROM pembayaran p WHERE p.tagihan_id = t.id),0))::float8 AS sisa
                 FROM tagihan t WHERE NOT t.batal) t WHERE t.sisa > 0`);
    res.json({
      bulan, bulan_ini: { akrual: A[bulan] ?? zero(), kas: K[bulan] ?? zero() },
      seri: months.map((m) => ({ bulan: m, akrual: A[m]!.total, kas: K[m]!.total })),
      piutang: { total: piutang!.total, jumlah_tagihan: piutang!.n, lewat_jatuh_tempo: { jumlah_tagihan: piutang!.lewat_n, total: piutang!.lewat_total } },
    });
  }));

  r.get('/siswa', authorize('dashboard_siswa', 'read'), h(async (req, res) => {
    const args: unknown[] = [];
    const sc = siswaScopeSql(req, 's', args);
    const scW = sc ? `AND ${sc}` : '';
    const [tot] = await db.query<{ aktif: number }>(`SELECT count(*)::int AS aktif FROM siswa s WHERE s.status = 'active' ${scW}`, args);
    const perProgram = await db.query(
      `SELECT p.name AS program, count(DISTINCT s.id)::int AS siswa FROM enrollment e JOIN siswa s ON s.id = e.siswa_id AND s.status = 'active' ${scW} JOIN programs p ON p.id = e.program_id
        WHERE e.status = 'active' GROUP BY p.id, p.name ORDER BY p.id`, args);
    const abs = await db.query<{ status: string; n: number }>(
      `SELECT a.status, count(*)::int AS n FROM absensi a JOIN siswa s ON s.id = a.siswa_id WHERE a.tanggal >= ${WIB} - 30 ${scW} GROUP BY a.status`, args);
    const absensi = { hadir: 0, izin: 0, sakit: 0, alpa: 0 } as Record<string, number>;
    for (const a of abs) absensi[a.status] = a.n;
    const total = Object.values(absensi).reduce((x, y) => x + y, 0);
    const nilai = await db.query(
      `SELECT p.name AS program, l.nama AS level, round(avg(n.nilai), 1)::float8 AS rata_rata, count(DISTINCT n.siswa_id)::int AS siswa
         FROM nilai n JOIN siswa s ON s.id = n.siswa_id ${scW} JOIN komponen_nilai k ON k.id = n.komponen_id JOIN levels l ON l.id = k.level_id JOIN programs p ON p.id = l.program_id
        GROUP BY p.id, p.name, l.id, l.nama, l.urutan ORDER BY p.id, l.urutan LIMIT 30`, args);
    const alpa = await db.query(
      `SELECT s.nama, s.no_induk, count(*)::int AS alpa FROM absensi a JOIN siswa s ON s.id = a.siswa_id WHERE a.status = 'alpa' AND a.tanggal >= ${WIB} - 30 ${scW}
        GROUP BY s.id, s.nama, s.no_induk ORDER BY alpa DESC, s.nama LIMIT 5`, args);
    const showPending = req.scope === 'all';
    const [pending] = showPending ? await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM registrasi WHERE status IN ('pending','needs_revision')`) : [undefined];
    res.json({
      siswa_aktif: tot!.aktif, per_program: perProgram, registrasi_menunggu: pending?.n ?? null,
      absensi: { ...absensi, total, persen_hadir: total ? Math.round((absensi.hadir! / total) * 1000) / 10 : null }, nilai_per_level: nilai, sering_alpa: alpa,
    });
  }));

  /** Beranda guru: kelas yang ia ajar hari ini (termasuk sebagai pengganti) dan pertemuan 14 hari terakhir yang absensinya belum diisi. */
  r.get('/guru', h(async (req, res) => {
    if (!req.auth!.roles.includes('Guru')) throw forbidden();
    const rows = await db.query<{ hari_ini: boolean; terisi: boolean; siswa: number }>(
      `SELECT j.id AS jadwal_id, d.tgl::date::text AS tanggal, d.tgl::date = ${WIB} AS hari_ini, left(j.jam_mulai::text, 5) AS jam_mulai, left(j.jam_selesai::text, 5) AS jam_selesai,
              p.name AS program, l.nama AS level, r.kode AS ruang, CASE WHEN gp.id IS NOT NULL THEN g.nama END AS menggantikan,
              EXISTS (SELECT 1 FROM absensi a WHERE a.jadwal_id = j.id AND a.tanggal = d.tgl::date) AS terisi,
              (SELECT count(DISTINCT s.id)::int FROM enrollment e JOIN siswa s ON s.id = e.siswa_id
                WHERE e.program_id = j.program_id AND e.level_id = j.level_id AND e.status = 'active' AND s.status = 'active' AND d.tgl::date >= e.mulai AND ${pesertaJadwal('j.id', 'd.tgl')}) AS siswa
         FROM jadwal j JOIN guru g ON g.id = j.guru_id JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id JOIN ruang r ON r.id = j.ruang_id
         CROSS JOIN LATERAL generate_series(greatest(j.tanggal_mulai, ${WIB} - 14)::timestamp, least(j.tanggal_selesai, ${WIB})::timestamp, interval '1 day') AS d(tgl)
         LEFT JOIN pertemuan pt ON pt.jadwal_id = j.id AND pt.tanggal = d.tgl::date LEFT JOIN guru gp ON gp.id = pt.guru_pengganti_id
        WHERE j.status = 'approved' AND extract(isodow FROM d.tgl) = j.hari
          AND CASE WHEN pt.id IS NULL THEN g.user_id = $1 ELSE coalesce(gp.user_id = $1, false) END
          AND NOT EXISTS (SELECT 1 FROM kegiatan k WHERE k.jenis = 'libur' AND k.aktif AND d.tgl::date BETWEEN k.tanggal_mulai AND k.tanggal_selesai)
        ORDER BY d.tgl DESC, j.jam_mulai`, [req.auth!.userId]);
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

  /** Jumlah pekerjaan yang menunggu tindakan pengguna ini (untuk badge menu dan kartu "Perlu tindakan"). */
  r.get('/antrean', h(async (req, res) => {
    const roles = req.auth!.roles as string[];
    const uid = req.auth!.userId;
    const sa = roles.includes('SA');
    const approver = sa || roles.includes('Admin');
    const staff = approver || roles.includes('Staff');
    const n = async (sql: string, args: unknown[] = []) => Number(((await db.query<{ n: number }>(sql, args))[0] as any)?.n ?? 0);
    // Admin tidak bisa memutuskan pengajuannya sendiri (kecuali SA), jadi tidak dihitung sebagai antrean.
    const out = {
      registrasi: staff ? await n(`SELECT count(*)::int AS n FROM registrasi WHERE status = 'pending'`) : 0,
      approval: approver ? await n(`SELECT count(*)::int AS n FROM approval_requests WHERE status = 'pending' AND ($2::boolean OR requested_by IS DISTINCT FROM $1::uuid)`, [uid, sa]) : 0,
      perubahan_siswa: approver ? await n(`SELECT count(*)::int AS n FROM siswa_perubahan WHERE status = 'pending'`) : 0,
      pesan: approver ? await n(`SELECT count(*)::int AS n FROM pesan WHERE status = 'pending' AND jenis = 'umum' AND ($2::boolean OR created_by IS DISTINCT FROM $1::uuid)`, [uid, sa]) : 0,
      klaim_bayar: staff ? await n(`SELECT count(*)::int AS n FROM pembayaran_klaim WHERE status = 'pending'`) : 0,
      blast_tagihan: approver ? await n(`SELECT count(*)::int AS n FROM pesan WHERE status = 'pending' AND jenis = 'tagihan' AND ($2::boolean OR created_by IS DISTINCT FROM $1::uuid)`, [uid, sa]) : 0,
      reset_password: approver ? (await listResetRequests(db, req.auth!)).length : 0,
    };
    res.json(out);
  }));

  return r;
}
