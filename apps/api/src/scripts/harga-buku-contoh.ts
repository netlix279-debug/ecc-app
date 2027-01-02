import type { Db } from '../core/db';

/**
 * Harga jual contoh, per buku. Dokumen harga 2026-2027 hanya memberi satu harga per level: dibagi rata per judul, dibulatkan ke seribu, dengan jumlah yang tetap sama.
 * Diganti harga asli sebelum aplikasi dipakai. Kunci: nama level; isi: [harga level, judul...].
 */
export const HARGA_LEVEL: Record<string, [number, ...string[]]> = {
  Kinder: [215000, "Let's Speak English 1 & 2", 'Longman 1A'],
  'Pre-Elementary': [195000, 'Easy Understanding', 'Longman 1B'],
  'Elementary One': [220000, "Let's Speak English 3", 'Preston 1', 'The Passage 1'],
  'Elementary Two': [225000, "Let's Speak English 4 & 5", 'The Passage 2'],
  'Elementary Three': [220000, "Let's Speak English 7", 'Preston 2', 'The Passage 3'],
  'Beginner Speaking': [175000, 'How to Say It', 'Speaking', 'Get Smart'],
  'Beginner Writing': [115000, 'Stream 1'],
  'Basic One': [145000, 'Changing World 1', 'Guided Conversation 2'],
  'Basic Two': [220000, 'Break Through 2', 'Guided Comp.', 'Oxford Pocket'],
  'Basic Three': [115000, 'Cambridge Practice 1'],
  'Pre-Intermediate': [145000, 'Cambridge Practice 2', 'World Power 1500'],
  'Intermediate One': [160000, 'Kernel Lesson Intermediate', 'World Power 3000'],
  'Intermediate Two': [130000, 'Break Through 3', 'World Power 3000'],
  Advance: [150000, 'Kernel Lesson Upper Intermediate', 'World Power 4500'],
  'Intermediate Speaking': [115000, 'Dialogue Situational', 'Supplementary Speech'],
  'Intermediate Writing': [105000, 'Stream 2'],
  'Upper Intermediate Speaking': [105000, 'Dialogue Situational', 'Supplementary Speech'],
  'Upper Intermediate Writing': [105000, 'Stream 3'],
  Calistung: [170000, 'Paket Buku Calistung'],
  ...Object.fromEntries([240000, 215000, 245000, 245000, 245000, 265000, 240000, 240000, 220000, 270000, 355000, 285000].map((h, i) => [`${i < 6 ? 'SD' : i < 9 ? 'SMP' : 'SMA'} ${i + 1}`, [h, `Paket Buku Kelas ${i + 1}`] as [number, string]])),
  'Coding Level 1': [75000, 'Paket Buku Coding Level 1'],
};
const LAIN = 100000;

export function hargaBuku(level: string | null, judul: string): number {
  const [total, ...daftar] = HARGA_LEVEL[level ?? ''] ?? [0];
  const i = daftar.indexOf(judul);
  if (i < 0) return LAIN;
  const satu = Math.floor(total / daftar.length / 1000) * 1000;
  return i === 0 ? total - satu * (daftar.length - 1) : satu;
}

/** Mengisi harga jual buku aktif yang masih kosong. Harga yang sudah diisi, harga beli, dan stok tidak disentuh. */
export async function isiHargaBuku(tx: Db) {
  const buku = await tx.query<{ id: string; judul: string; level: string | null }>(
    `SELECT b.id, b.judul, l.nama AS level FROM buku b LEFT JOIN levels l ON l.id = b.level_id WHERE b.status = 'approved' AND b.harga_jual IS NULL ORDER BY l.program_id, l.urutan, b.judul FOR UPDATE OF b`);
  const diisi = buku.map((b) => ({ ...b, harga: hargaBuku(b.level, b.judul) }));
  for (const b of diisi) await tx.query('UPDATE buku SET harga_jual = $2, updated_at = now() WHERE id = $1 AND harga_jual IS NULL', [b.id, b.harga]);
  if (diisi.length) await tx.query(`INSERT INTO audit_logs (action, entity, meta) VALUES ('harga_buku_contoh', 'buku', $1::jsonb)`, [JSON.stringify({ buku: diisi })]);
  const [n] = await tx.query<{ aktif: number; kosong: number }>(`SELECT count(*)::int AS aktif, (count(*) FILTER (WHERE harga_jual IS NULL))::int AS kosong FROM buku WHERE status = 'approved'`);
  return { diisi, di_luar_dokumen: diisi.filter((b) => !HARGA_LEVEL[b.level ?? '']?.includes(b.judul)).length, buku_aktif: n!.aktif, masih_kosong: n!.kosong, sudah_berharga_sebelumnya: n!.aktif - n!.kosong - diisi.length };
}
