import { expect, it } from 'vitest';
import { HARGA_LEVEL, isiHargaBuku } from '../src/scripts/harga-buku-contoh';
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
});
