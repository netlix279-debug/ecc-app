/** Cara bayar biaya kursus. */
export const TIPE_BAYAR = ['bulanan', 'paket2', 'paket3', 'paket4', 'paket5', 'paket6'] as const;
export type TipeBayar = (typeof TIPE_BAYAR)[number];
export const BULAN_TIPE: Record<TipeBayar, number> = { bulanan: 1, paket2: 2, paket3: 3, paket4: 4, paket5: 5, paket6: 6 };

/** Kelas privat (1-2 siswa): dibayar di muka per paket pertemuan, bukan per bulan. Hanya pertemuan yang dihadiri mengurangi paketnya. */
export const PRIVAT = 'privat8' as const;
export const PRIVAT_PERTEMUAN = 8;
export const PRIVAT_MAKS_SISWA = 2;
/** Sisa pertemuan yang memunculkan pengingat membeli paket berikutnya. */
export const PRIVAT_SISA_INGAT = 2;
/** Perlu ditulis "privat" di sebelah nama levelnya? Tidak bila nama levelnya sudah menyebutnya. */
export const tandaPrivat = (privat: boolean | undefined, level: string) => !!privat && !/privat/i.test(level);
export const TIPE_DAFTAR = [...TIPE_BAYAR, PRIVAT] as const;
export type TipeDaftar = (typeof TIPE_DAFTAR)[number];
export const TIPE_LABEL: Record<TipeDaftar, string> = {
  ...(Object.fromEntries(TIPE_BAYAR.map((t) => [t, t === 'bulanan' ? 'Bulanan' : `Paket ${BULAN_TIPE[t]} bulan`])) as Record<TipeBayar, string>), privat8: `Privat, ${PRIVAT_PERTEMUAN} pertemuan`,
};

/** Yang diatur di menu Tarif: harga biaya kursus per bulan menurut lamanya, harga satu paket privat, dan biaya ujian atau try out per level. */
export const JENIS_TARIF = ['bulanan', 'paket23', 'paket4plus', 'privat8', 'ujian'] as const;
export type JenisTarif = (typeof JENIS_TARIF)[number];
export const JENIS_TARIF_LABEL: Record<JenisTarif, string> = { bulanan: '1 bulan', paket23: '2-3 bulan', paket4plus: 'Lebih dari 3 bulan', privat8: `Privat, ${PRIVAT_PERTEMUAN} pertemuan`, ujian: 'Ujian / try out' };
/** Nama jenis tarif, termasuk jenis lama (harga total per paket) yang masih ada di riwayat usulan. */
export const labelTarif = (t: string) => (JENIS_TARIF_LABEL as Record<string, string>)[t] ?? `${(TIPE_LABEL as Record<string, string>)[t] ?? t} (total)`;
/** Harga per bulan yang dipakai untuk satu cara bayar. */
export const jenisTarifUntuk = (t: TipeBayar): JenisTarif => (BULAN_TIPE[t] === 1 ? 'bulanan' : BULAN_TIPE[t] <= 3 ? 'paket23' : 'paket4plus');
