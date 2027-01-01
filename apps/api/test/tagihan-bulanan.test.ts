import { beforeAll, describe, expect, it } from 'vitest';
import { prosesTagihanBulanan } from '../src/modules/keuangan/bulanan';
import { setup } from './helpers';

let db: Awaited<ReturnType<typeof setup>>['db'];
beforeAll(async () => { ({ db } = await setup()); });

describe('tagihan bulanan otomatis tiap tanggal 14', () => {
  it('belum tanggal 14: tidak membuat apa-apa', async () => {
    expect(await prosesTagihanBulanan(db, '2027-01-13')).toBeNull();
  });
  it('mulai tanggal 14 (semua program): membuat periode bulan itu, aman diulang', async () => {
    const a = await prosesTagihanBulanan(db, '2027-01-14');
    expect(a).toEqual({ periode: '2027-01-01', dibuat: 0, dilewati: 0 });
    const b = await prosesTagihanBulanan(db, '2027-01-20');
    expect(b?.periode).toBe('2027-01-01');
  });
});
