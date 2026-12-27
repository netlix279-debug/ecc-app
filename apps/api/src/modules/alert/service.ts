import { ALERT_JENIS, can, isApprover, scopesOf, type JenisAlert, type Module, type Role, type Scope } from '@ecc/shared';
import type { Db } from '../../core/db';
import type { AuthContext } from '../../core/rbac';
import { batas, batasEnrollment, batasTagihan } from '../../core/scope';
import { batasUjian } from '../akademik/routes';
import { TAGIHAN_SQL } from '../keuangan/service';
import { siswaSeringAbsen } from '../pertemuan/service';
import { termasukUjian } from '../siswa/jadwal';

const WIB = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;

export interface AturanAlert { id: string; jenis: JenisAlert; aktif: boolean; batas: number | null; batas2: number | null; peran: Role[] }
/** Satu masalah = satu baris. `kunci` sama untuk masalah yang sama walau muncul dari beberapa aturan. */
export interface ItemAlert { jenis: JenisAlert; kunci: string; teks: string; ke: string; penting?: boolean }

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const tgl = (iso: string) => `${Number(iso.slice(8, 10))} ${BULAN[Number(iso.slice(5, 7)) - 1]}`;

/** Data yang boleh dilihat penerima aturan: cakupan dari perannya yang disebut di aturan itu. */
interface Penerima { auth: AuthContext; peran: Role[] }
const dan = (b: string | null) => (b ? `AND ${b}` : '');
const cakupan = (p: Penerima, m: Module): Scope[] => scopesOf(p.peran, m, 'read').filter((x) => x !== 'own');

type Pencari = (db: Db, a: AturanAlert, p: Penerima) => Promise<ItemAlert[]>;

const CARI: Record<JenisAlert, Pencari> = {
  /** Buku level berikutnya (urutan sesudahnya di program yang sama) dikurangi siswa yang sudah membelinya. Beberapa ujian digabung per judul, karena stoknya sama. */
  async buku_ujian(db, a, p) {
    const args: unknown[] = [a.batas];
    const b = dan(batas(p.auth, cakupan(p, 'buku'), args, { program: 'b.program_id', level: 'b.level_id' }));
    const rows = await db.query<{ id: string; judul: string; stok: number; siswa: number; ujian: string; tanggal: string }>(
      `SELECT b.id, b.judul, b.stok, count(DISTINCT s.id)::int AS siswa, (array_agg(u.nama ORDER BY u.tanggal, u.nama))[1] AS ujian, min(u.tanggal)::text AS tanggal
         FROM ujian u JOIN enrollment e ON e.status = 'active' AND ${termasukUjian()} JOIN siswa s ON s.id = e.siswa_id AND s.status = 'active' JOIN levels l ON l.id = e.level_id AND l.nama <> 'Placement Test'
         JOIN LATERAL (SELECT x.id FROM levels x WHERE x.program_id = l.program_id AND x.status = 'approved' AND x.nama <> 'Placement Test' AND NOT x.privat AND x.urutan > l.urutan ORDER BY x.urutan, x.nama LIMIT 1) nl ON true
         JOIN buku b ON b.level_id = nl.id AND b.status = 'approved'
        WHERE u.aktif AND u.jenis = 'ujian' AND u.tanggal BETWEEN ${WIB} AND ${WIB} + $1::int
          AND NOT EXISTS (SELECT 1 FROM tagihan t WHERE t.siswa_id = s.id AND t.buku_id = b.id AND NOT t.batal) ${b}
        GROUP BY b.id, b.judul, b.stok HAVING b.stok < count(DISTINCT s.id) ORDER BY min(u.tanggal), b.judul`, args);
    return rows.map((x) => ({ jenis: a.jenis, kunci: `buku:${x.id}`, ke: '/buku', teks: `Buku kurang ${x.siswa - x.stok}: ${x.judul}, stok ${x.stok} untuk ${x.siswa} siswa yang akan ikut ${x.ujian} (${tgl(x.tanggal)}).` }));
  },

  async stok_buku(db, a, p) {
    const args: unknown[] = [a.batas];
    const b = dan(batas(p.auth, cakupan(p, 'buku'), args, { program: 'b.program_id', level: 'b.level_id' }));
    const rows = await db.query<{ id: string; judul: string; stok: number }>(`SELECT b.id, b.judul, b.stok FROM buku b WHERE b.status = 'approved' AND b.harga_jual IS NOT NULL AND b.stok < $1::int ${b} ORDER BY b.stok, b.judul LIMIT 100`, args);
    return rows.map((x) => ({ jenis: a.jenis, kunci: `buku:${x.id}`, ke: '/buku', teks: x.stok > 0 ? `Stok buku tinggal ${x.stok}: ${x.judul}.` : `Stok buku habis: ${x.judul}.` }));
  },

  async siswa_absen(db, a, p) {
    const rows = await siswaSeringAbsen(db, { berturut: a.batas!, kali: a.batas2 }, (args) => batasEnrollment(p.auth, cakupan(p, 'absensi'), args));
    return rows.map((x) => ({ jenis: a.jenis, kunci: `absen:${x.siswa_id}:${x.program}`, ke: '/absensi',
      teks: `${x.nama} (${x.program} ${x.level}) ${x.berturut >= a.batas! ? `tidak masuk ${x.berturut} kali berturut-turut` : `tidak masuk ${x.kali} kali dalam 30 hari`}.` }));
  },

  async ujian_siap(db, a, p) {
    const args: unknown[] = [a.batas];
    const b = dan(batasUjian(p.auth, cakupan(p, 'ujian'), args));
    const rows = await db.query<{ id: string; nama: string; tanggal: string; peserta: boolean; ruang: boolean }>(
      `SELECT x.* FROM (SELECT u.id, u.nama, u.tanggal::text AS tanggal, EXISTS (SELECT 1 FROM ujian_peserta y WHERE y.ujian_id = u.id) AS peserta, u.ruang_id IS NOT NULL AS ruang
         FROM ujian u WHERE u.aktif AND u.tanggal BETWEEN ${WIB} AND ${WIB} + $1::int ${b}) x WHERE NOT x.peserta OR NOT x.ruang ORDER BY x.tanggal, x.nama`, args);
    return rows.map((x) => ({ jenis: a.jenis, kunci: `ujian:${x.id}`, ke: '/ujian', teks: `${x.nama} (${tgl(x.tanggal)}) belum ada ${[!x.peserta && 'peserta', !x.ruang && 'ruang'].filter(Boolean).join(' dan ')}nya.` }));
  },

  /** Satu kelas yang bertemu beberapa kali seminggu cukup satu baris. Hilang bila sudah ada jadwal lanjutan dengan guru dan level yang sama. */
  async jadwal_berakhir(db, a, p) {
    const args: unknown[] = [a.batas];
    const b = dan(batas(p.auth, cakupan(p, 'jadwal'), args, { program: 'j.program_id', level: 'j.level_id' }));
    const rows = await db.query<{ kunci: string; kelas: string; guru: string; jam: string; tanggal: string }>(
      `SELECT concat_ws(':', j.level_id, j.guru_id, j.jam_mulai, CASE WHEN j.privat THEN 'privat' END) AS kunci, p.name || ' ' || l.nama || CASE WHEN j.privat AND NOT l.privat THEN ' privat' ELSE '' END AS kelas, g.nama AS guru, left(j.jam_mulai::text, 5) AS jam, max(j.tanggal_selesai)::text AS tanggal
         FROM jadwal j JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id JOIN guru g ON g.id = j.guru_id
        WHERE j.status = 'approved' AND j.pengganti_jadwal IS NULL AND j.tanggal_selesai BETWEEN ${WIB} AND ${WIB} + $1::int
          AND NOT EXISTS (SELECT 1 FROM jadwal y WHERE y.status IN ('approved', 'pending') AND y.level_id = j.level_id AND y.guru_id = j.guru_id AND y.privat = j.privat AND y.pengganti_jadwal IS NULL AND y.tanggal_selesai > ${WIB} + $1::int) ${b}
        GROUP BY j.level_id, j.guru_id, j.jam_mulai, j.privat, p.name, l.nama, l.privat, g.nama ORDER BY 5, 2`, args);
    return rows.map((x) => ({ jenis: a.jenis, kunci: `jadwal:${x.kunci}`, ke: '/jadwal', teks: `Kelas ${x.kelas} jam ${x.jam} (${x.guru}) berakhir ${tgl(x.tanggal)} dan belum ada jadwal lanjutannya.` }));
  },

  /** Level tanpa koordinator digabung jadi satu baris supaya tidak memenuhi beranda. */
  async tanpa_koordinator(db, a) {
    const pegang = (tabel: string, kolom: string, nilai: string, peran: Role) => `EXISTS (SELECT 1 FROM ${tabel} x JOIN users u ON u.id = x.user_id AND u.status = 'active' AND u.deleted_at IS NULL
      JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id AND r.code = '${peran}' WHERE x.${kolom} = ${nilai})`;
    const program = await db.query<{ id: number; name: string }>(`SELECT p.id, p.name FROM programs p WHERE NOT ${pegang('user_program', 'program_id', 'p.id', 'KoorProgram')} ORDER BY p.id`);
    const level = await db.query<{ id: number; name: string; level: string[] }>(
      `SELECT p.id, p.name, array_agg(l.nama ORDER BY l.urutan, l.nama) AS level FROM levels l JOIN programs p ON p.id = l.program_id
        WHERE l.status = 'approved' AND l.nama <> 'Placement Test' AND NOT ${pegang('user_level', 'level_id', 'l.id', 'KoorLevel')} GROUP BY p.id, p.name ORDER BY p.id`);
    return [
      ...program.map((x) => ({ jenis: a.jenis, kunci: `kp:${x.id}`, ke: '/access', teks: `Program ${x.name} belum punya Koordinator Program.` })),
      ...(level.length ? [{ jenis: a.jenis, kunci: 'kl', ke: '/access', teks: level.length === 1
        ? `${level[0].level.length} level ${level[0].name} belum punya Koordinator Level: ${level[0].level.slice(0, 3).join(', ')}${level[0].level.length > 3 ? ', dan lainnya' : ''}.`
        : `${level.reduce((n, x) => n + x.level.length, 0)} level belum punya Koordinator Level: ${level.map((x) => `${x.name} ${x.level.length}`).join(', ')}.` }] : []),
    ];
  },

  async menunggu_lama(db, a, p) {
    const a1: unknown[] = [a.batas], a2: unknown[] = [a.batas];
    const reg = batas(p.auth, cakupan(p, 'registrasi'), a1, { program: 'rp.program_id' });
    const bayar = cakupan(p, 'pembayaran');
    const [[r], [k]] = await Promise.all([
      db.query<{ n: number }>(`SELECT count(*)::int AS n FROM registrasi r WHERE r.status = 'pending' AND r.created_at < now() - $1::int * interval '1 day' ${reg ? `AND EXISTS (SELECT 1 FROM registrasi_program rp WHERE rp.registrasi_id = r.id AND ${reg})` : ''}`, a1),
      bayar.length ? db.query<{ n: number }>(`SELECT count(*)::int AS n FROM pembayaran_klaim k JOIN (${TAGIHAN_SQL}) t ON t.id = k.tagihan_id WHERE k.status = 'pending' AND k.created_at < now() - $1::int * interval '1 day' ${dan(batasTagihan(p.auth, bayar, a2))}`, a2) : [{ n: 0 }],
    ]);
    const out: ItemAlert[] = [];
    if (r!.n) out.push({ jenis: a.jenis, kunci: 'lama:registrasi', ke: isApprover(p.auth.roles, 'registrasi_siswa') ? '/approval?jenis=registrasi' : '/registrasi', penting: true, teks: `${r!.n} pendaftaran menunggu lebih dari ${a.batas} hari.` });
    if (k!.n) out.push({ jenis: a.jenis, kunci: 'lama:bayar', ke: can(p.auth.roles, 'pembayaran', 'update') ? '/approval?jenis=bayar' : '/tagihan', penting: true, teks: `${k!.n} bukti pembayaran menunggu lebih dari ${a.batas} hari.` });
    return out;
  },
};

/** Alert untuk satu akun, dari aturan aktif yang menyebut perannya. Aturan dengan jenis yang tidak dikenal versi ini dilewati. */
export async function alertUntuk(db: Db, auth: AuthContext): Promise<ItemAlert[]> {
  const aturan = await db.query<AturanAlert>('SELECT id, jenis, aktif, batas, batas2, peran FROM alert_aturan WHERE aktif AND peran && $1::text[] ORDER BY created_at, id', [auth.roles]);
  const hasil = await Promise.all(aturan.filter((a) => a.jenis in ALERT_JENIS).map((a) => {
    const p = { auth, peran: auth.roles.filter((r) => a.peran.includes(r)) };
    return cakupan(p, ALERT_JENIS[a.jenis].modul).length ? CARI[a.jenis](db, a, p) : [];
  }));
  // buku yang kurang untuk ujian tidak perlu muncul lagi sebagai stok hampir habis
  const semua = hasil.flat().sort((x, y) => Number(!!y.penting) - Number(!!x.penting) || Number(y.jenis === 'buku_ujian') - Number(x.jenis === 'buku_ujian'));
  return [...new Map([...semua].reverse().map((x) => [x.kunci, x])).values()].reverse();
}
