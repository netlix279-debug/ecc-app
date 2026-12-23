import {
  Award, BadgeCheck, DoorOpen, BookOpen, CalendarDays, CalendarRange, ClipboardCheck, ClipboardList, GraduationCap, Layers, LayoutDashboard,
  Megaphone, MessageSquare, Settings, UserPlus, Presentation, Receipt, ScrollText, ShieldCheck, Tag, UserCog, Users, type LucideIcon,
} from 'lucide-react';
import type { AuthState } from './auth';

export interface MenuItem {
  label: string;
  to: string;
  icon: LucideIcon;
  phase?: string; // fase pengerjaan; tanpa nilai berarti halaman sudah ada
  visible: (a: AuthState) => boolean;
}
export interface MenuSegment { segment: string; items: MenuItem[] }

const read = (m: Parameters<AuthState['allowed']>[0]) => (a: AuthState) => a.allowed(m, 'read');

/** Satu objek = satu segmen di sidebar. Modul baru cukup ditambahkan di sini (+ route di App.tsx). */
export const MENU: MenuSegment[] = [
  {
    segment: 'Overview',
    items: [
      { label: 'Dashboard', to: '/', icon: LayoutDashboard, visible: (a) => a.allowed('dashboard_siswa', 'read') || a.allowed('dashboard_keuangan', 'read') },
      { label: 'Kalender', to: '/kalender', icon: CalendarRange, visible: read('kalender') },
    ],
  },
  {
    segment: 'Data Master',
    items: [
      { label: 'Siswa', to: '/siswa', icon: Users, visible: read('siswa') },
      { label: 'Guru', to: '/guru', icon: Presentation, visible: read('guru') },
      { label: 'Level', to: '/level', icon: Layers, visible: read('level') },
      { label: 'Buku', to: '/buku', icon: BookOpen, visible: read('buku') },
      { label: 'Jadwal', to: '/jadwal', icon: CalendarDays, visible: read('jadwal') },
      { label: 'Ruang', to: '/ruang', icon: DoorOpen, visible: read('jadwal') },
    ],
  },
  {
    segment: 'Akademik',
    items: [
      { label: 'Absensi', to: '/absensi', icon: ClipboardCheck, visible: read('absensi') },
      { label: 'Nilai', to: '/nilai', icon: GraduationCap, visible: read('nilai') },
      { label: 'Ujian / Try Out', to: '/ujian', icon: ClipboardList, visible: read('ujian') },
      { label: 'Raport', to: '/raport', icon: Award, visible: read('raport') },
    ],
  },
  {
    segment: 'Keuangan',
    items: [
      { label: 'Tagihan', to: '/tagihan', icon: Receipt, visible: read('tagihan') },
      { label: 'Tarif', to: '/tarif', icon: Tag, visible: (a) => a.hasRole('SA', 'Admin', 'Staff', 'Principal') },
    ],
  },
  {
    segment: 'Komunikasi',
    items: [
      { label: 'Pesan', to: '/pesan', icon: MessageSquare, visible: read('pesan') },
      { label: 'Kirim Tagihan', to: '/blast-tagihan', icon: Megaphone, visible: read('blast_tagihan') },
    ],
  },
  {
    segment: 'Pendaftaran & Approval',
    items: [
      { label: 'Registrasi', to: '/registrasi', icon: UserPlus, visible: (a) => a.hasRole('SA', 'Admin', 'Staff') },
      { label: 'Approval', to: '/approval', icon: BadgeCheck, visible: (a) => a.hasRole('SA', 'Admin', 'Staff') },
      { label: 'Ubah Data Siswa', to: '/perubahan-siswa', icon: UserCog, visible: (a) => a.hasRole('SA', 'Admin', 'Staff') },
    ],
  },
  {
    segment: 'Sistem',
    items: [
      { label: 'Access Management', to: '/access', icon: ShieldCheck, visible: read('access') },
      { label: 'Pengaturan', to: '/pengaturan', icon: Settings, visible: (a) => a.hasRole('SA', 'Admin') },
      { label: 'Audit Log', to: '/audit', icon: ScrollText, visible: read('audit') },
    ],
  },
];

export function visibleMenu(a: AuthState): MenuSegment[] {
  return MENU.map((s) => ({ ...s, items: s.items.filter((i) => i.visible(a)) })).filter((s) => s.items.length > 0);
}

export function titleFor(pathname: string, a: AuthState): string {
  if (pathname.startsWith('/profile')) return 'Profil saya';
  if (pathname.startsWith('/panduan')) return 'User manual';
  const all = MENU.flatMap((s) => s.items);
  const hit = all.filter((i) => (i.to === '/' ? pathname === '/' : pathname === i.to || pathname.startsWith(i.to + '/')))[0];
  return hit && hit.visible(a) ? hit.label : 'ECC Portal';
}
