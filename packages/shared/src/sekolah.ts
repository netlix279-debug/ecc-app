/** Jenjang di daftar sekolah. Kampus untuk peserta yang kuliah. */
export const JENJANG_SEKOLAH = ['TK', 'SD', 'MI', 'SMP', 'MTs', 'SMA', 'SMK', 'MA', 'Kampus'] as const;
export type JenjangSekolah = (typeof JENJANG_SEKOLAH)[number];

export const TIDAK_SEKOLAH = 'Sudah tidak sekolah';
/** Pilihan "Kelas di sekolah". Kelas menentukan jenjang sekolah yang ditawarkan. */
export const KELAS_SEKOLAH: readonly { label: string; kelas: readonly string[]; jenjang: readonly JenjangSekolah[] }[] = [
  { label: 'TK', kelas: ['TK'], jenjang: ['TK'] },
  { label: 'SD / MI', kelas: [1, 2, 3, 4, 5, 6].map((n) => `Kelas ${n}`), jenjang: ['SD', 'MI'] },
  { label: 'SMP / MTs', kelas: [7, 8, 9].map((n) => `Kelas ${n}`), jenjang: ['SMP', 'MTs'] },
  { label: 'SMA / SMK / MA', kelas: [10, 11, 12].map((n) => `Kelas ${n}`), jenjang: ['SMA', 'SMK', 'MA'] },
  { label: 'Lainnya', kelas: ['Kuliah'], jenjang: ['Kampus'] },
  { label: 'Lainnya', kelas: [TIDAK_SEKOLAH], jenjang: [] },
];
/** Jenjang untuk satu kelas, atau null bila kelasnya belum dipilih atau masih tulisan lama. */
export const jenjangKelas = (kelas: string | null | undefined): readonly JenjangSekolah[] | null => KELAS_SEKOLAH.find((k) => k.kelas.includes(kelas ?? ''))?.jenjang ?? null;

/** Bentuk baku untuk membandingkan nama sekolah. Harus sama dengan fungsi sekolah_kunci di migrasi 031. */
export const kunciSekolah = (nama: string | null | undefined): string =>
  (nama ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/(^| )(sd|smp|sma|smk|ma|mi|mts) (negeri|n)( |$)/g, '$1$2n$4');

export interface PilihanSekolah { nama: string; jenjang: JenjangSekolah }
/** Mencari sekolah: semua potongan kata harus ada, urutannya bebas ("cil 05" menemukan SDN Cilincing 05 Pagi). Yang cocok dari awal kata didahulukan. */
export function cariSekolah<T extends PilihanSekolah>(daftar: readonly T[], q: string): T[] {
  const kata = kunciSekolah(q).split(' ').filter(Boolean);
  const nilai = (nama: string) => { const isi = kunciSekolah(nama).split(' '); return kata.reduce((n, k) => n + (isi.includes(k) ? 2 : isi.some((x) => x.startsWith(k)) ? 1 : 0), 0); };
  return daftar.filter((s) => { const k = kunciSekolah(s.nama); return kata.every((x) => k.includes(x)); })
    .map((s, i) => ({ s, i, n: nilai(s.nama) })).sort((a, b) => b.n - a.n || a.i - b.i).map((x) => x.s);
}
