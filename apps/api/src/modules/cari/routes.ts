import { can, type Module } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { h } from '../../core/http';
import { likePattern } from '../../core/paging';
import { siswaScopeSql } from '../../core/scope';
import { listUsers } from '../access/service';
import { listEntities } from '../approval/engine';
import { ENTITIES } from '../approval/entities';
import { audiensUntuk, type Audiens } from '../kalender/routes';
import { TAGIHAN_SQL } from '../keuangan/service';

/** Hasil per jenis. `kunci` = teks yang bila diketik di pencarian halaman tujuan memunculkan baris ini. */
interface Hasil { id: string; judul: string; sub: string; kunci: string }
interface Kelompok { jenis: string; label: string; items: Hasil[] }

const MAKS = 5;
const querySchema = z.object({ q: z.string().trim().min(2, 'Ketik minimal 2 huruf').max(100) });
const rapikan = (g: Kelompok[]) => g.filter((x) => x.items.length > 0);

const kegiatanCocok = (db: Db, pola: string, audiens: Audiens[]) => db.query<Hasil>(
  `SELECT id, judul, to_char(tanggal_mulai, 'DD-MM-YYYY') || CASE WHEN tanggal_selesai > tanggal_mulai THEN ' s.d. ' || to_char(tanggal_selesai, 'DD-MM-YYYY') ELSE '' END AS sub, tanggal_mulai::text AS kunci
     FROM kegiatan WHERE aktif AND audiens = ANY($2::text[]) AND (judul ILIKE $1 OR coalesce(keterangan, '') ILIKE $1)
    ORDER BY (tanggal_selesai < (now() AT TIME ZONE 'Asia/Jakarta')::date), tanggal_mulai LIMIT ${MAKS}`, [pola, audiens]);

/** Pencarian halaman publik: hanya katalog dan kegiatan yang memang terbuka untuk umum. */
export function publicCariRoutes(db: Db) {
  const r = Router();
  r.get('/', h(async (req, res) => {
    const pola = likePattern(querySchema.parse(req.query).q);
    const [level, kegiatan] = await Promise.all([
      db.query<Hasil>(
        `SELECT l.id, p.name || ' - ' || l.nama AS judul, 'Program yang dibuka' AS sub, l.nama AS kunci FROM levels l JOIN programs p ON p.id = l.program_id
          WHERE l.status = 'approved' AND (p.name || ' ' || l.nama) ILIKE $1 ORDER BY p.id, l.urutan, l.nama LIMIT 8`, [pola]),
      kegiatanCocok(db, pola, ['publik']),
    ]);
    res.json({ kelompok: rapikan([{ jenis: 'level', label: 'Program dan level', items: level }, { jenis: 'kegiatan', label: 'Kalender', items: kegiatan }]) });
  }));
  return r;
}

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
      const scope = boleh('siswa');
      if (!staf || !scope) return [];
      const args: unknown[] = [pola];
      const sc = siswaScopeSql({ scope, auth: actor } as Request, 's', args);
      return db.query<Hasil>(
        `SELECT s.id, s.nama AS judul, s.no_induk || coalesce(', ' || (SELECT string_agg(p.name || ' - ' || l.nama, ', ' ORDER BY p.id) FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
                  WHERE e.siswa_id = s.id AND e.status = 'active'), '') AS sub, s.no_induk AS kunci
           FROM siswa s WHERE (s.nama ILIKE $1 OR s.no_induk ILIKE $1 OR s.email ILIKE $1 OR coalesce(s.hp, '') ILIKE $1) ${sc ? 'AND ' + sc : ''} ORDER BY s.nama, s.id LIMIT ${MAKS}`, args);
    };
    const registrasi = async (): Promise<Hasil[]> => (roles.some((x) => x === 'SA' || x === 'Admin' || x === 'Staff')
      ? db.query<Hasil>(
        `SELECT id, nama AS judul, kode || ', ' || CASE status WHEN 'pending' THEN 'menunggu' WHEN 'approved' THEN 'disetujui' WHEN 'rejected' THEN 'ditolak' WHEN 'needs_revision' THEN 'perlu revisi' ELSE 'dibatalkan' END AS sub, kode AS kunci
           FROM registrasi WHERE nama ILIKE $1 OR kode ILIKE $1 OR email ILIKE $1 OR coalesce(hp, '') ILIKE $1 ORDER BY (status = 'pending') DESC, created_at DESC LIMIT ${MAKS}`, [pola])
      : []);
    const tagihan = async (): Promise<Hasil[]> => {
      const scope = boleh('tagihan');
      if (!scope) return [];
      const args: unknown[] = [pola];
      if (scope !== 'all') args.push(userId);
      return db.query<Hasil>(
        `SELECT t.id, CASE WHEN ${scope === 'all'} THEN t.siswa_nama || ': ' ELSE '' END || t.deskripsi AS judul,
                t.nomor || ', ' || CASE t.status WHEN 'lunas' THEN 'lunas' WHEN 'sebagian' THEN 'dibayar sebagian' WHEN 'batal' THEN 'batal' ELSE 'belum bayar' END AS sub, t.nomor AS kunci
           FROM (${TAGIHAN_SQL}) t WHERE (t.nomor ILIKE $1 OR t.deskripsi ILIKE $1 ${scope === 'all' ? 'OR t.siswa_nama ILIKE $1 OR t.no_induk ILIKE $1' : ''}) ${scope === 'all' ? '' : 'AND t.siswa_user_id = $2'}
          ORDER BY t.created_at DESC, t.nomor DESC LIMIT ${MAKS}`, args);
    };
    const ujian = async (): Promise<Hasil[]> => (boleh('ujian')
      ? db.query<Hasil>(
        `SELECT u.id, u.nama AS judul, p.name || coalesce(' - ' || l.nama, '') || ', ' || to_char(u.tanggal, 'DD-MM-YYYY') AS sub, u.nama AS kunci
           FROM ujian u JOIN programs p ON p.id = u.program_id LEFT JOIN levels l ON l.id = u.level_id
          WHERE (u.nama ILIKE $1 OR p.name ILIKE $1) ${can(roles, 'ujian', 'update') === 'all' ? '' : 'AND u.aktif'} ORDER BY u.tanggal DESC, u.nama LIMIT ${MAKS}`, [pola])
      : []);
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
      siswa(), registrasi(), master('guru', (x) => ({ id: x.id, judul: x.nama, sub: x.email, kunci: x.email })), jadwal(),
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
