/** Aturan validasi yang sama dipakai API (zod) dan semua form (portal, web) agar pesannya konsisten. Mengembalikan pesan kesalahan, atau null bila valid. */

export const NAMA_MIN = 3;
export const NAMA_MAX = 100;
const NAMA_RE = /^\p{L}[\p{L}\p{M}\s.'’-]*$/u;

export function checkNama(raw: string, label = 'Nama'): string | null {
  const v = raw.trim().replace(/\s+/g, ' ');
  if (!v) return 'Wajib diisi';
  if (/\d/.test(v)) return `${label} tidak boleh berisi angka`;
  if (!NAMA_RE.test(v)) return `${label} hanya boleh berisi huruf, spasi, titik, apostrof, dan tanda hubung`;
  if (v.length < NAMA_MIN) return `Minimal ${NAMA_MIN} karakter`;
  if (v.length > NAMA_MAX) return `Maksimal ${NAMA_MAX} karakter`;
  return null;
}

/** Menghapus spasi, titik, tanda hubung, dan kurung dari nomor HP. */
export function normalizePhone(raw: string): string {
  return raw.trim().replace(/[\s.\-()]/g, '');
}

/** Nomor HP Indonesia: hanya angka (boleh diawali +), diawali 0, 62, atau +62, panjang 9 sampai 15 digit. */
export function checkPhone(raw: string): string | null {
  const v = normalizePhone(raw);
  if (!v) return 'Wajib diisi';
  if (!/^\+?\d+$/.test(v)) return 'Nomor HP hanya boleh berisi angka';
  const digits = v.replace('+', '');
  if (!(v.startsWith('0') || v.startsWith('62') || v.startsWith('+62'))) return 'Nomor HP harus diawali 0, 62, atau +62';
  if (digits.length < 9) return 'Nomor HP minimal 9 digit';
  if (digits.length > 15) return 'Nomor HP maksimal 15 digit';
  return null;
}

export function checkEmail(raw: string): string | null {
  const v = raw.trim();
  if (!v) return 'Wajib diisi';
  if (v.length > 200) return 'Maksimal 200 karakter';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'Format email tidak valid';
  return null;
}

/** Domain email otomatis siswa: <nomor induk>@ecc.id. */
export const DOMAIN_EMAIL_SISWA = '@ecc.id';
