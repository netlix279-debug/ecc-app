import { PORTAL_ROLES, scopesOf, type Module, type Role } from './rbac';

export interface BatasAlert { label: string; awal: number; maks: number }
export interface JenisAlertInfo { label: string; arti: string; modul: Module; batas?: BatasAlert; batas2?: BatasAlert }

export const JENIS_ALERT = ['buku_ujian', 'stok_buku', 'siswa_absen', 'ujian_siap', 'jadwal_berakhir', 'tanpa_koordinator', 'menunggu_lama'] as const;
export type JenisAlert = (typeof JENIS_ALERT)[number];

/** Jenis alert yang bisa dipilih di halaman Pengaturan alert. `modul` = data yang harus boleh dibaca penerimanya. */
export const ALERT_JENIS: Record<JenisAlert, JenisAlertInfo> = {
  buku_ujian: { label: 'Buku kurang untuk ujian', arti: 'Stok buku level berikutnya lebih sedikit daripada jumlah siswa di kelas yang akan ujian. Siswa yang sudah punya bukunya tidak dihitung.', modul: 'buku',
    batas: { label: 'Muncul berapa hari sebelum ujian', awal: 30, maks: 120 } },
  stok_buku: { label: 'Stok buku hampir habis', arti: 'Stok satu judul kurang dari angka ini.', modul: 'buku', batas: { label: 'Stok kurang dari', awal: 5, maks: 365 } },
  siswa_absen: { label: 'Siswa sering tidak masuk', arti: 'Izin, sakit, dan alpa semuanya dihitung.', modul: 'absensi',
    batas: { label: 'Tidak masuk berturut-turut (kali)', awal: 2, maks: 30 }, batas2: { label: 'Atau tidak masuk dalam 30 hari (kali)', awal: 3, maks: 30 } },
  ujian_siap: { label: 'Ujian belum siap', arti: 'Ujian atau try out sudah dekat, tetapi peserta atau ruangnya belum ada.', modul: 'ujian', batas: { label: 'Muncul berapa hari sebelum ujian', awal: 7, maks: 60 } },
  jadwal_berakhir: { label: 'Jadwal kelas akan berakhir', arti: 'Tanggal selesai kelas sudah dekat dan belum ada jadwal lanjutannya.', modul: 'jadwal', batas: { label: 'Muncul berapa hari sebelum berakhir', awal: 30, maks: 120 } },
  tanpa_koordinator: { label: 'Program atau level tanpa koordinator', arti: 'Belum ada akun aktif yang memegangnya.', modul: 'access' },
  menunggu_lama: { label: 'Pendaftaran atau bukti bayar menunggu lama', arti: 'Belum diperiksa lebih dari jumlah hari ini.', modul: 'registrasi', batas: { label: 'Menunggu lebih dari (hari)', awal: 2, maks: 30 } },
};

/** Peran yang bisa menerima alert jenis ini: hanya yang memang boleh membaca datanya, bukan sekadar miliknya sendiri. */
export const peranAlert = (j: JenisAlert): Role[] => PORTAL_ROLES.filter((r) => scopesOf([r], ALERT_JENIS[j].modul, 'read').some((s) => s !== 'own'));
