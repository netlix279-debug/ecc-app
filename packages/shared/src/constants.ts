/** Pilihan hubungan wali dengan siswa (dipakai API, portal, dan web). */
export const WALI_HUBUNGAN = ['Orang tua', 'Keluarga', 'Kerabat'] as const;
export type WaliHubungan = (typeof WALI_HUBUNGAN)[number];

/** Metode pembayaran (dipakai API, portal, dan web). Urutannya dipakai sebagai urutan pilihan. */
export const METODE_BAYAR = ['tunai', 'qris', 'transfer'] as const;
export type MetodeBayar = (typeof METODE_BAYAR)[number];
export const METODE_LABEL: Record<MetodeBayar, string> = { tunai: 'Tunai (cash)', qris: 'QRIS', transfer: 'Transfer bank' };
