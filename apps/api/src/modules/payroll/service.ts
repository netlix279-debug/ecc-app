import { BARIS_GAJI, MAKS_POTONGAN_PERSEN, ROLE_LABEL, TUGAS_UJIAN, type JenisTarifGaji, type Role, type TugasUjian } from '@ecc/shared';
import type { Db } from '../../core/db';
import { AppError, conflict } from '../../core/errors';
import { rp } from '../kas/service';
import { bulanLabel } from '../keuangan/service';
import { pertemuanAntara } from '../pertemuan/service';
import { getSetting } from '../siswa/service';
import { honorBerubah, rekeningBerubah } from './berubah';

export const plusBulan = (iso: string, n: number) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
export const akhirBulan = (iso: string) => new Date(Date.parse(plusBulan(iso, 1)) - 864e5).toISOString().slice(0, 10);
const awalBulan = (iso: string) => `${iso.slice(0, 7)}-01`;

/* ===================== PENGATURAN ===================== */
/** Persen dari upah yang dilaporkan, `batas` = upah tertinggi yang dihitung (null = tanpa batas). Diubah HR & Keuangan di Payroll. */
export interface Iuran { ecc: number; pekerja: number; batas: number | null }
export interface PengaturanGaji { insentif: Record<TugasUjian, number>; bpjs: Record<'kesehatan' | 'jht' | 'jp' | 'jkk' | 'jkm', Iuran> }
export const PENGATURAN_AWAL: PengaturanGaji = {
  insentif: { soal: 0, penguji: 0, pengawas: 0 },
  bpjs: {
    kesehatan: { ecc: 4, pekerja: 1, batas: 12_000_000 }, jht: { ecc: 3.7, pekerja: 2, batas: null }, jp: { ecc: 2, pekerja: 1, batas: 11_086_300 },
    jkk: { ecc: 0.24, pekerja: 0, batas: null }, jkm: { ecc: 0.3, pekerja: 0, batas: null },
  },
};
export async function pengaturanGaji(db: Db): Promise<PengaturanGaji> {
  const v = await getSetting(db, 'payroll');
  return v ? (JSON.parse(v) as PengaturanGaji) : PENGATURAN_AWAL;
}
const IURAN_LABEL = { kesehatan: 'BPJS Kesehatan', jht: 'BPJS Jaminan Hari Tua', jp: 'BPJS Jaminan Pensiun', jkk: 'BPJS Kecelakaan Kerja', jkm: 'BPJS Kematian' } as const;
const persenTeks = (n: number) => `${n.toLocaleString('id-ID')}%`;

/* ===================== TARIF ===================== */
export interface Tarif { pegawai_id: string; jenis: JenisTarifGaji; program_id: number | null; nominal: number; berlaku: string }
/** Nominal yang berlaku pada bulan tanggal itu. Tarif khusus program didahulukan daripada tarif umum. */
export function tarifPada(t: Tarif[], jenis: JenisTarifGaji, tanggal: string, programId?: number): number | null {
  const cocok = (p: number | null) => t.filter((x) => x.jenis === jenis && x.program_id === p && x.berlaku <= tanggal).sort((a, b) => (a.berlaku < b.berlaku ? 1 : -1))[0]?.nominal;
  return (programId === undefined ? undefined : cocok(programId)) ?? cocok(null) ?? null;
}

/* ===================== YANG BELUM DIBAYAR ===================== */
export interface JamMengajar { jadwal_id: string; tanggal: string; guru_id: string; guru: string; pengganti: boolean; menit: number; program_id: number; program: string; kelas: string }
/** Pertemuan berjalan yang absensinya terisi dan belum masuk slip mana pun. Libur dan yang ditiadakan tidak dibayar. */
export const jamBelumDibayar = (db: Db, dari: string, sampai: string) => db.query<JamMengajar>(
  `SELECT x.jadwal_id, x.tanggal::text AS tanggal, g.id AS guru_id, g.nama AS guru, x.pengganti, x.menit, p.id AS program_id, p.name AS program, p.name || ' ' || l.nama || ' ' || replace(left(j.jam_mulai::text, 5), ':', '.') AS kelas
     FROM (SELECT a.jadwal_id, a.tanggal, coalesce(pt.guru_pengganti_id, (array_agg(a.guru_id) FILTER (WHERE a.guru_id IS NOT NULL))[1]) AS guru_id, pt.id IS NOT NULL AS pengganti, max(a.menit) AS menit
             FROM absensi a LEFT JOIN pertemuan pt ON pt.jadwal_id = a.jadwal_id AND pt.tanggal = a.tanggal
            WHERE a.tanggal BETWEEN $1::date AND $2::date AND (pt.id IS NULL OR pt.guru_pengganti_id IS NOT NULL)
              AND NOT EXISTS (SELECT 1 FROM kegiatan k WHERE k.jenis = 'libur' AND k.aktif AND a.tanggal BETWEEN k.tanggal_mulai AND k.tanggal_selesai)
              AND NOT EXISTS (SELECT 1 FROM payroll_jam pj WHERE pj.jadwal_id = a.jadwal_id AND pj.tanggal = a.tanggal)
            GROUP BY a.jadwal_id, a.tanggal, pt.id, pt.guru_pengganti_id
           HAVING bool_or(a.status = 'hadir') OR NOT (SELECT jp.privat FROM jadwal jp WHERE jp.id = a.jadwal_id)) x
     JOIN jadwal j ON j.id = x.jadwal_id JOIN guru g ON g.id = coalesce(x.guru_id, j.guru_id) JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id
    WHERE x.menit > 0 ORDER BY x.tanggal, j.jam_mulai, x.jadwal_id`, [dari, sampai]);

interface TugasUnit { petugas_id: string; user_id: string; nama: string; tugas: TugasUjian; ujian: string; tanggal: string; naskah: number; siswa_id: string | null; menunjuk_sendiri: boolean; kelas_sendiri: boolean }
/** Potongan SQL: jadwal `j` termasuk kelas yang diujikan di ujian `u`, jadi ujiannya menggantikan kelas itu. */
export const kelasUjian = (j = 'j', u = 'u') => `(${j}.program_id = ${u}.program_id AND (${u}.level_id IS NULL OR ${j}.level_id = ${u}.level_id)
  AND (NOT EXISTS (SELECT 1 FROM ujian_jadwal ukx WHERE ukx.ujian_id = ${u}.id) OR EXISTS (SELECT 1 FROM ujian_jadwal ukx WHERE ukx.ujian_id = ${u}.id AND ukx.jadwal_id = ${j}.id)))`;
/**
 * Tugas ujian yang sudah selesai dan belum masuk slip mana pun. Pembuat soal: naskah ditandai selesai. Penguji: nilai siswanya terisi. Pengawas: kehadirannya ditandai.
 * Mengawas kelas sendiri pada jam kelas itu dibayar sebagai honor mengajar saja, jadi tidak ada di sini.
 */
const tugasBelumDibayar = (db: Db, dari: string, sampai: string) => db.query<TugasUnit>(
  `SELECT x.petugas_id, x.user_id, us.name AS nama, x.tugas, u.nama AS ujian, x.tanggal::text AS tanggal, x.naskah, x.siswa_id, coalesce(x.ditunjuk_oleh = x.user_id, false) AS menunjuk_sendiri,
          x.siswa_id IS NOT NULL AND EXISTS (SELECT 1 FROM enrollment e JOIN jadwal j ON j.program_id = e.program_id AND j.level_id = e.level_id AND j.status = 'approved' JOIN guru g ON g.id = j.guru_id AND g.user_id = x.user_id
             WHERE e.siswa_id = x.siswa_id AND e.program_id = u.program_id AND ${kelasUjian()}) AS kelas_sendiri
     FROM (SELECT up.id AS petugas_id, up.ujian_id, up.user_id, up.tugas, up.naskah, up.ditunjuk_oleh, NULL::uuid AS siswa_id, CASE up.tugas WHEN 'soal' THEN (up.selesai_at AT TIME ZONE 'Asia/Jakarta')::date ELSE ux.tanggal END AS tanggal
             FROM ujian_petugas up JOIN ujian ux ON ux.id = up.ujian_id WHERE up.tugas <> 'penguji' AND up.selesai_at IS NOT NULL
           UNION ALL
           SELECT up.id, up.ujian_id, up.user_id, up.tugas, up.naskah, up.ditunjuk_oleh, xp.siswa_id, ux.tanggal
             FROM ujian_petugas up JOIN ujian ux ON ux.id = up.ujian_id JOIN ujian_peserta xp ON xp.penguji_id = up.id AND xp.nilai IS NOT NULL WHERE up.tugas = 'penguji') x
     JOIN ujian u ON u.id = x.ujian_id JOIN users us ON us.id = x.user_id
    WHERE x.tanggal BETWEEN $1::date AND $2::date
      AND NOT EXISTS (SELECT 1 FROM payroll_insentif pi WHERE pi.petugas_id = x.petugas_id AND pi.siswa_id IS NOT DISTINCT FROM x.siswa_id)
      AND NOT (x.tugas = 'pengawas' AND u.jam_mulai IS NOT NULL AND EXISTS (
        SELECT 1 FROM jadwal j LEFT JOIN pertemuan pt ON pt.jadwal_id = j.id AND pt.tanggal = u.tanggal JOIN guru g ON g.id = coalesce(pt.guru_pengganti_id, j.guru_id)
         WHERE g.user_id = x.user_id AND j.status = 'approved' AND (pt.id IS NULL OR pt.guru_pengganti_id IS NOT NULL) AND j.hari = extract(isodow FROM u.tanggal) AND u.tanggal BETWEEN j.tanggal_mulai AND j.tanggal_selesai
           AND j.jam_mulai < u.jam_selesai AND j.jam_selesai > u.jam_mulai AND ${kelasUjian()}
           AND NOT EXISTS (SELECT 1 FROM kegiatan k WHERE k.jenis = 'libur' AND k.aktif AND u.tanggal BETWEEN k.tanggal_mulai AND k.tanggal_selesai)))
    ORDER BY x.tanggal, u.nama, x.tugas`, [dari, sampai]);

/* ===================== HITUNG ===================== */
export interface Payroll { id: string; bulan: string; status: 'disiapkan' | 'diajukan' | 'disetujui'; diajukan_oleh: string | null; umum_at: string | null; principal_at: string | null }
export async function kunciPayroll(tx: Db, id: string): Promise<Payroll> {
  const [p] = await tx.query<Payroll>('SELECT id, bulan::text AS bulan, status, diajukan_oleh, umum_at, principal_at FROM payroll WHERE id = $1 FOR UPDATE', [id]);
  if (!p) throw new AppError(404, 'NOT_FOUND', 'Payroll tidak ditemukan.');
  return p;
}
export function harusDisiapkan(p: Payroll) {
  if (p.status !== 'disiapkan') throw conflict(p.status === 'diajukan' ? 'Payroll ini sedang menunggu persetujuan, jadi tidak bisa diubah.' : 'Slip yang sudah terbit tidak bisa diubah. Perbaiki lewat baris koreksi di bulan berikutnya.');
}
/** Hitungan dimulai dari payroll pertama yang pernah dibuka: yang terjadi sebelum itu sudah dibayar dengan cara lama. */
const awalHitung = async (db: Db, bulan: string) => (await db.query<{ awal: string }>('SELECT coalesce(min(bulan), $1::date)::text AS awal FROM payroll', [bulan]))[0]!.awal;

interface PegawaiHitung {
  id: string; user_id: string; guru_id: string | null; nama: string; jabatan: string | null; roles: Role[]; mulai: string; selesai: string | null; bank: string | null; no_rekening: string | null; atas_nama: string | null;
  bpjs_kesehatan: boolean; bpjs_tk: boolean; bpjs_jp: boolean; bpjs_dasar: number | null;
}
interface BarisBaru { slip_id: string; arah: 'tambah' | 'kurang' | 'perusahaan'; jenis: string; keterangan: string; hitungan: string | null; jumlah: number; pinjaman_id: string | null; tanda: string | null; urutan: number }
const jamTeks = (menit: number) => `${(Math.round((menit / 60) * 100) / 100).toLocaleString('id-ID')} jam`;

/**
 * Menghitung ulang seluruh baris otomatis satu payroll yang sedang disiapkan. Baris yang ditulis HR & Keuangan tidak disentuh.
 * Barisnya sudah dikunci pemanggil, jadi hitungan yang dijalankan bersamaan berurutan.
 */
export async function hitungPayroll(tx: Db, p: Payroll) {
  harusDisiapkan(p);
  const akhir = akhirBulan(p.bulan), awal = await awalHitung(tx, p.bulan);
  const lama = '(SELECT id FROM payroll_slip WHERE payroll_id = $1)';
  await tx.query(`DELETE FROM payroll_jam WHERE slip_id IN ${lama}`, [p.id]);
  await tx.query(`DELETE FROM payroll_insentif WHERE slip_id IN ${lama}`, [p.id]);
  await tx.query(`DELETE FROM payroll_baris WHERE otomatis AND slip_id IN ${lama}`, [p.id]);
  // akun yang baru punya data guru sesudah data gajinya dibuat
  await tx.query('UPDATE payroll_pegawai pg SET guru_id = g.id FROM guru g WHERE g.user_id = pg.user_id AND pg.guru_id IS NULL AND NOT EXISTS (SELECT 1 FROM payroll_pegawai x WHERE x.guru_id = g.id)');

  const pegawai = await tx.query<PegawaiHitung>(
    `SELECT pg.id, pg.user_id, pg.guru_id, u.name AS nama, pg.jabatan, pg.mulai::text AS mulai, pg.selesai::text AS selesai, pg.bank, pg.no_rekening, pg.atas_nama, pg.bpjs_kesehatan, pg.bpjs_tk, pg.bpjs_jp, pg.bpjs_dasar::float8 AS bpjs_dasar,
            ARRAY(SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id ORDER BY r.id)::text[] AS roles
       FROM payroll_pegawai pg JOIN users u ON u.id = pg.user_id ORDER BY u.name, pg.id`);
  const tarif = await tx.query<Tarif>('SELECT pegawai_id, jenis, program_id::int AS program_id, nominal::float8 AS nominal, berlaku::text AS berlaku FROM payroll_tarif WHERE berlaku <= $1::date', [akhir]);
  const pinjaman = await tx.query<{ id: string; pegawai_id: string; keterangan: string; jumlah: number; cicilan: number; dibayar: number; kali: number }>(
    `SELECT pj.id, pj.pegawai_id, pj.keterangan, pj.jumlah::float8 AS jumlah, pj.cicilan::float8 AS cicilan, coalesce(sum(b.jumlah), 0)::float8 AS dibayar, count(b.id)::int AS kali
       FROM payroll_pinjaman pj LEFT JOIN payroll_baris b ON b.pinjaman_id = pj.id WHERE NOT pj.batal AND pj.mulai <= $1::date GROUP BY pj.id ORDER BY pj.created_at`, [p.bulan]);
  const jatahTerpakai = await tx.query<{ pegawai_id: string; bulan: string; menit: number }>(
    `SELECT s.pegawai_id, date_trunc('month', pj.tanggal)::date::text AS bulan, sum(pj.menit_jatah)::int AS menit FROM payroll_jam pj JOIN payroll_slip s ON s.id = pj.slip_id WHERE pj.menit_jatah > 0 GROUP BY 1, 2`);
  const jam = await jamBelumDibayar(tx, awal, akhir), tugas = await tugasBelumDibayar(tx, awal, akhir), atur = await pengaturanGaji(tx);
  const slipLama = await tx.query<{ id: string; pegawai_id: string; manual: boolean }>('SELECT s.id, s.pegawai_id, EXISTS (SELECT 1 FROM payroll_baris b WHERE b.slip_id = s.id) AS manual FROM payroll_slip s WHERE s.payroll_id = $1', [p.id]);

  // `slip_id` diisi setelah semua slip disimpan sekaligus
  type Milik<T = Record<string, unknown>> = T & { pegawai_id: string };
  const slipBaru: object[] = [], slipHapus: string[] = [], baris: Milik<Omit<BarisBaru, 'slip_id'>>[] = [], jamBaru: Milik[] = [], insentifBaru: Milik[] = [];
  for (const g of pegawai) {
    const t = tarif.filter((x) => x.pegawai_id === g.id);
    const bekerja = g.mulai <= akhir && (!g.selesai || g.selesai >= p.bulan);
    const isi: Omit<BarisBaru, 'slip_id' | 'urutan'>[] = [];
    const tulis = (x: Partial<BarisBaru> & Pick<BarisBaru, 'jenis' | 'keterangan' | 'jumlah'>) => isi.push({ arah: 'tambah', hitungan: null, pinjaman_id: null, tanda: null, ...x });
    const susulan = (bulan: string) => (bulan < p.bulan ? ` (susulan ${bulanLabel(bulan)})` : '');

    const pokok = bekerja ? tarifPada(t, 'gaji_pokok', p.bulan) ?? 0 : 0, tetap = bekerja ? tarifPada(t, 'tunjangan', p.bulan) ?? 0 : 0;
    if (pokok) tulis({ jenis: 'gaji_pokok', keterangan: 'Gaji pokok', jumlah: pokok });
    if (tetap) tulis({ jenis: 'tunjangan_tetap', keterangan: 'Tunjangan tetap', jumlah: tetap });

    // jatah jam dipakai berurutan menurut tanggal, per bulan mengajarnya
    const sisaJatah = new Map<string, number>();
    const jamSaya: (JamMengajar & { menit_jatah: number; tarif: number; jumlah: number })[] = [];
    for (const m of jam.filter((x) => x.guru_id === g.guru_id)) {
      const b = awalBulan(m.tanggal);
      if (!sisaJatah.has(b)) sisaJatah.set(b, Math.max(0, (tarifPada(t, 'jatah_jam', b) ?? 0) * 60 - (jatahTerpakai.find((x) => x.pegawai_id === g.id && x.bulan === b)?.menit ?? 0)));
      const dariJatah = Math.min(m.menit, sisaJatah.get(b)!), perJam = tarifPada(t, 'honor_jam', b, m.program_id);
      if (dariJatah < m.menit && !perJam) continue; // tarifnya belum diisi: tampil di peringatan dan dibayar setelah ada tarifnya
      sisaJatah.set(b, sisaJatah.get(b)! - dariJatah);
      jamSaya.push({ ...m, menit_jatah: dariJatah, tarif: perJam ?? 0, jumlah: Math.round(((m.menit - dariJatah) * (perJam ?? 0)) / 60) });
    }
    const kelompok = <T>(xs: T[], kunci: (x: T) => string) => [...xs.reduce((m, x) => m.set(kunci(x), [...(m.get(kunci(x)) ?? []), x]), new Map<string, T[]>()).values()];
    const dibayar = jamSaya.filter((x) => x.menit > x.menit_jatah), jatah = jamSaya.filter((x) => x.menit_jatah > 0);
    for (const k of kelompok(jatah, (x) => x.tanggal.slice(0, 7)))
      tulis({ jenis: 'honor', keterangan: `Mengajar yang termasuk gaji pokok${susulan(awalBulan(k[0]!.tanggal))}`, hitungan: jamTeks(k.reduce((n, x) => n + x.menit_jatah, 0)), jumlah: 0 });
    for (const k of kelompok(dibayar, (x) => [x.pengganti, x.tanggal.slice(0, 7), x.program_id, x.tarif, x.menit - x.menit_jatah].join('|')).sort((a, b) => Number(a[0]!.pengganti) - Number(b[0]!.pengganti))) {
      const x = k[0]!;
      tulis({ jenis: 'honor', keterangan: `${x.pengganti ? 'Honor sebagai pengganti' : 'Honor mengajar'} ${x.program}${susulan(awalBulan(x.tanggal))}`, hitungan: `${k.length} pertemuan × ${jamTeks(x.menit - x.menit_jatah)} × ${rp(x.tarif)}`, jumlah: k.reduce((n, y) => n + y.jumlah, 0) });
    }

    const tugasSaya: { petugas_id: string; siswa_id: string | null; jumlah: number }[] = [];
    for (const k of kelompok(tugas.filter((x) => x.user_id === g.user_id), (x) => x.petugas_id)) {
      const x = k[0]!, tarifUnit = tarifPada(t, `insentif_${x.tugas}`, awalBulan(x.tanggal)) ?? atur.insentif[x.tugas];
      if (!tarifUnit) continue;
      const n = x.tugas === 'soal' ? x.naskah : k.length;
      for (const y of k) tugasSaya.push({ petugas_id: y.petugas_id, siswa_id: y.siswa_id, jumlah: x.tugas === 'soal' ? tarifUnit * n : tarifUnit });
      const tanda = [x.menunjuk_sendiri && 'Ditunjuk oleh dirinya sendiri', k.some((y) => y.kelas_sendiri) && 'Menguji siswa kelasnya sendiri'].filter(Boolean).join('. ');
      tulis({ jenis: 'insentif', keterangan: `${TUGAS_UJIAN[x.tugas]} ${x.ujian}${susulan(awalBulan(x.tanggal))}`, hitungan: `${n} ${{ soal: 'naskah', penguji: 'siswa', pengawas: 'ujian' }[x.tugas]} × ${rp(tarifUnit)}`, jumlah: tarifUnit * n, tanda: tanda || null });
    }

    if (bekerja) {
      const dasar = g.bpjs_dasar ?? pokok + tetap;
      const ikut = (['kesehatan', 'jht', 'jp', 'jkk', 'jkm'] as const).filter((k) => (k === 'kesehatan' ? g.bpjs_kesehatan : k === 'jp' ? g.bpjs_jp : g.bpjs_tk));
      for (const [arah, siapa] of [['kurang', 'pekerja'], ['perusahaan', 'ecc']] as const) for (const k of ikut) {
        const i = atur.bpjs[k], upah = Math.min(dasar, i.batas ?? Infinity), jumlah = Math.round((upah * i[siapa]) / 100);
        if (jumlah) tulis({ arah, jenis: 'bpjs', keterangan: IURAN_LABEL[k], hitungan: `${persenTeks(i[siapa])} × ${rp(upah)}`, jumlah });
      }
    }
    const kasbon = pinjaman.filter((x) => x.pegawai_id === g.id && x.cicilan > 0 && x.jumlah > x.dibayar);
    const ada = slipLama.find((x) => x.pegawai_id === g.id);
    // yang sudah berhenti hanya mendapat slip bila masih ada yang harus dibayarkan
    if (!bekerja && !isi.length && !ada?.manual) { if (ada) slipHapus.push(ada.id); continue; }
    for (const x of kasbon) {
      const jumlah = Math.min(x.cicilan, x.jumlah - x.dibayar), sisa = x.jumlah - x.dibayar - jumlah;
      tulis({ arah: 'kurang', jenis: 'cicilan', keterangan: `Cicilan kasbon: ${x.keterangan}`, hitungan: `Cicilan ${x.kali + 1} dari ${x.kali + 1 + Math.ceil(sisa / x.cicilan)}, ${sisa ? `sisa ${rp(sisa)}` : 'lunas'}`, jumlah, pinjaman_id: x.id });
    }

    const jabatan = g.jabatan || g.roles.map((r) => ROLE_LABEL[r]).join(', ') || 'Pegawai';
    slipBaru.push({ pegawai_id: g.id, nama: g.nama, jabatan, bank: g.bank, no_rekening: g.no_rekening, atas_nama: g.atas_nama, oleh_sa: g.roles.includes('Principal') });
    isi.forEach((x, i) => baris.push({ ...x, pegawai_id: g.id, urutan: i }));
    for (const x of jamSaya) jamBaru.push({ jadwal_id: x.jadwal_id, tanggal: x.tanggal, pegawai_id: g.id, kelas: x.kelas, pengganti: x.pengganti, menit: x.menit, menit_jatah: x.menit_jatah, tarif: x.tarif, jumlah: x.jumlah });
    for (const x of tugasSaya) insentifBaru.push({ ...x, pegawai_id: g.id });
  }
  if (slipHapus.length) await tx.query('DELETE FROM payroll_slip WHERE id = ANY($1::uuid[])', [slipHapus]);
  const slip = new Map(!slipBaru.length ? [] : (await tx.query<{ id: string; pegawai_id: string }>(
    `INSERT INTO payroll_slip (payroll_id, pegawai_id, nama, jabatan, bank, no_rekening, atas_nama, oleh_sa)
     SELECT $1, x.* FROM jsonb_to_recordset($2::jsonb) AS x(pegawai_id uuid, nama text, jabatan text, bank text, no_rekening text, atas_nama text, oleh_sa boolean)
     ON CONFLICT (payroll_id, pegawai_id) DO UPDATE SET nama = EXCLUDED.nama, jabatan = EXCLUDED.jabatan, bank = EXCLUDED.bank, no_rekening = EXCLUDED.no_rekening, atas_nama = EXCLUDED.atas_nama, oleh_sa = EXCLUDED.oleh_sa
     RETURNING id, pegawai_id`, [p.id, JSON.stringify(slipBaru)])).map((x) => [x.pegawai_id, x.id] as const));
  const berslip = (xs: { pegawai_id: string }[]) => JSON.stringify(xs.map((x) => ({ ...x, slip_id: slip.get(x.pegawai_id) })));
  if (baris.length) await tx.query(
    `INSERT INTO payroll_baris (slip_id, arah, jenis, keterangan, hitungan, jumlah, pinjaman_id, tanda, urutan, otomatis)
     SELECT slip_id, arah, jenis, keterangan, hitungan, jumlah, pinjaman_id, tanda, urutan, true FROM jsonb_to_recordset($1::jsonb) AS x(slip_id uuid, arah text, jenis text, keterangan text, hitungan text, jumlah bigint, pinjaman_id uuid, tanda text, urutan int)`, [berslip(baris)]);
  if (jamBaru.length) await tx.query(
    `INSERT INTO payroll_jam (jadwal_id, tanggal, slip_id, kelas, pengganti, menit, menit_jatah, tarif, jumlah)
     SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(jadwal_id uuid, tanggal date, slip_id uuid, kelas text, pengganti boolean, menit int, menit_jatah int, tarif bigint, jumlah bigint)`, [berslip(jamBaru)]);
  if (insentifBaru.length) await tx.query(
    'INSERT INTO payroll_insentif (slip_id, petugas_id, siswa_id, jumlah) SELECT slip_id, petugas_id, siswa_id, jumlah FROM jsonb_to_recordset($1::jsonb) AS x(slip_id uuid, petugas_id uuid, siswa_id uuid, jumlah bigint)', [berslip(insentifBaru)]);
}
/** Dipanggil setelah data gaji, tarif, kasbon, atau pengaturan berubah, supaya yang sedang disiapkan selalu memakai angka terbaru. */
export async function segarkanDraft(tx: Db) {
  const [d] = await tx.query<{ id: string }>(`SELECT id FROM payroll WHERE status = 'disiapkan'`);
  if (!d) return;
  const p = await kunciPayroll(tx, d.id);
  if (p.status === 'disiapkan') await hitungPayroll(tx, p);
}

/* ===================== JUMLAH ===================== */
export interface JumlahSlip { id: string; pegawai_id: string; nama: string; jabatan: string; bank: string | null; no_rekening: string | null; atas_nama: string | null; oleh_sa: boolean; dilihat_at: string | null; tambah: number; kurang: number; bersih: number; perusahaan: number; tanda: boolean; saya: boolean }
/** `saya` = slip milik akun `$2`. */
export const SLIP_SQL = `SELECT s.id, s.pegawai_id, s.nama, s.jabatan, s.bank, s.no_rekening, s.atas_nama, s.oleh_sa, s.dilihat_at, b.tambah, b.kurang, b.tambah - b.kurang AS bersih, b.perusahaan, b.tanda, pg.user_id = $2::uuid AS saya
  FROM payroll_slip s JOIN payroll_pegawai pg ON pg.id = s.pegawai_id
  CROSS JOIN LATERAL (SELECT coalesce(sum(jumlah) FILTER (WHERE arah = 'tambah'), 0)::float8 AS tambah, coalesce(sum(jumlah) FILTER (WHERE arah = 'kurang'), 0)::float8 AS kurang,
    coalesce(sum(jumlah) FILTER (WHERE arah = 'perusahaan'), 0)::float8 AS perusahaan, coalesce(bool_or(tanda IS NOT NULL), false) AS tanda FROM payroll_baris WHERE slip_id = s.id) b`;
/** Uang yang benar-benar keluar untuk gaji: diterima pegawai, pajak, dan iuran BPJS dari kedua pihak. Cicilan dan potongan lain tetap di ECC. */
export async function totalKeluar(db: Db, payrollId: string): Promise<number> {
  const [x] = await db.query<{ n: number }>(
    `SELECT coalesce(sum(CASE WHEN b.arah = 'kurang' THEN CASE WHEN b.jenis IN ('pajak','bpjs') THEN 0 ELSE -b.jumlah END ELSE b.jumlah END), 0)::float8 AS n FROM payroll_baris b JOIN payroll_slip s ON s.id = b.slip_id WHERE s.payroll_id = $1`, [payrollId]);
  return x!.n;
}
export const lewatBatas = (x: Pick<JumlahSlip, 'tambah' | 'kurang'>) => x.kurang * 100 > x.tambah * MAKS_POTONGAN_PERSEN;
export const labelBaris = (jenis: string) => BARIS_GAJI[jenis as keyof typeof BARIS_GAJI] ?? null;

/** Akunnya sudah nonaktif atau dihapus, tetapi gajinya masih terus dihitung karena tanggal berhentinya kosong. Memakai alias `pg` dan `u`. */
export const PERLU_BERHENTI = `(pg.id IS NOT NULL AND pg.selesai IS NULL AND u.status = 'inactive')`;

/* ===================== YANG PERLU DIPERIKSA SEBELUM DIAJUKAN ===================== */
export async function peringatan(db: Db, p: Payroll) {
  const akhir = akhirBulan(p.bulan), awal = await awalHitung(db, p.bulan);
  const [jam, tugas, pertemuan, pegawai, atur, berubah, rekening] = await Promise.all([
    jamBelumDibayar(db, awal, akhir), tugasBelumDibayar(db, awal, akhir), pertemuanAntara(db, null, awal, akhir, true),
    db.query<{ user_id: string; guru_id: string | null; nama: string; mulai: string; selesai: string | null; rekening: boolean; honor: boolean; pokok: boolean; perlu_berhenti: boolean }>(
      `SELECT pg.user_id, coalesce(pg.guru_id, g.id) AS guru_id, u.name AS nama, pg.mulai::text AS mulai, pg.selesai::text AS selesai, pg.no_rekening IS NOT NULL AS rekening, ${PERLU_BERHENTI} AS perlu_berhenti,
              EXISTS (SELECT 1 FROM payroll_tarif t WHERE t.pegawai_id = pg.id AND t.jenis = 'honor_jam') AS honor, EXISTS (SELECT 1 FROM payroll_tarif t WHERE t.pegawai_id = pg.id AND t.jenis = 'gaji_pokok' AND t.nominal > 0) AS pokok
         FROM payroll_pegawai pg JOIN users u ON u.id = pg.user_id LEFT JOIN guru g ON g.user_id = pg.user_id ORDER BY u.name`),
    pengaturanGaji(db), honorBerubah(db, p.bulan), rekeningBerubah(db, 'SELECT pegawai_id, nama, bank, no_rekening FROM payroll_slip WHERE payroll_id = $1', p.id),
  ]);
  const per = <T>(xs: T[], kunci: (x: T) => string) => Object.entries(xs.reduce<Record<string, number>>((o, x) => ({ ...o, [kunci(x)]: (o[kunci(x)] ?? 0) + 1 }), {})).map(([nama, n]) => ({ nama, n }));
  const punya = (guruId: string) => pegawai.find((x) => x.guru_id === guruId);
  const petugas = [...new Map(tugas.map((x) => [x.petugas_id, x])).values()];
  return {
    honor_berubah: berubah, rekening_berubah: rekening,
    belum_absensi: pertemuan.filter((x) => x.siswa > 0).map((x) => ({ tanggal: x.tanggal, guru: x.guru, kelas: `${x.program} ${x.level} ${x.jam_mulai.replace(':', '.')}` })),
    guru_tanpa_data: per(jam.filter((x) => !punya(x.guru_id)), (x) => x.guru),
    // guru bergaji pokok tanpa tarif honor memang dibayar lewat gaji pokoknya saja
    tanpa_tarif: per(jam.filter((x) => { const g = punya(x.guru_id); return g && !g.honor && !g.pokok; }), (x) => x.guru),
    // tarifnya ada, tetapi pertemuannya baru tercatat sesudah dihitung atau tarifnya mulai berlaku sesudahnya
    jam_tertinggal: per(jam.filter((x) => punya(x.guru_id)?.honor), (x) => x.guru),
    petugas_tanpa_data: per(petugas.filter((x) => !pegawai.some((g) => g.user_id === x.user_id)), (x) => x.nama),
    insentif_belum_diisi: [...new Set(petugas.filter((x) => !atur.insentif[x.tugas] && pegawai.some((g) => g.user_id === x.user_id)).map((x) => TUGAS_UJIAN[x.tugas]))],
    tengah_bulan: pegawai.filter((x) => x.pokok && ((x.mulai > p.bulan && x.mulai <= akhir) || (x.selesai && x.selesai >= p.bulan && x.selesai < akhir))).map((x) => x.nama),
    perlu_berhenti: pegawai.filter((x) => x.perlu_berhenti && x.mulai <= akhir).map((x) => x.nama),
    tanpa_rekening: pegawai.filter((x) => !x.rekening && x.mulai <= akhir && (!x.selesai || x.selesai >= p.bulan)).map((x) => x.nama),
  };
}
