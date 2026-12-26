/** Cara bayar biaya kursus. Harga paket adalah harga total untuk semua bulannya. */
export const TIPE_BAYAR = ['bulanan', 'paket2', 'paket3', 'paket4', 'paket5', 'paket6'] as const;
export type TipeBayar = (typeof TIPE_BAYAR)[number];
export const BULAN_TIPE: Record<TipeBayar, number> = { bulanan: 1, paket2: 2, paket3: 3, paket4: 4, paket5: 5, paket6: 6 };
export const TIPE_LABEL = Object.fromEntries(TIPE_BAYAR.map((t) => [t, t === 'bulanan' ? 'Bulanan' : `Paket ${BULAN_TIPE[t]} bulan`])) as Record<TipeBayar, string>;
/** Yang bisa diatur di menu Tarif: biaya kursus, dan biaya ujian atau try out per level. */
export const JENIS_TARIF = [...TIPE_BAYAR, 'ujian'] as const;
export type JenisTarif = (typeof JENIS_TARIF)[number];
export const JENIS_TARIF_LABEL: Record<JenisTarif, string> = {
  ...(Object.fromEntries(TIPE_BAYAR.map((t) => [t, t === 'bulanan' ? 'Bulanan (per bulan)' : `${TIPE_LABEL[t]} (total)`])) as Record<TipeBayar, string>), ujian: 'Ujian / try out (sekali ikut)',
};
