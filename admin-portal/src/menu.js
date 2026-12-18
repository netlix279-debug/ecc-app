import {
  BookOpen, CalendarCheck, CalendarDays, ClipboardList, GraduationCap, LayoutDashboard, School,
  ScrollText, Settings, ShieldCheck, UserRoundCog, Users, UsersRound,
} from 'lucide-react';

// Tambah modul baru di sini: satu objek = satu segment di sidebar.
// `perm` menentukan siapa yang melihat menu (RBAC); route tetap dijaga di App.jsx dan di backend.
export const MENU = [
  { segment: 'Overview', items: [{ label: 'Dashboard', to: '/', icon: LayoutDashboard, perm: 'dashboard.view' }] },
  {
    segment: 'Manajemen Sekolah',
    items: [
      { label: 'Profil Sekolah', to: '/school/profile', icon: School, perm: 'school.read' },
      { label: 'Tahun Ajaran & Kelas', to: '/school/classes', icon: GraduationCap, perm: 'school.read' },
      { label: 'Siswa', to: '/school/students', icon: UsersRound, perm: 'students.read' },
      { label: 'Guru', to: '/school/teachers', icon: UserRoundCog, perm: 'teachers.read' },
      { label: 'Mata Pelajaran', to: '/school/subjects', icon: BookOpen, perm: 'subjects.read' },
      { label: 'Jadwal Pelajaran', to: '/school/schedule', icon: CalendarDays, perm: 'subjects.read' },
      { label: 'Absensi', to: '/school/attendance', icon: CalendarCheck, perm: 'attendance.read' },
      { label: 'Nilai', to: '/school/grades', icon: ClipboardList, perm: 'grades.read' },
    ],
  },
  {
    segment: 'Access Management',
    items: [
      { label: 'Users', to: '/users', icon: Users, perm: 'users.read' },
      { label: 'Roles & Permissions', to: '/roles', icon: ShieldCheck, perm: 'roles.read' },
    ],
  },
  {
    segment: 'System',
    items: [
      { label: 'Settings', to: '/settings', icon: Settings, perm: 'settings.manage' },
      { label: 'Audit Log', to: '/audit', icon: ScrollText, perm: 'audit.read' },
    ],
  },
];
