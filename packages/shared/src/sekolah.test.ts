import { describe, expect, it } from 'vitest';
import { cariSekolah, jenjangKelas, kunciSekolah, type PilihanSekolah } from './sekolah';

const D: PilihanSekolah[] = [
  { nama: 'SDN Cilincing 05 Pagi', jenjang: 'SD' }, { nama: 'SDN Cilincing 10 Pagi', jenjang: 'SD' }, { nama: 'SMPN 53 Jakarta', jenjang: 'SMP' },
  { nama: 'MTsN 38 Jakarta', jenjang: 'MTs' }, { nama: 'MTsN 5 Jakarta', jenjang: 'MTs' }, { nama: 'MTs Al-Anwariyah', jenjang: 'MTs' },
];
const cari = (q: string) => cariSekolah(D, q).map((s) => s.nama);

describe('pencarian sekolah', () => {
  it('menemukan dari potongan nama', () => {
    expect(cari('53')).toEqual(['SMPN 53 Jakarta']);
    expect(cari('cil 05')).toEqual(['SDN Cilincing 05 Pagi']);
    expect(cari('smp negeri 53')).toEqual(['SMPN 53 Jakarta']);
    expect(cari('al anwar')).toEqual(['MTs Al-Anwariyah']);
    expect(cari('')).toHaveLength(6);
    expect(cari('xyz')).toEqual([]);
  });
  it('nomor yang sama persis didahulukan', () => expect(cari('5')[0]).toBe('MTsN 5 Jakarta'));
  it('menyamakan ejaan', () => {
    expect(kunciSekolah(' SMP Negeri 53  Jakarta')).toBe(kunciSekolah('smpn 53 jakarta'));
    expect(kunciSekolah('SMPN 53')).not.toBe(kunciSekolah('SMPN 53 Jakarta'));
  });
  it('kelas menentukan jenjang', () => {
    expect(jenjangKelas('Kelas 8')).toEqual(['SMP', 'MTs']);
    expect(jenjangKelas('Sudah tidak sekolah')).toEqual([]);
    expect(jenjangKelas('5 SD')).toBeNull();
  });
});
