import {
  Award, BadgeCheck, BellRing, DoorOpen, BookOpen, CalendarDays, CalendarOff, CalendarRange, ClipboardCheck, ClipboardList, GraduationCap, Layers, LayoutDashboard,
  Megaphone, MessageSquare, Settings, UserPlus, Presentation, Receipt, ScrollText, ShieldCheck, Tag, UserCog, Users, type LucideIcon,
} from 'lucide-react';
import { canCreateRequest, isApprover, namaJenisUjian } from '@ecc/shared';
import type { AuthState } from './auth';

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

/** Satu objek = satu segmen di sidebar, pekerjaan harian di atas dan data yang jarang berubah di bawah. Modul baru cukup ditambahkan di sini (+ route di App.tsx). */
export const MENU: MenuSegment[] = [
  {
    segment: 'Ringkasan',
    items: [
      { label: 'Beranda', kata: 'dashboard overview laporan keuangan', to: '/', icon: LayoutDashboard, visible: () => true },
      { label: 'Kalender', to: '/kalender', icon: CalendarRange, visible: read('kalender') },
    ],
  },
  {
    segment: 'Pekerjaan harian',
    items: [
      { label: 'Registrasi', kata: 'pendaftaran siswa baru', to: '/registrasi', icon: UserPlus, visible: read('registrasi') },
      { label: 'Persetujuan', kata: 'approval', to: '/approval', icon: BadgeCheck, visible: (a) => { const r = a.user?.roles ?? []; return isApprover(r, 'buku') || canCreateRequest(r, 'buku'); } },
      { label: 'Ubah data siswa', to: '/perubahan-siswa', icon: UserCog, visible: mengurusSiswa },
      { label: 'Tagihan', kata: 'pembayaran invoice', to: '/tagihan', icon: Receipt, visible: read('tagihan') },
      { label: 'Cuti', kata: 'izin libur guru staf siswa berhalangan', to: '/cuti', icon: CalendarOff, visible: () => true },
      { label: 'Absensi', kata: 'kehadiran', to: '/absensi', icon: ClipboardCheck, visible: read('absensi') },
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
    segment: 'Komunikasi',
    items: [
      { label: 'Pesan', kata: 'pengumuman', to: '/pesan', icon: MessageSquare, visible: read('pesan') },
      { label: 'Pengingat tagihan', kata: 'kirim tagihan blast', to: '/blast-tagihan', icon: Megaphone, visible: read('blast_tagihan') },
    ],
  },
  {
    segment: 'Data master',
    items: [
      { label: 'Siswa', to: '/siswa', icon: Users, visible: read('siswa') },
      { label: 'Guru', to: '/guru', icon: Presentation, visible: read('guru') },
      { label: 'Jadwal', to: '/jadwal', icon: CalendarDays, visible: read('jadwal') },
      { label: 'Level', to: '/level', icon: Layers, visible: read('level') },
      { label: 'Buku', to: '/buku', icon: BookOpen, visible: read('buku') },
      { label: 'Ruang', to: '/ruang', icon: DoorOpen, visible: read('ruang') },
      { label: 'Tarif', kata: 'harga biaya kursus course fee', to: '/tarif', icon: Tag, visible: read('tarif') },
    ],
  },
  {
    segment: 'Sistem',
    items: [
      { label: 'Akun pengguna', kata: 'access management role peran', to: '/access', icon: ShieldCheck, visible: read('access') },
      { label: 'Pengaturan', kata: 'rekening qris whatsapp biaya registrasi', to: '/pengaturan', icon: Settings, visible: (a) => a.hasRole('SA', 'Admin') },
      { label: 'Pengaturan alert', kata: 'peringatan notifikasi stok buku absen lonceng', to: '/pengaturan-alert', icon: BellRing, visible: read('alert') },
      { label: 'Riwayat perubahan', kata: 'audit log', to: '/audit', icon: ScrollText, visible: read('audit') },
    ],
  },
];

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
