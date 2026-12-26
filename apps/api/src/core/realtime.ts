import { Router, type Request, type RequestHandler } from 'express';
import { authenticate } from './authenticate';
import type { Db } from './db';
import { penerimaSiswa } from './penerima';

/**
 * Kabar perubahan untuk layar yang sedang terbuka. Browser menahan satu permintaan (long polling, maks. 25 detik) dan server menjawab
 * begitu ada data yang berubah; browser lalu memuat ulang datanya lewat endpoint biasa, jadi hak akses tetap diperiksa di sana.
 * Yang dikirim hanya nama jenis data (topik), tidak pernah isinya. Dipilih daripada SSE/WebSocket karena tetap jalan lewat rewrite Vercel.
 * Siswa hanya dikabari bila datanya sendiri yang berubah (lihat penerima.ts), supaya satu pembayaran tidak membuat semua siswa memuat ulang.
 * Catatannya di memori satu proses: bila API dijalankan lebih dari satu instance, kabar antar-instance perlu lewat database.
 */
const TAHAN_MS = 25_000;
const SIMPAN = 200;
const MAKS_PER_AKUN = 10;
/** Topik yang berguna bagi siswa. Kegiatan staf lain (pendaftaran, akun, pengajuan) tidak diberitahukan ke siswa. */
const TOPIK_SISWA = new Set(['keuangan', 'pesan', 'siswa', 'siswa-perubahan', 'raport', 'ujian', 'kalender', 'pertemuan', 'cuti']);
/** Topik yang tidak tampil di layar guru. */
const BUKAN_GURU = new Set(['keuangan', 'pengeluaran', 'tutup-buku']);
const LANGSUNG = new Set(['master', 'approvals', 'registrasi', 'siswa', 'siswa-perubahan', 'keuangan', 'pesan', 'raport', 'kalender', 'pertemuan', 'cuti', 'access', 'alert', 'pengeluaran', 'tutup-buku', 'payroll', 'opname-buku', 'pembelian-buku', 'sekolah']);

/** Topik dari alamat yang baru saja mengubah data, atau null bila tidak perlu dikabarkan (mis. login, simpan nilai). */
export function topikDari(path: string): string | null {
  const [a, b, c] = path.replace(/^\/api\//, '').split('/');
  if (a === 'public') return b === 'registrasi' && c !== 'status' ? 'registrasi' : null;
  if (a === 'auth') return b === 'forgot' ? 'access' : null;
  if (a === 'akademik') return b === 'ujian' || b === 'absensi' ? b : null;
  if (a === 'pesan' && (b === 'preview' || b === 'inbox')) return null;
  if (a === 'opname-buku' && c === 'item') return null; // tersimpan per buku selagi menghitung
  return a && LANGSUNG.has(a) ? a : null;
}

/** `siswa` = akun siswa yang datanya berubah; null = semua siswa. */
interface Kejadian { n: number; topik: string; oleh: string | null; siswa: ReadonlySet<string> | null }
interface Penunggu { userId: string; cek: () => void; lepas: () => void }

export function createRealtime(db: Db, tahanMs = TAHAN_MS) {
  const mulai = Date.now().toString(36);
  let n = 0;
  const log: Kejadian[] = [];
  const penunggu = new Set<Penunggu>();
  const kursor = () => `${mulai}.${n}`;

  function kabarkan(k: Omit<Kejadian, 'n'>) {
    log.push({ n: ++n, ...k });
    if (log.length > SIMPAN) log.shift();
    for (const p of [...penunggu]) p.cek();
  }

  /** Dipasang sebelum semua rute: setiap perubahan yang berhasil dikabarkan setelah jawabannya terkirim. */
  const catat: RequestHandler = (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    const path = req.path, topik = topikDari(path);
    if (topik) res.on('finish', () => {
      if (res.statusCode >= 400) return;
      const oleh = req.auth?.userId ?? null;
      if (!TOPIK_SISWA.has(topik)) return kabarkan({ topik, oleh, siswa: null });
      penerimaSiswa(db, req, path).catch(() => null).then((siswa) => kabarkan({ topik, oleh, siswa }));
    });
    next();
  };

  function rute() {
    const r = Router();
    r.get('/', authenticate(db), (req: Request, res) => {
      const { userId, roles } = req.auth!;
      const siswaSaja = roles.every((x) => x === 'Siswa'), guruSaja = !siswaSaja && roles.every((x) => x === 'Guru' || x === 'Siswa');
      const [asal, no] = String(req.query.sejak ?? '').split('.');
      const sejak = Number(no);
      // `luas` = banyak layar dikabari sekaligus; browser memberi jeda acak sebelum memuat ulang
      const jawab = (topik: string[], lain: boolean, luas = false) => res.json({ kursor: kursor(), topik, lain, luas });
      res.setHeader('Cache-Control', 'no-store');
      if (!asal) return void jawab([], false);
      // server baru dinyalakan ulang atau browser tertinggal terlalu jauh: muat ulang semuanya
      if (asal !== mulai || !Number.isInteger(sejak) || sejak > n || sejak < n - log.length) return void jawab(['semua'], false, true);

      const baru = () => log.filter((k) => k.n > sejak && (siswaSaja ? TOPIK_SISWA.has(k.topik) && (!k.siswa || k.siswa.has(userId)) : !guruSaja || !BUKAN_GURU.has(k.topik)));
      const kirimBilaAda = () => {
        const k = baru();
        if (!k.length) return false;
        jawab([...new Set(k.map((x) => x.topik))], k.some((x) => x.oleh !== userId), siswaSaja && k.some((x) => !x.siswa && x.oleh !== userId));
        return true;
      };
      if (kirimBilaAda()) return;
      const p: Penunggu = {
        userId,
        cek: () => { if (kirimBilaAda()) bersih(); },
        lepas: () => { bersih(); jawab([], false); },
      };
      const t = setTimeout(() => p.lepas(), tahanMs);
      const bersih = () => { clearTimeout(t); penunggu.delete(p); };
      const milik = [...penunggu].filter((x) => x.userId === userId);
      if (milik.length >= MAKS_PER_AKUN) milik[0]!.lepas();
      penunggu.add(p);
      res.on('close', bersih);
    });
    return r;
  }
  return { catat, rute };
}
