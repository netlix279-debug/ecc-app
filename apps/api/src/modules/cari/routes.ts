import { can, scopesOf, type Module } from '@ecc/shared';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { h } from '../../core/http';
import { likePattern } from '../../core/paging';
import { batas, batasSiswa, batasTagihan, siswaLengkap } from '../../core/scope';
import { batasUjian } from '../akademik/routes';
import { listUsers } from '../access/service';
import { listEntities } from '../approval/engine';
import { ENTITIES } from '../approval/entities';
import { AUDIENS_SQL, audiensUntuk, type Audiens } from '../kalender/routes';
import { TAGIHAN_SQL } from '../keuangan/service';
import { lihatBiodata } from '../siswa/registrasi';

/** Hasil per jenis. `kunci` = teks yang bila diketik di pencarian halaman tujuan memunculkan baris ini. */
interface Hasil { id: string; judul: string; sub: string; kunci: string }
interface Kelompok { jenis: string; label: string; items: Hasil[] }

const MAKS = 5;
const querySchema = z.object({ q: z.string().trim().min(2, 'Ketik minimal 2 huruf').max(100) });
/** Jumlah huruf yang berbeda (Levenshtein), untuk mengenali nama yang salah ketik. */
export function jarak(a: string, b: string): number {
  let baris = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const baru = [i];
    for (let j = 1; j <= b.length; j++) baru.push(Math.min(baris[j]! + 1, baru[j - 1]! + 1, baris[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    baris = baru;
  }
  return baris[b.length]!;
}
/** Setiap kata yang diketik mirip dengan salah satu kata di nama: beda 1 huruf, atau 2 huruf untuk kata panjang. */
export function miripNama(q: string, nama: string): boolean {
  const kata = nama.toLowerCase().split(/\s+/);
  return q.toLowerCase().trim().split(/\s+/).every((x) => kata.some((k) => Math.abs(k.length - x.length) <= 2 && jarak(x, k) <= (x.length >= 7 ? 2 : 1)));
}
const rapikan = (g: Kelompok[]) => g.filter((x) => x.items.length > 0);

const kegiatanCocok = (db: Db, pola: string, audiens: Audiens[]) => db.query<Hasil>(
  `SELECT id, judul, to_char(tanggal_mulai, 'DD-MM-YYYY') || CASE WHEN tanggal_selesai > tanggal_mulai THEN ' s.d. ' || to_char(tanggal_selesai, 'DD-MM-YYYY') ELSE '' END AS sub, tanggal_mulai::text AS kunci
     FROM kegiatan WHERE aktif AND ${AUDIENS_SQL} = ANY($2::text[]) AND (judul ILIKE $1 OR coalesce(keterangan, '') ILIKE $1)
    ORDER BY (tanggal_selesai < (now() AT TIME ZONE 'Asia/Jakarta')::date), tanggal_mulai LIMIT ${MAKS}`, [pola, audiens]);

/** Pencarian setelah login. Tiap jenis data hanya dicari bila peran punya hak baca, dengan batasan baris yang sama seperti halaman daftarnya. */
export function cariRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  r.get('/', h(async (req, res) => {
    const { q } = querySchema.parse(req.query);
    const pola = likePattern(q);
    const actor = req.auth!;
    const { roles, userId } = actor;
    const boleh = (m: Module) => can(roles, m, 'read');
    const staf = roles.some((x) => x !== 'Siswa');
    const pq = { q, page: 1, pageSize: MAKS };

    const siswa = async (): Promise<Hasil[]> => {
      const scopes = scopesOf(roles, 'siswa', 'read');
      if (!staf || !scopes.length) return [];
      const args: unknown[] = [pola];
      const sc = batasSiswa(actor, scopes, 's', args);
      const program = scopes.includes('kelas') ? null : batas(actor, scopes, args, { program: 'e.program_id', level: 'e.level_id' });
      const baris = (where: string, arg: unknown[], batasBaris: string) => db.query<Hasil>(
        `SELECT s.id, s.nama AS judul, s.no_induk || coalesce(', ' || (SELECT string_agg(p.name || ' - ' || l.nama, ', ' ORDER BY p.id) FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
                  WHERE e.siswa_id = s.id AND e.status = 'active' ${program ? `AND ${program}` : ''}), '') AS sub, s.no_induk AS kunci
           FROM siswa s WHERE ${where} ${sc ? 'AND ' + sc : ''} ORDER BY s.nama, s.id ${batasBaris}`, arg);
      const lengkap = siswaLengkap(actor, scopes, 's', args);
      const tepat = await baris(`(s.nama ILIKE $1 OR s.no_induk ILIKE $1 OR (${lengkap} AND (s.email ILIKE $1 OR coalesce(s.hp, '') ILIKE $1)))`, args, `LIMIT ${MAKS}`);
      // tidak ada yang cocok: tawarkan nama yang mirip, dengan batas data yang sama
      if (tepat.length || !/^[\p{L}\s'.]{4,}$/u.test(q)) return tepat;
      const awal = [`${q[0]}%`, ...args.slice(1)];
      return (await baris(`(s.nama ILIKE $1 OR s.nama ILIKE '% ' || $1 OR (${lengkap} AND FALSE))`, awal, '')).filter((x) => miripNama(q, x.judul)).slice(0, MAKS);
    };
    const registrasi = async (): Promise<Hasil[]> => {
      const scopes = scopesOf(roles, 'registrasi', 'read');
      if (!scopes.length) return [];
      const args: unknown[] = [pola];
      const b = batas(actor, scopes, args, { program: 'rp.program_id' });
      return db.query<Hasil>(
        `SELECT id, nama AS judul, kode || ', ' || CASE status WHEN 'pending' THEN 'menunggu' WHEN 'approved' THEN 'disetujui' WHEN 'rejected' THEN 'ditolak' WHEN 'needs_revision' THEN 'perlu revisi' ELSE 'dibatalkan' END AS sub, kode AS kunci
           FROM registrasi r WHERE (nama ILIKE $1 OR kode ILIKE $1 ${lihatBiodata(roles) ? `OR email ILIKE $1 OR coalesce(hp, '') ILIKE $1` : ''}) ${b ? `AND EXISTS (SELECT 1 FROM registrasi_program rp WHERE rp.registrasi_id = r.id AND ${b})` : ''}
          ORDER BY (status = 'pending') DESC, created_at DESC LIMIT ${MAKS}`, args);
    };
    const tagihan = async (): Promise<Hasil[]> => {
      const scopes = scopesOf(roles, 'tagihan', 'read');
      if (!scopes.length) return [];
      const args: unknown[] = [pola];
      const b = batasTagihan(actor, scopes, args);
      const lain = scopes[0] !== 'own'; // siswa tidak perlu melihat namanya sendiri di tiap hasil
      return db.query<Hasil>(
        `SELECT t.id, ${lain ? `t.siswa_nama || ': ' || ` : ''}t.deskripsi AS judul,
                t.nomor || ', ' || CASE t.status WHEN 'lunas' THEN 'lunas' WHEN 'sebagian' THEN 'dibayar sebagian' WHEN 'batal' THEN 'batal' ELSE 'belum bayar' END AS sub, t.nomor AS kunci
           FROM (${TAGIHAN_SQL}) t WHERE (t.nomor ILIKE $1 OR t.deskripsi ILIKE $1 ${lain ? 'OR t.siswa_nama ILIKE $1 OR t.no_induk ILIKE $1' : ''}) ${b ? `AND ${b}` : ''}
          ORDER BY t.created_at DESC, t.nomor DESC LIMIT ${MAKS}`, args);
    };
    const ujian = async (): Promise<Hasil[]> => {
      const scopes = scopesOf(roles, 'ujian', 'read');
      if (!scopes.length) return [];
      const args: unknown[] = [pola];
      const b = batasUjian(actor, scopes, args);
      return db.query<Hasil>(
        `SELECT u.id, u.nama AS judul, p.name || coalesce(' - ' || l.nama, '') || ', ' || to_char(u.tanggal, 'DD-MM-YYYY') AS sub, u.nama AS kunci
           FROM ujian u JOIN programs p ON p.id = u.program_id LEFT JOIN levels l ON l.id = u.level_id
          WHERE (u.nama ILIKE $1 OR p.name ILIKE $1) ${can(roles, 'ujian', 'update') ? '' : 'AND u.aktif'} ${b ? `AND ${b}` : ''} ORDER BY u.tanggal DESC, u.nama LIMIT ${MAKS}`, args);
    };
    const inbox = async (): Promise<Hasil[]> => (roles.includes('Siswa') && !staf
      ? db.query<Hasil>(
        `SELECT x.id, p.judul, to_char(x.sent_at AT TIME ZONE 'Asia/Jakarta', 'DD-MM-YYYY') AS sub, p.judul AS kunci FROM pesan_penerima x JOIN pesan p ON p.id = x.pesan_id JOIN siswa s ON s.id = x.siswa_id
          WHERE s.user_id = $2 AND x.kanal = 'inapp' AND x.status = 'terkirim' AND (p.judul ILIKE $1 OR x.isi ILIKE $1) ORDER BY x.sent_at DESC LIMIT ${MAKS}`, [pola, userId])
      : []);
    // data master memakai fungsi daftar yang sama dengan halamannya, jadi status dan scope guru ikut berlaku
    const master = async <K extends keyof typeof ENTITIES>(k: K, map: (x: any) => Hasil | Promise<Hasil>): Promise<Hasil[]> =>
      (staf && boleh(ENTITIES[k].module) ? Promise.all((await listEntities(db, ENTITIES[k], actor, pq)).items.map(map)) : []);
    const HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
    const jadwal = async (): Promise<Hasil[]> => {
      const rows = await master('jadwal', (x) => x);
      if (!rows.length) return [];
      const info = new Map((await db.query<{ id: string; judul: string; guru: string; ruang: string; kunci: string }>(
        `SELECT j.id, p.name || ' - ' || l.nama AS judul, g.nama AS guru, r.kode AS ruang, left(g.nama || ' ' || l.nama || ' ' || p.name || ' ' || r.kode, 100) AS kunci
           FROM jadwal j JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id JOIN guru g ON g.id = j.guru_id JOIN ruang r ON r.id = j.ruang_id WHERE j.id = ANY($1::uuid[])`, [rows.map((x) => x.id)])).map((x) => [x.id, x]));
      return (rows as unknown as { id: string; hari: number; jam_mulai: string; jam_selesai: string }[]).flatMap((x) => {
        const i = info.get(x.id);
        return i ? [{ id: x.id, judul: i.judul, sub: `${HARI[x.hari]} ${x.jam_mulai}-${x.jam_selesai}, ${i.guru}, ruang ${i.ruang}`, kunci: i.kunci }] : [];
      });
    };
    const akun = async (): Promise<Hasil[]> => (boleh('access')
      ? (await listUsers(db, pq)).items.map((u) => ({ id: u.id, judul: u.name, sub: `${u.email}, ${u.roles.join(', ')}`, kunci: u.email }))
      : []);

    const [s, rg, g, j, l, b, t, u, k, p, a] = await Promise.all([
      siswa(), registrasi(), master('guru', (x) => ({ id: x.id, judul: x.nama, sub: x.email ?? '', kunci: x.email ?? x.nama })), jadwal(),
      master('level', async (x) => ({ id: x.id, judul: x.nama, sub: (await db.query<{ name: string }>('SELECT name FROM programs WHERE id = $1', [x.program_id]))[0]?.name ?? '', kunci: x.nama })),
      master('buku', (x) => ({ id: x.id, judul: x.judul, sub: x.penerbit, kunci: x.judul.slice(0, 100) })),
      tagihan(), ujian(), boleh('kalender') ? kegiatanCocok(db, pola, audiensUntuk(roles)) : [], inbox(), akun(),
    ]);
    res.json({ kelompok: rapikan([
      { jenis: 'siswa', label: 'Siswa', items: s }, { jenis: 'registrasi', label: 'Pendaftaran', items: rg }, { jenis: 'guru', label: 'Guru', items: g },
      { jenis: 'jadwal', label: 'Jadwal', items: j }, { jenis: 'tagihan', label: 'Tagihan', items: t }, { jenis: 'ujian', label: 'Ujian / try out', items: u },
      { jenis: 'kegiatan', label: 'Kalender', items: k }, { jenis: 'level', label: 'Level', items: l }, { jenis: 'buku', label: 'Buku', items: b },
      { jenis: 'pesan', label: 'Pesan', items: p }, { jenis: 'access', label: 'Akun', items: a },
    ]) });
  }));
  return r;
}
