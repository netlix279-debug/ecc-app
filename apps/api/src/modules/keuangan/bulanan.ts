import type { Db } from '../../core/db';
import { createCourseFeeBulanan } from './service';

/** Tanggal WIB hari ini dalam bentuk YYYY-MM-DD. */
const hariIniWib = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);

/**
 * Tagihan bulanan otomatis (keputusan pemilik): mulai tanggal 14 tiap bulan, semua program.
 * Idempotent: enrollment yang sudah punya tagihan bulan itu dilewati oleh createCourseFeeBulanan,
 * jadi aman dipanggil berulang kali sepanjang hari.
 */
export async function prosesTagihanBulanan(db: Db, hari = hariIniWib()): Promise<{ periode: string; dibuat: number; dilewati: number } | null> {
  if (Number(hari.slice(8, 10)) < 14) return null;
  const periode = `${hari.slice(0, 7)}-01`;
  const { dibuat, dilewati } = await db.transaction((tx) => createCourseFeeBulanan(tx, { periode, actor: null })), hasil = { dibuat, dilewati };
  return { periode, ...hasil };
}
