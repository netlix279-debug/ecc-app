import { LayoutDashboard, ScrollText, Settings, ShieldCheck, Users } from 'lucide-react';

// Tambah modul baru di sini: satu objek = satu segment di sidebar.
// `perm` menentukan siapa yang melihat menu (RBAC); route tetap dijaga di App.jsx dan di backend.
export const MENU = [
  { segment: 'Overview', items: [{ label: 'Dashboard', to: '/', icon: LayoutDashboard, perm: 'dashboard.view' }] },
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
