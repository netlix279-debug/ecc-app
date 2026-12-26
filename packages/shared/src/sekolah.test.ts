import { describe, expect, it } from 'vitest';
import { cariSekolah, jenjangKelas, kelasKini, levelBimbel, umumLevel, kunciSekolah, type PilihanSekolah } from './sekolah';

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

describe('level menurut kelas', () => {
  const L = ['Calistung', 'SD 1', 'SD 5', 'SMP 8', 'SMA 12', 'Kelas UTBK'].map((nama) => ({ nama })), n = (k?: string) => levelBimbel(L, k).map((l) => l.nama);
  it('Bimbel: satu level per kelas, kecuali kelas 12 dan Lainnya', () => {
    expect(n('Kelas 5')).toEqual(['SD 5']); expect(n('Kelas 8')).toEqual(['SMP 8']); expect(n('Kelas 1')).toEqual(['SD 1']); expect(n('TK')).toEqual(['Calistung']);
    expect(n('Kelas 12')).toEqual(['SMA 12', 'Kelas UTBK']); expect(n('Lainnya')).toEqual(['Calistung', 'Kelas UTBK']);
    expect(n('Kuliah')).toEqual([]); expect(n('Kelas 3')).toEqual([]); expect(n('')).toEqual([]); expect(n()).toEqual([]);
  });
  it('nama level lama', () => expect(levelBimbel([{ nama: 'SD Kelas 2' }, { nama: 'SMP Kelas 2' }, { nama: 'SMA Kelas 3' }], 'Kelas 8')).toEqual([{ nama: 'SMP Kelas 2' }]));
  it('Bahasa Inggris: keterangan dari dokumen harga', () => { expect(umumLevel('Elementary One')).toBe('umumnya kelas 5 SD'); expect(umumLevel('Basic Two')).toBeUndefined(); });
  it('tulisan lama tetap dikenali', () => { expect(kelasKini('Sudah tidak sekolah')).toBe('Lainnya'); expect(kelasKini('Kelas 8')).toBe('Kelas 8'); });
});
