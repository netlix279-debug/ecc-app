/** Jenjang di daftar sekolah. Kampus untuk peserta yang kuliah. */
export const JENJANG_SEKOLAH = ['TK', 'SD', 'MI', 'SMP', 'MTs', 'SMA', 'SMK', 'MA', 'Kampus'] as const;
export type JenjangSekolah = (typeof JENJANG_SEKOLAH)[number];

export const TIDAK_SEKOLAH = 'Lainnya';
/** Tulisan pilihan ini sebelum 27 Desember 2026; masih ada di data lama. */
const TIDAK_SEKOLAH_LAMA = 'Sudah tidak sekolah';
export const kelasKini = (kelas: string) => (kelas === TIDAK_SEKOLAH_LAMA ? TIDAK_SEKOLAH : kelas);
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
export const jenjangKelas = (kelas: string | null | undefined): readonly JenjangSekolah[] | null => KELAS_SEKOLAH.find((k) => k.kelas.includes(kelasKini(kelas ?? '')))?.jenjang ?? null;

/** Kelas untuk satu level Bimbel, misalnya "SMP 8" adalah "Kelas 8". Null untuk Calistung dan Kelas UTBK. */
function kelasLevel(level: string): string | null {
  const m = /^(SD|SMP|SMA) (?:Kelas )?(\d{1,2})$/.exec(level.trim());
  if (!m) return null;
  // nama level lama menghitung ulang dari 1 di tiap jenjang: SMP Kelas 2 = Kelas 8
  const awal = m[1] === 'SMA' ? 9 : m[1] === 'SMP' ? 6 : 0, n = Number(m[2]);
  return `Kelas ${n <= awal ? n + awal : n}`;
}
/** Level Bimbel untuk satu kelas di sekolah. Biasanya satu; kelas 12 dan yang tidak bersekolah masih memilih. Kosong bila Bimbel tidak punya level untuk kelas itu. */
export function levelBimbel<T extends { nama: string }>(levels: readonly T[], kelas: string | null | undefined): T[] {
  return levels.filter((l) => (/^calistung/i.test(l.nama) ? kelas === 'TK' || kelas === TIDAK_SEKOLAH : /utbk/i.test(l.nama) ? kelas === 'Kelas 12' || kelas === TIDAK_SEKOLAH : !!kelas && kelasLevel(l.nama) === kelas));
}
/** Untuk siapa level Bahasa Inggris biasanya, dari dokumen harga resmi 2026-2027. Level yang tidak disebut di dokumen tidak punya keterangan. */
const UMUM_LEVEL: Record<string, string> = {
  'kinder': 'umumnya TK sampai kelas 3 SD', 'pre-elementary': 'umumnya kelas 4 SD', 'elementary one': 'umumnya kelas 5 SD', 'elementary two': 'umumnya kelas 6 SD sampai 8 SMP',
  'elementary three': 'umumnya kelas 9 SMP, atau lulus Elementary Two', 'beginner speaking': 'setelah lulus Elementary Three', 'beginner writing': 'setelah lulus Elementary Three', 'basic one': 'umumnya kelas 10 sampai 11 SMA',
  'intermediate speaking': 'setelah lulus Beginner Writing', 'intermediate writing': 'setelah lulus Beginner Speaking', 'upper intermediate speaking': 'setelah lulus Intermediate Writing', 'upper intermediate writing': 'setelah lulus Intermediate Speaking',
};
export const umumLevel = (level: string): string | undefined => UMUM_LEVEL[level.trim().toLowerCase()];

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
