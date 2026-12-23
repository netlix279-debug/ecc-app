/** Umur penuh (tahun) pada tanggal `today`. `iso` = YYYY-MM-DD; kosong atau tidak valid mengembalikan NaN. */
export function ageOf(iso: string, today = new Date()): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return NaN;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  let a = today.getFullYear() - y;
  if (today.getMonth() + 1 < mo || (today.getMonth() + 1 === mo && today.getDate() < d)) a--;
  return a;
}
/** Di bawah 18 tahun wajib punya data wali. Tanggal belum diisi dianggap dewasa (wali tidak ditampilkan dulu). */
export const isMinor = (iso: string) => { const a = ageOf(iso); return !Number.isNaN(a) && a < 18; };

export const UMUR_MIN = 2;
export const UMUR_MAKS = 60;
/** Tanggal hari ini di WIB (YYYY-MM-DD), sama untuk server (UTC) dan browser. */
export const hariWib = (now = new Date()) => new Date(now.getTime() + 7 * 36e5).toISOString().slice(0, 10);
/** Tanggal yang sama `n` tahun sebelumnya; 29 Februari menjadi 28 Februari bila tahunnya bukan kabisat. */
function mundurTahun(iso: string, n: number): string {
  const y = Number(iso.slice(0, 4)) - n, sisa = iso.slice(4);
  return `${y}${sisa === '-02-29' && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? '-02-28' : sisa}`;
}
/** Tanggal lahir yang diterima: tepat 60 tahun yang lalu sampai tepat 2 tahun yang lalu, keduanya termasuk. */
export const batasLahir = (hari = hariWib()) => ({ min: mundurTahun(hari, UMUR_MAKS), max: mundurTahun(hari, UMUR_MIN) });
/** Pesan kesalahan tanggal lahir, atau null bila boleh. */
export function checkTglLahir(iso: string, hari = hariWib()): string | null {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : null;
  if (!t || Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso) return 'Tanggal lahir tidak valid';
  if (iso > hari) return 'Tanggal lahir tidak boleh di masa depan';
  const { min, max } = batasLahir(hari);
  if (iso > max) return `Umur minimal ${UMUR_MIN} tahun`;
  if (iso < min) return `Umur maksimal ${UMUR_MAKS} tahun`;
  return null;
}
