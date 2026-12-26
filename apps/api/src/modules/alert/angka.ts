import type { Db } from '../../core/db';

/** Batas angka di Beranda koordinator, Laporan Principal, laporan absensi harian, dan persetujuan pengeluaran. `awal` berlaku selama belum diatur. */
export const ANGKA_DASHBOARD = {
  absen_beruntun: { awal: 3, min: 2, maks: 30 },
  nilai_turun: { awal: 1, min: 1, maks: 50 },
  hadir_min: { awal: 80, min: 1, maks: 100 },
  tagih_min: { awal: 80, min: 1, maks: 100 },
  pendapatan_turun: { awal: 10, min: 1, maks: 100 },
  kelas_sepi: { awal: 50, min: 1, maks: 100 },
  kelas_penuh: { awal: 90, min: 1, maks: 100 },
  harian_beruntun: { awal: 2, min: 1, maks: 30 },
  harian_sebulan: { awal: 3, min: 1, maks: 30 },
  /** rupiah: mulai nominal ini pengeluaran tidak cukup disetujui HR & Keuangan */
  pengeluaran_besar: { awal: 1_000_000, min: 1, maks: 1_000_000_000 },
} as const;
export type AngkaDashboard = Record<keyof typeof ANGKA_DASHBOARD, number>;
export async function angkaDashboard(db: Db): Promise<AngkaDashboard> {
  const kunci = Object.keys(ANGKA_DASHBOARD) as (keyof AngkaDashboard)[];
  const rows = await db.query<{ key: string; value: string }>('SELECT key, value FROM settings WHERE key = ANY($1::text[])', [kunci]);
  return Object.fromEntries(kunci.map((k) => [k, Number(rows.find((x) => x.key === k)?.value) || ANGKA_DASHBOARD[k].awal])) as AngkaDashboard;
}
