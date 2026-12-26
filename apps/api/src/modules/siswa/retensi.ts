import { SIMPAN_PENDAFTAR_HARI } from '@ecc/shared';
import { audit } from '../../core/audit';
import type { Db } from '../../core/db';

export const NAMA_DIHAPUS = 'Data sudah dihapus';

/**
 * Menghapus data pribadi dan bukti bayar pendaftar yang ditolak atau dibatalkan setelah masa simpannya lewat.
 * Kode, status, program, tahun lahir, dan tanggalnya tetap ada supaya jumlah di laporan tidak berubah. Email kosong menandai yang sudah dihapus.
 * Dijalankan saat API menyala dan tiap jam.
 */
export async function hapusDataPendaftar(db: Db, hari = SIMPAN_PENDAFTAR_HARI): Promise<number> {
  return db.transaction(async (tx) => {
    const rows = await tx.query(
      `UPDATE registrasi SET nama = $2, email = '', tgl_lahir = date_trunc('year', tgl_lahir)::date, jenis_kelamin = NULL, alamat = NULL, hp = NULL, sekolah = NULL, kelas_sekolah = NULL, kecamatan = NULL,
              wali_nama = NULL, wali_hp = NULL, wali_hubungan = NULL, password_hash = NULL, bukti_nama = NULL, bukti_tipe = NULL, bukti_data = NULL, reason = NULL, setuju_nama = NULL, setuju_promosi = false
        WHERE status IN ('rejected','cancelled') AND siswa_id IS NULL AND email <> '' AND coalesce(decided_at, created_at) < now() - make_interval(days => $1::int) RETURNING id`, [hari, NAMA_DIHAPUS]);
    if (rows.length) await audit(tx, { action: 'registrasi_data_dihapus', entity: 'registrasi', meta: { jumlah: rows.length, hari } });
    return rows.length;
  });
}
