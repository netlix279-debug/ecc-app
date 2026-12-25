import Loading from './components/Loading';
import type { ReactElement } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { PORTAL_ROLES } from '@ecc/shared';
import { AuthProvider, useAuth } from './auth';
import Layout from './components/Layout';
import { MENU } from './menu';
import AccessUsers from './pages/AccessUsers';
import Audit from './pages/Audit';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Kalender from './pages/Kalender';
import { AturPassword, LupaPassword } from './pages/LupaPassword';
import Panduan from './pages/Panduan';
import Absensi from './pages/Absensi';
import Nilai from './pages/Nilai';
import Pengaturan from './pages/Pengaturan';
import Registrasi from './pages/Registrasi';
import Siswa from './pages/Siswa';
import Ujian from './pages/Ujian';
import Raport from './pages/Raport';
import Pesan from './pages/Pesan';
import PerubahanSiswa from './pages/PerubahanSiswa';
import Cuti from './pages/Cuti';
import Tagihan from './pages/Tagihan';
import Tarif from './pages/Tarif';
import PengaturanAlert from './pages/PengaturanAlert';
import Approvals from './pages/Approvals';
import GantiPasswordAwal from './pages/GantiPasswordAwal';
import Placeholder from './pages/Placeholder';
import Profile from './pages/Profile';
import ResourcePage from './pages/Resource';
import Ruang from './pages/Ruang';
import { UiProvider } from './components/Ui';
import VersiBaru from './components/VersiBaru';
import './styles.css';
import '@ecc/ui/ui.css';

const PLACEHOLDER_ROUTES = MENU.flatMap((s) => s.items).filter((i) => i.phase);

function Guarded({ visible, children }: { visible: boolean; children: ReactElement }) {
  return visible ? children : <p className="error">Anda tidak memiliki akses ke halaman ini.</p>;
}

function Shell() {
  const auth = useAuth();
  const { user, loading, logout, hasRole } = auth;
  const { pathname } = useLocation();
  if (pathname === '/atur-password') return <AturPassword />;
  if (loading) return <div className="center"><Loading /></div>;
  if (!user) return pathname === '/lupa-password' ? <LupaPassword /> : <Login />;
  if (!hasRole(...PORTAL_ROLES))
    return (
      <div className="center">
        <div className="panel login">
          <h2>Akun ini bukan akun portal</h2>
          <p className="muted">Siswa menggunakan aplikasi siswa, bukan portal ini.</p>
          <button onClick={logout}>Keluar</button>
        </div>
      </div>
    );
  if (user.ganti_password) return <GantiPasswordAwal />;
  const item = (to: string) => MENU.flatMap((s) => s.items).find((i) => i.to === to)!;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Guarded visible={item('/').visible(auth)}><Dashboard /></Guarded>} />
        <Route path="access" element={<Guarded visible={item('/access').visible(auth)}><AccessUsers /></Guarded>} />
        <Route path="audit" element={<Guarded visible={item('/audit').visible(auth)}><Audit /></Guarded>} />
        {(['guru', 'level', 'buku', 'jadwal'] as const).map((k) => (
          <Route key={k} path={k} element={<Guarded visible={item('/' + k).visible(auth)}><ResourcePage resource={k} /></Guarded>} />
        ))}
        {([['siswa', Siswa], ['registrasi', Registrasi], ['absensi', Absensi], ['nilai', Nilai], ['ujian', Ujian], ['raport', Raport], ['perubahan-siswa', PerubahanSiswa], ['cuti', Cuti], ['tagihan', Tagihan], ['tarif', Tarif], ['pengaturan', Pengaturan], ['pengaturan-alert', PengaturanAlert]] as const).map(([k, Page]) => (
          <Route key={k} path={k} element={<Guarded visible={item('/' + k).visible(auth)}><Page /></Guarded>} />
        ))}
        <Route path="kalender" element={<Guarded visible={item('/kalender').visible(auth)}><Kalender /></Guarded>} />
        <Route path="pesan" element={<Guarded visible={item('/pesan').visible(auth)}><Pesan jenis="umum" /></Guarded>} />
        <Route path="blast-tagihan" element={<Guarded visible={item('/blast-tagihan').visible(auth)}><Pesan jenis="tagihan" /></Guarded>} />
        <Route path="ruang" element={<Guarded visible={item('/ruang').visible(auth)}><Ruang /></Guarded>} />
        <Route path="approval" element={<Guarded visible={item('/approval').visible(auth)}><Approvals /></Guarded>} />
        <Route path="panduan/:modul?" element={<Panduan />} />
        <Route path="profile" element={<Profile />} />
        {PLACEHOLDER_ROUTES.map((i) => (
          <Route key={i.to} path={i.to.slice(1)} element={<Guarded visible={i.visible(auth)}><Placeholder /></Guarded>} />
        ))}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return <AuthProvider><UiProvider><VersiBaru /><Shell /></UiProvider></AuthProvider>;
}
