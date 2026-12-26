import { describe, expect, it } from 'vitest';
import { bulanSingkat, geserBulan, isiRentang, klikBulan } from './bulan';

const r = (mulai: string, jumlah: number) => ({ mulai, jumlah });
describe('pilihan bulan', () => {
  it('bulan melewati pergantian tahun', () => {
    expect(geserBulan('2026-12', 1)).toBe('2027-01'); expect(geserBulan('2027-01', -1)).toBe('2026-12');
    expect(isiRentang(r('2026-11', 3))).toEqual(['2026-11', '2026-12', '2027-01']); expect(bulanSingkat('2026-12')).toBe('Des 2026');
  });
  it('bulan pertama tetap: selalu berurutan dan paling sedikit satu', () => {
    const o = { maks: 6, tetap: true };
    expect(klikBulan(r('2026-12', 1), '2027-02', o)).toEqual(r('2026-12', 3));
    expect(klikBulan(r('2026-12', 3), '2027-02', o)).toEqual(r('2026-12', 2)); // ujungnya dilepas
    expect(klikBulan(r('2026-12', 4), '2027-01', o)).toEqual(r('2026-12', 2)); // dipotong sampai bulan itu
    expect(klikBulan(r('2026-12', 1), '2026-12', o)).toEqual(r('2026-12', 1));
    expect(klikBulan(r('2026-12', 3), '2026-12', o)).toEqual(r('2026-12', 1));
    expect(klikBulan(r('2026-12', 1), '2027-06', o)).toEqual(r('2026-12', 1)); // lebih dari 6 bulan
  });
  it('jumlah bulan yang tidak punya tarif dilewati', () => {
    const o = { maks: 6, tetap: true, boleh: (x: { jumlah: number }) => x.jumlah === 1 || x.jumlah >= 4 };
    expect(klikBulan(r('2026-12', 1), '2027-01', o)).toEqual(r('2026-12', 1));
    expect(klikBulan(r('2026-12', 4), '2027-03', o)).toEqual(r('2026-12', 1));
  });
  it('bulan pertama bisa diganti di tagihan, dan tidak melewati bulan yang sudah ditagih', () => {
    const o = { maks: 6, boleh: (x: { mulai: string; jumlah: number }) => !isiRentang(x).includes('2027-02') };
    expect(klikBulan(r('2026-12', 1), '2027-01', o)).toEqual(r('2026-12', 2));
    expect(klikBulan(r('2026-12', 2), '2026-12', o)).toEqual(r('2027-01', 1));
    expect(klikBulan(r('2026-12', 1), '2027-03', o)).toEqual(r('2027-03', 1));
    expect(klikBulan(r('2026-12', 1), '2026-10', o)).toEqual(r('2026-10', 3));
    expect(klikBulan(r('2026-12', 1), '2027-01', { maks: 1 })).toEqual(r('2027-01', 1));
  });
});
