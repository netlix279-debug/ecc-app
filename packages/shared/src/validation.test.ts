import { describe, expect, it } from 'vitest';
import { checkEmail, checkNama, checkPhone, normalizePhone } from './validation';

describe('validasi bersama', () => {
  it('nama: huruf saja, minimal 3', () => {
    expect(checkNama('Siti Aminah')).toBeNull();
    expect(checkNama("D'Angelo O'Neil-Smith Jr.")).toBeNull();
    expect(checkNama('Budi123')).toMatch(/angka/);
    expect(checkNama('12345')).toMatch(/angka/);
    expect(checkNama('Si')).toMatch(/Minimal 3/);
    expect(checkNama('Budi@!')).toMatch(/huruf/);
    expect(checkNama('   ')).toBe('Wajib diisi');
    expect(checkNama('a'.repeat(101))).toMatch(/Maksimal/);
  });
  it('HP: angka saja, awalan 0/62/+62, 9-15 digit', () => {
    expect(checkPhone('0812-3456-7890')).toBeNull();
    expect(checkPhone('+62 812 3456 7890')).toBeNull();
    expect(checkPhone('6281234567890')).toBeNull();
    expect(checkPhone('08ab345678')).toMatch(/angka/);
    expect(checkPhone('0812')).toMatch(/minimal 9/);
    expect(checkPhone('0812345678901234567')).toMatch(/maksimal 15/);
    expect(checkPhone('812345678901')).toMatch(/diawali/);
    expect(normalizePhone('0812 3456-78')).toBe('081234567' + '8');
  });
  it('email', () => {
    expect(checkEmail('a@b.co')).toBeNull();
    expect(checkEmail('a@b')).toMatch(/tidak valid/);
    expect(checkEmail('a b@c.id')).toMatch(/tidak valid/);
  });
});
