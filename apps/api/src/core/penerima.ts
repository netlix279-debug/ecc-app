import type { Request } from 'express';
import type { Db } from './db';

/**
 * Siswa yang datanya tersentuh oleh satu perubahan, supaya kabar langsung tidak membuat semua siswa memuat ulang bersamaan.
 * Daftar ini hanya mengurangi pemuatan ulang, bukan hak akses. Alamat yang tidak dikenal dikabarkan ke semua siswa, jadi rute baru tetap benar walau belum didaftarkan.
 */
const ID = '([0-9a-f]{8}-[0-9a-f-]{27})';
/** Akun siswa dari tabel yang punya kolom siswa_id. */
const milik = (tabel: string) => `SELECT s.user_id FROM ${tabel} x JOIN siswa s ON s.id = x.siswa_id WHERE x.id = $1::uuid`;
const SISWA = 'SELECT user_id FROM siswa WHERE id = $1::uuid';
const SEKELAS = `SELECT DISTINCT s.user_id FROM jadwal j JOIN enrollment e ON e.program_id = j.program_id AND e.level_id = j.level_id AND e.status = 'active' JOIN siswa s ON s.id = e.siswa_id WHERE j.id = ANY($1::uuid[])`;

interface Aturan {
  alamat: RegExp;
  /** 'tidak ada' = tidak ada layar siswa yang berubah; 'sendiri' = hanya akun yang mengirim */
  siapa: 'tidak ada' | 'sendiri' | string;
  /** nilai $1; bawaannya id di alamat */
  nilai?: (req: Request, id: string | undefined) => unknown;
  /** Daftarnya memang boleh kosong. Tanpa ini, baris yang tidak ditemukan berarti semua siswa dikabari. */
  bolehKosong?: boolean;
}
const aturan = (alamat: string, siapa: string, nilai?: Aturan['nilai'], bolehKosong?: boolean): Aturan => ({ alamat: new RegExp(`^/api/${alamat.replace(':id', ID)}/?$`), siapa, nilai, bolehKosong });

const ATURAN: Aturan[] = [
  aturan('keuangan/tarif(?:/.*)?', 'tidak ada'),
  aturan('keuangan/tagihan', SISWA, (req) => req.body?.siswa_id),
  aturan('keuangan/tagihan/:id(?:/.*)?', milik('tagihan')),
  aturan('keuangan/klaim/:id/.*', `SELECT s.user_id FROM pembayaran_klaim k JOIN tagihan t ON t.id = k.tagihan_id JOIN siswa s ON s.id = t.siswa_id WHERE k.id = $1::uuid`),
  aturan('keuangan/enrollment/:id/.*', milik('enrollment')),
  aturan('keuangan/privat/:id/beli', milik('enrollment')),
  aturan('siswa/enrollments/:id(?:/.*)?', milik('enrollment')),
  aturan('siswa/:id(?:/.*)?', SISWA),
  aturan('siswa-perubahan', 'sendiri'),
  aturan('siswa-perubahan/:id/.*', milik('siswa_perubahan')),
  aturan('raport/:id(?:/.*)?', milik('raport')),
  aturan('akademik/ujian/[^/]+/petugas', 'tidak ada'),
  aturan('akademik/ujian/[^/]+/peserta/:id(?:/.*)?', SISWA),
  aturan('akademik/ujian/:id/(?:peserta|hasil)', 'SELECT s.user_id FROM ujian_peserta x JOIN siswa s ON s.id = x.siswa_id WHERE x.ujian_id = $1::uuid', undefined, true),
  aturan('cuti/pegawai(?:/.*)?', 'tidak ada'),
  aturan('cuti/siswa', 'sendiri'),
  aturan('cuti/siswa/:id/.*', milik('cuti_siswa')),
  aturan('pertemuan', SEKELAS, (req) => (Array.isArray(req.body?.pertemuan) ? req.body.pertemuan.map((x: { jadwal_id?: unknown }) => x?.jadwal_id) : undefined), true),
  aturan('pertemuan/:id/[^/]+', SEKELAS, (_req, id) => [id], true),
  // pesan baru terlihat siswa setelah disetujui dan terkirim
  aturan('pesan', 'tidak ada'),
  aturan('pesan/:id/.*', `SELECT DISTINCT s.user_id FROM pesan_penerima x JOIN siswa s ON s.id = x.siswa_id WHERE x.pesan_id = $1::uuid AND x.kanal = 'inapp'`, undefined, true),
];

/** Id akun siswa yang perlu dikabari, atau null = semua siswa. Dipanggil setelah perubahannya tersimpan. */
export async function penerimaSiswa(db: Db, req: Request, path: string): Promise<ReadonlySet<string> | null> {
  for (const a of ATURAN) {
    const cocok = a.alamat.exec(path);
    if (!cocok) continue;
    if (a.siapa === 'tidak ada') return new Set();
    if (a.siapa === 'sendiri') return new Set(req.auth ? [req.auth.userId] : []);
    const nilai = a.nilai ? a.nilai(req, cocok[1]) : cocok[1];
    if (!nilai) return null;
    const rows = await db.query<{ user_id: string | null }>(a.siapa, [nilai]);
    if (!rows.length && !a.bolehKosong) return null;
    return new Set(rows.flatMap((x) => (x.user_id ? [x.user_id] : [])));
  }
  return null;
}
