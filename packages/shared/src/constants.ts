/** Pilihan hubungan wali dengan siswa (dipakai API, portal, dan web). */
export const WALI_HUBUNGAN = ['Orang tua', 'Keluarga', 'Kerabat'] as const;
export type WaliHubungan = (typeof WALI_HUBUNGAN)[number];
