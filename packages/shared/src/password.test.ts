import { describe, expect, it } from 'vitest';
import { checkPassword, minPassword } from './password';

describe('aturan password', () => {
  it('akun portal minimal 12 karakter, siswa 8', () => {
    expect(minPassword(['Siswa'])).toBe(8);
    expect(minPassword(['Guru'])).toBe(12);
    expect(minPassword(['Admin', 'Guru'])).toBe(12);
    expect(checkPassword('kopi-pagi', 12)).toMatch('Minimal 12');
  });
  it('password yang mudah ditebak ditolak', () => {
    for (const p of ['12345678', '87654321', 'password', 'Password123!', 'aaaaaaaaaaaa', 'abcabcabcabc', 'qwertyuiop', 'admin1234567', '112211221122']) expect(checkPassword(p, 8), p).toMatch('mudah ditebak');
    for (const p of ['kopi-pagi-hujan', 'Passw0rd!xyz', 'PasswordBaru123', 'meja biru 47']) expect(checkPassword(p, 8), p).toBeNull();
  });
});
