import { expect, it } from 'vitest';
import { HARGA_LEVEL, isiHargaBuku } from '../src/scripts/harga-buku-contoh';
import { isiStokBuku } from '../src/scripts/stok-buku-contoh';
import { isiStandar } from '../src/scripts/standar-2026';
import { setup } from './helpers';

it('harga buku contoh: hanya mengisi yang kosong, jumlah per level sama dengan dokumen, dan aman diulang', async () => {
  const { db } = await setup();
  await db.transaction((tx) => isiStandar(tx));
  await db.query(`UPDATE buku SET harga_jual = 99000, stok = 7 WHERE judul = 'Stream 2'`);
  const h = await db.transaction((tx) => isiHargaBuku(tx));
  expect(h).toMatchObject({ di_luar_dokumen: 0, buku_aktif: 50, masih_kosong: 0, sudah_berharga_sebelumnya: 1 });
  expect(h.diisi).toHaveLength(49);
  const jumlah = await db.query<{ nama: string; t: number }>(`SELECT l.nama, sum(b.harga_jual)::int AS t FROM buku b JOIN levels l ON l.id = b.level_id WHERE b.status = 'approved' GROUP BY l.nama`);
  expect(jumlah).toHaveLength(Object.keys(HARGA_LEVEL).length);
  for (const x of jumlah) expect(x.t, x.nama).toBe(x.nama === 'Intermediate Writing' ? 99000 : HARGA_LEVEL[x.nama]![0]);
  expect((await db.transaction((tx) => isiHargaBuku(tx))).diisi).toEqual([]);
  // stok: hanya yang 0, dan hanya sekali
  expect(await db.transaction((tx) => isiStokBuku(tx))).toMatchObject({ sudah_pernah: false, diisi: 49, buku_aktif: 50, stok_kosong: 0, stok_contoh: 49 });
  await db.query(`UPDATE buku SET stok = 0 WHERE judul = 'Stream 1'`);
  expect(await db.transaction((tx) => isiStokBuku(tx))).toMatchObject({ sudah_pernah: true, diisi: 0, stok_kosong: 1 });
});
