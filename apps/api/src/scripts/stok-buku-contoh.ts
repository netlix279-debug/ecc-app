import type { Db } from '../core/db';

export const STOK_CONTOH = 20;
const AKSI = 'stok_buku_contoh';

/**
 * Mengisi stok contoh ke buku aktif yang stoknya masih 0. Diganti stok asli lewat stock opname sebelum aplikasi dipakai.
 * Hanya sekali, supaya buku yang habis terjual tidak terisi lagi. Buku yang sedang dihitung di stock opname dilewati, supaya selisihnya tidak salah.
 */
export async function isiStokBuku(tx: Db) {
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [AKSI]);
  if ((await tx.query('SELECT 1 FROM audit_logs WHERE action = $1 LIMIT 1', [AKSI])).length) return { sudah_pernah: true, diisi: 0, ...(await ringkas(tx)) };
  const isi = await tx.query<{ id: string }>(
    `UPDATE buku b SET stok = $1, updated_at = now() WHERE b.status = 'approved' AND b.stok = 0
        AND NOT EXISTS (SELECT 1 FROM opname_buku_item i JOIN opname_buku o ON o.id = i.opname_id WHERE i.buku_id = b.id AND o.status IN ('draft','pending')) RETURNING b.id`, [STOK_CONTOH]);
  await tx.query(`INSERT INTO audit_logs (action, entity, meta) VALUES ($1, 'buku', $2::jsonb)`, [AKSI, JSON.stringify({ stok: STOK_CONTOH, buku: isi.map((b) => b.id) })]);
  return { sudah_pernah: false, diisi: isi.length, ...(await ringkas(tx)) };
}

const ringkas = async (tx: Db) => (await tx.query<{ buku_aktif: number; stok_kosong: number; stok_contoh: number }>(
  `SELECT count(*)::int AS buku_aktif, (count(*) FILTER (WHERE stok = 0))::int AS stok_kosong, (count(*) FILTER (WHERE stok = ${STOK_CONTOH}))::int AS stok_contoh FROM buku WHERE status = 'approved'`))[0]!;
