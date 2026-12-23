/** Pilihan hubungan wali dengan siswa (dipakai API, portal, dan web). */
export const WALI_HUBUNGAN = ['Orang tua', 'Keluarga', 'Kerabat'] as const;
export type WaliHubungan = (typeof WALI_HUBUNGAN)[number];

/** Cuti siswa paling lama (bulan kalender). Lewat dari ini siswa dinonaktifkan dan membayar pendaftaran lagi. */
export const CUTI_MAKS_BULAN = 2;
/** Bulan pertama yang bebas biaya bila cuti mulai pada `tanggal` (YYYY-MM-DD). Bulan yang sudah berjalan tetap ditagih penuh, jadi hanya tanggal 1 yang langsung bebas. */
export const bulanBebasCuti = (tanggal: string) => (tanggal.endsWith('-01') ? tanggal : new Date(Date.UTC(Number(tanggal.slice(0, 4)), Number(tanggal.slice(5, 7)), 1)).toISOString().slice(0, 10));

/** Metode pembayaran (dipakai API, portal, dan web). Urutannya dipakai sebagai urutan pilihan. */
export const METODE_BAYAR = ['tunai', 'qris', 'transfer'] as const;
export type MetodeBayar = (typeof METODE_BAYAR)[number];
export const METODE_LABEL: Record<MetodeBayar, string> = { tunai: 'Tunai (cash)', qris: 'QRIS', transfer: 'Transfer bank' };
