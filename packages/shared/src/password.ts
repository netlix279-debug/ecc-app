import type { Role } from './rbac';

export const PASSWORD_MIN_PORTAL = 12;
export const PASSWORD_MIN_SISWA = 8;
export const PASSWORD_MAKS = 72;

/** Akun portal membuka data banyak orang, jadi passwordnya harus lebih panjang daripada akun siswa. */
export const minPassword = (roles: readonly Role[]) => (roles.every((r) => r === 'Siswa') ? PASSWORD_MIN_SISWA : PASSWORD_MIN_PORTAL);

const UMUM = ['password', 'passw0rd', 'qwerty', 'qwertyuiop', 'asdfghjkl', 'iloveyou', 'sayang', 'rahasia', 'bismillah', 'indonesia', 'admin', 'administrator', 'welcome', 'letmein', 'abc', 'sandi', 'katasandi'];
const URUT = '01234567890123456789 abcdefghijklmnopqrstuvwxyz qwertyuiop asdfghjkl zxcvbnm';

/** Pesan kesalahan, atau null bila password boleh dipakai. */
export function checkPassword(pw: string, min: number): string | null {
  if (pw.length < min) return `Minimal ${min} karakter`;
  if (pw.length > PASSWORD_MAKS) return `Maksimal ${PASSWORD_MAKS} karakter`;
  const kecil = pw.toLowerCase();
  // kata umum yang hanya ditambah angka atau tanda baca, mis. "Password123!"
  const kata = kecil.replace(/[^a-z]+$/, '').replace(/^[^a-z]+/, '');
  const mudah = /^(.{1,4})\1+$/.test(kecil) || URUT.includes(kecil) || [...URUT].reverse().join('').includes(kecil) || UMUM.includes(kecil) || UMUM.includes(kata) || (/^\d+$/.test(kecil) && new Set(kecil).size < 5);
  return mudah ? 'Password ini terlalu mudah ditebak. Gunakan gabungan beberapa kata.' : null;
}
