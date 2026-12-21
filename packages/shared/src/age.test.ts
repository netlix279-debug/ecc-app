import { describe, expect, it } from 'vitest';
import { ageOf, isMinor } from './age';

describe('umur', () => {
  const today = new Date(2026, 11, 20); // 20 Des 2026
  it('menghitung umur penuh, termasuk sebelum dan sesudah ulang tahun', () => {
    expect(ageOf('2008-12-20', today)).toBe(18);
    expect(ageOf('2008-12-21', today)).toBe(17);
    expect(ageOf('2000-01-01', today)).toBe(26);
  });
  it('tanggal kosong/tidak valid bukan di bawah umur', () => {
    expect(Number.isNaN(ageOf(''))).toBe(true);
    expect(isMinor('')).toBe(false);
    expect(isMinor('2020-01-01')).toBe(true);
    expect(isMinor('1990-01-01')).toBe(false);
  });
});
