import {
  Award, BadgeCheck, Banknote, FileText, HandCoins, DoorOpen, LockKeyhole, School, BookOpen, CalendarDays, CalendarOff, CalendarRange, ClipboardCheck, ClipboardList, GraduationCap, Layers, LayoutDashboard,
  MessageSquare, Settings, UserPlus, Presentation, Receipt, ScrollText, ShieldCheck, Tag, Users, type LucideIcon,
} from 'lucide-react';
import { namaJenisUjian } from '@ecc/shared';
import type { AuthState } from './auth';
import { tabSetuju } from './persetujuan';

export interface MenuItem {
  label: string;
  /** nama yang mengikuti pengguna, menggantikan label */
  nama?: (a: AuthState) => string;
  /** kata lain yang mungkin diketik di pencarian, misalnya nama lama menunya */
  kata?: string;
  to: string;
  icon: LucideIcon;
  phase?: string; // fase pengerjaan; tanpa nilai berarti halaman sudah ada
  visible: (a: AuthState) => boolean;
}
export interface MenuSegment { segment: string; items: MenuItem[] }

/** Satu menu untuk ujian (Bahasa Inggris) dan try out (Bimbel); namanya mengikuti program pengguna. */
export const namaUjian = (a: AuthState) => namaJenisUjian(a.user?.jenis_ujian);
/** Mengurus data siswa, bukan hanya datanya sendiri. */
export const mengurusSiswa = (a: AuthState) => ['all', 'program'].includes(a.cakupan('siswa', 'update') ?? '');
const read = (m: Parameters<AuthState['allowed']>[0]) => (a: AuthState) => a.allowed(m, 'read');

/** Kelompok menu menurut jenis pekerjaannya, yang sering dipakai di atas. Modul baru cukup ditambahkan di sini (+ route di App.tsx + panduannya). */
export const MENU: MenuSegment[] = [
  {
    segment: 'Ringkasan',
    items: [
      { label: 'Beranda', kata: 'dashboard overview laporan keuangan', to: '/', icon: LayoutDashboard, visible: () => true },
      { label: 'Kalender', to: '/kalender', icon: CalendarRange, visible: read('kalender') },
      { label: 'Persetujuan', kata: 'approval setujui ubah data siswa perubahan', to: '/approval', icon: BadgeCheck, visible: (a) => tabSetuju(a).length > 0 },
    ],
  },
  {
    segment: 'Harian',
    items: [
      { label: 'Registrasi', kata: 'pendaftaran siswa baru', to: '/registrasi', icon: UserPlus, visible: read('registrasi') },
      { label: 'Absensi', kata: 'kehadiran', to: '/absensi', icon: ClipboardCheck, visible: read('absensi') },
      { label: 'Cuti', kata: 'izin libur guru staf siswa berhalangan', to: '/cuti', icon: CalendarOff, visible: () => true },
      { label: 'Pesan', kata: 'pengumuman', to: '/pesan', icon: MessageSquare, visible: read('pesan') },
    ],
  },
  {
    segment: 'Akademik',
    items: [
      { label: 'Nilai', to: '/nilai', icon: GraduationCap, visible: read('nilai') },
      { label: 'Ujian & Try Out', nama: namaUjian, kata: 'ujian try out tryout', to: '/ujian', icon: ClipboardList, visible: (a) => a.allowed('ujian', 'read') && !!a.user?.jenis_ujian?.length },
      { label: 'Raport', to: '/raport', icon: Award, visible: read('raport') },
    ],
  },
  {
    segment: 'Keuangan',
    items: [
      { label: 'Tagihan', kata: 'spp iuran uang kursus bayar pembayaran invoice kwitansi pengingat tagihan kirim tagihan blast', to: '/tagihan', icon: Receipt, visible: read('tagihan') },
      { label: 'Pengeluaran', kata: 'uang keluar biaya belanja nota kas expenses', to: '/pengeluaran', icon: Banknote, visible: read('pengeluaran') },
      { label: 'Tutup buku', kata: 'kas loket harian selisih setor closing hitung uang', to: '/tutup-buku', icon: LockKeyhole, visible: read('tutup_buku') },
      { label: 'Payroll', kata: 'gaji honor insentif bpjs kasbon tarif guru pegawai thr tunjangan hari raya lebaran', to: '/payroll', icon: HandCoins, visible: read('payroll') },
      { label: 'Slip gaji', kata: 'gaji saya honor payslip thr tunjangan hari raya', to: '/slip-gaji', icon: FileText, visible: () => true },
      { label: 'Tarif', kata: 'harga biaya kursus course fee', to: '/tarif', icon: Tag, visible: read('tarif') },
    ],
  },
  {
    segment: 'Data',
    items: [
      { label: 'Siswa', to: '/siswa', icon: Users, visible: read('siswa') },
      { label: 'Jumlah siswa', kata: 'laporan rekap siswa per program level kelas', to: '/jumlah-siswa', icon: Users, visible: (a) => a.allowed('tagihan', 'read') && a.cakupan('tagihan', 'read') !== 'own' },
      { label: 'Guru', to: '/guru', icon: Presentation, visible: read('guru') },
      { label: 'Jadwal', to: '/jadwal', icon: CalendarDays, visible: read('jadwal') },
      { label: 'Level', to: '/level', icon: Layers, visible: read('level') },
      { label: 'Buku', kata: 'stok stock opname hitung rak pembelian pesan buku datang penerbit', to: '/buku', icon: BookOpen, visible: read('buku') },
      { label: 'Sekolah', kata: 'asal sekolah sd smp sma smk madrasah gabungkan', to: '/sekolah', icon: School, visible: read('sekolah') },
      { label: 'Ruang', to: '/ruang', icon: DoorOpen, visible: read('ruang') },
    ],
  },
  {
    segment: 'Sistem',
    items: [
      { label: 'Akun pengguna', kata: 'access management role peran', to: '/access', icon: ShieldCheck, visible: read('access') },
      { label: 'Pengaturan', kata: 'rekening qris whatsapp biaya registrasi pengaturan alert batas angka peringatan notifikasi stok buku absen lonceng', to: '/pengaturan', icon: Settings, visible: (a) => a.hasRole('SA', 'Admin') },
      { label: 'Riwayat perubahan', kata: 'audit log', to: '/audit', icon: ScrollText, visible: read('audit') },
    ],
  },
];
/** Kelompok yang selalu terbuka saat pertama masuk. Yang lain tertutup dulu bila menunya banyak. */
export const SEGMEN_TERBUKA = ['Ringkasan', 'Harian'];
/** Peran dengan menu sampai sebanyak ini melihat semuanya sekaligus, tanpa kelompok yang tertutup. */
export const MENU_BANYAK = 12;

export function visibleMenu(a: AuthState): MenuSegment[] {
  return MENU.map((s) => ({ ...s, items: s.items.filter((i) => i.visible(a)).map((i) => ({ ...i, label: i.nama?.(a) ?? i.label })) })).filter((s) => s.items.length > 0);
}

export function titleFor(pathname: string, a: AuthState): string {
  if (pathname.startsWith('/profile')) return 'Profil saya';
  if (pathname.startsWith('/panduan')) return 'User manual';
  const all = MENU.flatMap((s) => s.items);
  const hit = all.filter((i) => (i.to === '/' ? pathname === '/' : pathname === i.to || pathname.startsWith(i.to + '/')))[0];
  return hit && hit.visible(a) ? hit.nama?.(a) ?? hit.label : 'ECC Portal';
}
