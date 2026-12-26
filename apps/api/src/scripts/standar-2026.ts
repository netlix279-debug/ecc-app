import type { Db } from '../core/db';
import type { JenisTarif } from '@ecc/shared';

/**
 * Level, tarif, dan buku menurut "Classifying Standard 2026-2027" (dokumen harga pemilik).
 * CF per bulan: [bulanan, 2-3 bulan, 4 bulan ke atas]. null = dokumen tidak mencantumkan paketnya.
 */
type Cf = [number, number | null, number | null];
interface LevelStandar { nama: string; cf: Cf; ujian?: number; buku?: string[]; coding?: true; gratis?: number; /** nama level lama yang diganti namanya */ dari?: string }

const L = (nama: string, cf: Cf, x: Omit<LevelStandar, 'nama' | 'cf'> = {}): LevelStandar => ({ nama, cf, ...x });
const COD = { coding: true } as const;
export const STANDAR: Record<'inggris' | 'bimbel' | 'coding', LevelStandar[]> = {
  inggris: [
    L('Kinder', [185000, 180000, 175000], { ...COD, ujian: 85000, buku: ["Let's Speak English 1 & 2", 'Longman 1A'], dari: 'Beginner' }),
    L('Pre-Elementary', [195000, 190000, 185000], { ...COD, ujian: 70000, buku: ['Easy Understanding', 'Longman 1B'] }),
    L('Elementary One', [200000, 195000, 190000], { ...COD, ujian: 85000, buku: ["Let's Speak English 3", 'Preston 1', 'The Passage 1'], dari: 'Elementary' }),
    L('Elementary Two', [200000, 195000, 190000], { ...COD, ujian: 85000, buku: ["Let's Speak English 4 & 5", 'The Passage 2'] }),
    L('Elementary Three', [200000, 195000, 190000], { ...COD, ujian: 85000, buku: ["Let's Speak English 7", 'Preston 2', 'The Passage 3'] }),
    L('Beginner Speaking', [200000, 195000, 190000], { ujian: 85000, buku: ['How to Say It', 'Speaking', 'Get Smart'] }),
    L('Beginner Writing', [200000, 195000, 190000], { ujian: 85000, buku: ['Stream 1'] }),
    L('Basic One', [215000, 210000, 205000], { ujian: 90000, buku: ['Changing World 1', 'Guided Conversation 2'] }),
    L('Basic Two', [215000, 210000, 205000], { ujian: 90000, buku: ['Break Through 2', 'Guided Comp.', 'Oxford Pocket'] }),
    L('Basic Three', [220000, 215000, 210000], { ujian: 90000, buku: ['Cambridge Practice 1'] }),
    L('Pre-Intermediate', [225000, 220000, 215000], { ujian: 70000, buku: ['Cambridge Practice 2', 'World Power 1500'] }),
    L('Intermediate One', [230000, 225000, 220000], { ujian: 95000, buku: ['Kernel Lesson Intermediate', 'World Power 3000'], dari: 'Intermediate' }),
    L('Intermediate Two', [230000, 225000, 220000], { ujian: 95000, buku: ['Break Through 3', 'World Power 3000'], dari: 'Upper Intermediate' }),
    L('Advance', [245000, 242000, 240000], { ujian: 100000, buku: ['Kernel Lesson Upper Intermediate', 'World Power 4500'], dari: 'Advanced' }),
    L('Intermediate Speaking', [250000, 245000, 240000], { buku: ['Dialogue Situational', 'Supplementary Speech'] }),
    L('Intermediate Writing', [250000, 245000, 240000], { buku: ['Stream 2'] }),
    L('Upper Intermediate Speaking', [250000, 245000, 240000], { buku: ['Dialogue Situational', 'Supplementary Speech'] }),
    L('Upper Intermediate Writing', [250000, 245000, 240000], { buku: ['Stream 3'] }),
  ],
  // judul buku Eurika dan Coding tidak ada di dokumen; satu paket contoh per level atas permintaan pemilik
  bimbel: [
    L('Calistung', [245000, 238000, 235000], { ...COD, buku: ['Paket Buku Calistung'], ujian: 50000 }),
    L('SD 1', [255000, 248000, 245000], { ...COD, buku: ['Paket Buku Kelas 1'], ujian: 50000, dari: 'SD Kelas 1' }),
    L('SD 2', [255000, 248000, 245000], { ...COD, buku: ['Paket Buku Kelas 2'], ujian: 50000, dari: 'SD Kelas 2' }),
    L('SD 3', [200000, 193000, 190000], { ...COD, buku: ['Paket Buku Kelas 3'], ujian: 50000, dari: 'SD Kelas 3' }),
    L('SD 4', [200000, 193000, 190000], { ...COD, buku: ['Paket Buku Kelas 4'], ujian: 50000, dari: 'SD Kelas 4' }),
    L('SD 5', [200000, 193000, 190000], { ...COD, buku: ['Paket Buku Kelas 5'], ujian: 50000, dari: 'SD Kelas 5' }),
    L('SD 6', [255000, 248000, 245000], { ...COD, buku: ['Paket Buku Kelas 6'], ujian: 50000, dari: 'SD Kelas 6' }),
    L('SMP 7', [225000, 218000, 215000], { ...COD, buku: ['Paket Buku Kelas 7'], ujian: 50000, dari: 'SMP Kelas 1' }),
    L('SMP 8', [225000, 218000, 215000], { ...COD, buku: ['Paket Buku Kelas 8'], ujian: 50000, dari: 'SMP Kelas 2' }),
    L('SMP 9', [265000, 258000, 255000], { buku: ['Paket Buku Kelas 9'], ujian: 55000, dari: 'SMP Kelas 3' }),
    L('SMA 10', [255000, 248000, 245000], { buku: ['Paket Buku Kelas 10'], ujian: 55000, dari: 'SMA Kelas 1' }),
    L('SMA 11', [255000, 248000, 245000], { buku: ['Paket Buku Kelas 11'], ujian: 55000, dari: 'SMA Kelas 2' }),
    L('SMA 12', [310000, 300000, 290000], { buku: ['Paket Buku Kelas 12'], ujian: 55000, dari: 'SMA Kelas 3' }),
    L('Kelas UTBK', [410000, null, null]),
  ],
  coding: [
    L('Coding Level 1', [135000, null, null], { gratis: 5, buku: ['Paket Buku Coding Level 1'], dari: 'Dasar' }),
    L('Coding Level 2', [135000, null, null], { ujian: 65000, dari: 'Menengah' }),
    L('Coding Level 3', [145000, null, null], { ujian: 65000, dari: 'Lanjutan' }),
    L('Coding Level 4', [145000, null, null], { ujian: 65000 }),
  ],
};

const tarifLevel = (l: LevelStandar) => [['bulanan', l.cf[0]], ['paket23', l.cf[1]], ['paket4plus', l.cf[2]], ['ujian', l.ujian ?? null]] as [JenisTarif, number | null][];

/** Biaya registrasi untuk semua level (keputusan pemilik). Pendaftaran yang sudah masuk tetap memakai biaya saat mereka mendaftar. */
export const BIAYA_REGISTRASI = 95000;
/** Per 8 pertemuan. */
const HARGA_PRIVAT = 1_200_000;
const SUDAH = 'standar_2026_2027';
export type HasilStandar = Record<'level_diganti_nama' | 'level_baru' | 'level_dihapus' | 'level_dinonaktifkan' | 'tarif_dihapus' | 'tarif_baru' | 'usulan_tarif_dibatalkan' | 'buku_dihapus' | 'buku_dinonaktifkan' | 'buku_baru' | 'pengajuan_dibatalkan', number>;

/**
 * Mengganti level, tarif, buku, dan biaya registrasi dengan isi dokumen. Panggil di dalam transaksi. Hanya bisa sekali, supaya harga dan stok yang diubah sesudahnya tidak tertimpa.
 * Level lama yang ada padanannya diganti namanya, jadi siswa, jadwal, absensi, dan nilainya tetap tersambung.
 * Yang sudah tidak dipakai dihapus; yang masih dirujuk data siswa atau tagihan dinonaktifkan.
 */
export async function isiStandar(tx: Db): Promise<HasilStandar | null> {
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [SUDAH]);
  if ((await tx.query('SELECT 1 FROM settings WHERE key = $1', [SUDAH])).length) return null;
  const n = async (sql: string, args: unknown[] = []) => (await tx.query(sql, args)).length;
  const h: HasilStandar = { level_diganti_nama: 0, level_baru: 0, level_dihapus: 0, level_dinonaktifkan: 0, tarif_dihapus: 0, tarif_baru: 0, usulan_tarif_dibatalkan: 0, buku_dihapus: 0, buku_dinonaktifkan: 0, buku_baru: 0, pengajuan_dibatalkan: 0 };

  // pengajuan yang menunggu berisi data lama; bila disetujui belakangan akan menimpa data dokumen
  h.pengajuan_dibatalkan = await n(`UPDATE approval_requests SET status = 'cancelled', reason = 'Data diganti sesuai dokumen harga 2026-2027', decided_at = now() WHERE status = 'pending' AND entity_type IN ('level','buku') RETURNING id`);
  h.usulan_tarif_dibatalkan = await n(`UPDATE tarif_usulan SET status = 'cancelled', reason = 'Data diganti sesuai dokumen harga 2026-2027', decided_at = now() WHERE status = 'pending' RETURNING id`);
  h.tarif_dihapus = await n('DELETE FROM tarif RETURNING id');
  h.buku_dihapus = await n('DELETE FROM buku b WHERE NOT EXISTS (SELECT 1 FROM tagihan t WHERE t.buku_id = b.id) RETURNING id');
  h.buku_dinonaktifkan = await n(`UPDATE buku SET status = 'inactive', updated_at = now() WHERE status <> 'inactive' RETURNING id`);

  const dipakai: string[] = [];
  for (const [kode, levels] of Object.entries(STANDAR)) {
    const [p] = await tx.query<{ id: number }>('SELECT id FROM programs WHERE code = $1', [kode]);
    if (!p) throw new Error(`Program ${kode} tidak ditemukan.`);
    for (const [i, l] of levels.entries()) {
      const cari = async (nama?: string) => (nama ? (await tx.query<{ id: string }>('SELECT id FROM levels WHERE program_id = $1 AND lower(nama) = lower($2)', [p.id, nama]))[0]?.id : undefined);
      const ada = await cari(l.nama), lama = ada ? undefined : await cari(l.dari);
      let id = ada ?? lama;
      if (id) {
        await tx.query(`UPDATE levels SET nama = $2, urutan = $3, dapat_coding = $4, pertemuan_gratis = $5, status = 'approved', updated_at = now() WHERE id = $1`, [id, l.nama, i + 1, !!l.coding, l.gratis ?? 0]);
        if (lama) h.level_diganti_nama++;
      } else {
        id = (await tx.query<{ id: string }>(`INSERT INTO levels (program_id, nama, urutan, dapat_coding, pertemuan_gratis, status) VALUES ($1,$2,$3,$4,$5,'approved') RETURNING id`, [p.id, l.nama, i + 1, !!l.coding, l.gratis ?? 0]))[0]!.id;
        h.level_baru++;
      }
      dipakai.push(id);
      for (const [tipe, harga] of tarifLevel(l)) {
        if (harga === null) continue;
        await tx.query('INSERT INTO tarif (program_id, level_id, tipe, harga) VALUES ($1,$2,$3,$4)', [p.id, id, tipe, harga]);
        h.tarif_baru++;
      }
      // harga (jual dan beli) sengaja kosong: dokumen hanya memberi satu harga per level, dan pemilik mengisinya per buku. Penerbit dan stok juga tidak ada di dokumen.
      for (const judul of l.buku ?? []) {
        await tx.query(`INSERT INTO buku (judul, penerbit, stok, program_id, level_id, status) VALUES ($1,'Belum diisi',0,$2,$3,'approved')`, [judul, p.id, id]);
        h.buku_baru++;
      }
    }
  }
  // privat: satu harga untuk semua level Bahasa Inggris dan Bimbel; Coding tidak disebut di dokumen
  for (const kode of ['inggris', 'bimbel']) h.tarif_baru += await n(`INSERT INTO tarif (program_id, level_id, tipe, harga) SELECT id, NULL, 'privat8', ${HARGA_PRIVAT} FROM programs WHERE code = $1 RETURNING id`, [kode]);
  const sisa = await tx.query<{ id: string; terpakai: boolean }>(
    `SELECT l.id, (EXISTS (SELECT 1 FROM enrollment x WHERE x.level_id = l.id) OR EXISTS (SELECT 1 FROM registrasi_program x WHERE x.level_id = l.id) OR EXISTS (SELECT 1 FROM jadwal x WHERE x.level_id = l.id)
        OR EXISTS (SELECT 1 FROM ujian x WHERE x.level_id = l.id) OR EXISTS (SELECT 1 FROM raport x WHERE x.level_id = l.id) OR EXISTS (SELECT 1 FROM buku x WHERE x.level_id = l.id)
        OR EXISTS (SELECT 1 FROM komponen_nilai k JOIN nilai v ON v.komponen_id = k.id WHERE k.level_id = l.id)) AS terpakai
       FROM levels l WHERE l.id <> ALL ($1::uuid[]) AND l.nama <> 'Placement Test' AND NOT l.privat`, [dipakai]);
  for (const s of sisa) {
    if (s.terpakai) h.level_dinonaktifkan += await n(`UPDATE levels SET status = 'inactive', updated_at = now() WHERE id = $1 AND status <> 'inactive' RETURNING id`, [s.id]);
    else h.level_dihapus += await n('DELETE FROM levels WHERE id = $1 RETURNING id', [s.id]);
  }
  await tx.query(`INSERT INTO settings (key, value) VALUES ('biaya_registrasi', $1) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, [String(BIAYA_REGISTRASI)]);
  await tx.query(`INSERT INTO settings (key, value) VALUES ($1, to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD'))`, [SUDAH]);
  await tx.query(`INSERT INTO audit_logs (action, entity, meta) VALUES ('standar_isi', 'levels', $1::jsonb)`, [JSON.stringify(h)]);
  return h;
}
