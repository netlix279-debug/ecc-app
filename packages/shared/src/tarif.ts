/** Cara bayar biaya kursus. */
export const TIPE_BAYAR = ['bulanan', 'paket2', 'paket3', 'paket4', 'paket5', 'paket6'] as const;
export type TipeBayar = (typeof TIPE_BAYAR)[number];
export const BULAN_TIPE: Record<TipeBayar, number> = { bulanan: 1, paket2: 2, paket3: 3, paket4: 4, paket5: 5, paket6: 6 };
export const TIPE_LABEL = Object.fromEntries(TIPE_BAYAR.map((t) => [t, t === 'bulanan' ? 'Bulanan' : `Paket ${BULAN_TIPE[t]} bulan`])) as Record<TipeBayar, string>;

/** Yang diatur di menu Tarif: harga biaya kursus per bulan menurut lamanya, dan biaya ujian atau try out per level. */
export const JENIS_TARIF = ['bulanan', 'paket23', 'paket4plus', 'ujian'] as const;
export type JenisTarif = (typeof JENIS_TARIF)[number];
export const JENIS_TARIF_LABEL: Record<JenisTarif, string> = { bulanan: '1 bulan', paket23: '2-3 bulan', paket4plus: 'Lebih dari 3 bulan', ujian: 'Ujian / try out' };
/** Nama jenis tarif, termasuk jenis lama (harga total per paket) yang masih ada di riwayat usulan. */
export const labelTarif = (t: string) => (JENIS_TARIF_LABEL as Record<string, string>)[t] ?? `${(TIPE_LABEL as Record<string, string>)[t] ?? t} (total)`;
/** Harga per bulan yang dipakai untuk satu cara bayar. */
export const jenisTarifUntuk = (t: TipeBayar): JenisTarif => (BULAN_TIPE[t] === 1 ? 'bulanan' : BULAN_TIPE[t] <= 3 ? 'paket23' : 'paket4plus');
