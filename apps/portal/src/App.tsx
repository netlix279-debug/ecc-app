import Loading from './components/Loading';
import { Suspense, useEffect, type ReactElement } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { PORTAL_ROLES } from '@ecc/shared';
import { halaman, siapkanHalaman } from '@ecc/ui';
import { AuthProvider, useAuth } from './auth';
import Layout from './components/Layout';
import { MENU } from './menu';
import Login from './pages/Login';
import { UiProvider } from './components/Ui';
import VersiBaru from './components/VersiBaru';
import './styles.css';
import '@ecc/ui/ui.css';

const AccessUsers = halaman(() => import('./pages/AccessUsers'));
const Audit = halaman(() => import('./pages/Audit'));
const Dashboard = halaman(() => import('./pages/Dashboard'));
const Kalender = halaman(() => import('./pages/Kalender'));
const Panduan = halaman(() => import('./pages/Panduan'));
const Absensi = halaman(() => import('./pages/Absensi'));
const Nilai = halaman(() => import('./pages/Nilai'));
const Pengaturan = halaman(() => import('./pages/Pengaturan'));
const Registrasi = halaman(() => import('./pages/Registrasi'));
const DaftarBaru = halaman(() => import('./pages/DaftarBaru'));
const Siswa = halaman(() => import('./pages/Siswa'));
const JumlahSiswa = halaman(() => import('./pages/JumlahSiswa'));
const Ujian = halaman(() => import('./pages/Ujian'));
const Raport = halaman(() => import('./pages/Raport'));
const Pesan = halaman(() => import('./pages/Pesan'));
const Cuti = halaman(() => import('./pages/Cuti'));
const Buku = halaman(() => import('./pages/Buku'));
const Tagihan = halaman(() => import('./pages/Tagihan'));
const Tarif = halaman(() => import('./pages/Tarif'));
const Pengeluaran = halaman(() => import('./pages/Pengeluaran'));
const Payroll = halaman(() => import('./pages/Payroll'));
const SlipGaji = halaman(() => import('./pages/SlipGaji'));
const TutupBuku = halaman(() => import('./pages/TutupBuku'));
const Persetujuan = halaman(() => import('./pages/Persetujuan'));
const GantiPasswordAwal = halaman(() => import('./pages/GantiPasswordAwal'));
const Placeholder = halaman(() => import('./pages/Placeholder'));
const Profile = halaman(() => import('./pages/Profile'));
const ResourcePage = halaman(() => import('./pages/Resource'));
const Sekolah = halaman(() => import('./pages/Sekolah'));
const Ruang = halaman(() => import('./pages/Ruang'));
const AturPassword = halaman(() => import('./pages/LupaPassword').then((m) => ({ default: m.AturPassword })));
const LupaPassword = halaman(() => import('./pages/LupaPassword').then((m) => ({ default: m.LupaPassword })));

/** Halaman per alamat, diunduh lebih dulu saat portal dibuka langsung di alamat itu. */
const AWAL: Record<string, { muat: () => Promise<void> }> = {
  '': Dashboard, access: AccessUsers, audit: Audit, guru: ResourcePage, level: ResourcePage, buku: Buku, jadwal: ResourcePage, siswa: Siswa, registrasi: Registrasi, absensi: Absensi, nilai: Nilai,
  ujian: Ujian, raport: Raport, cuti: Cuti, tagihan: Tagihan, tarif: Tarif, pengeluaran: Pengeluaran, 'tutup-buku': TutupBuku, payroll: Payroll, 'slip-gaji': SlipGaji, pengaturan: Pengaturan, kalender: Kalender,
  pesan: Pesan, sekolah: Sekolah, ruang: Ruang, approval: Persetujuan, panduan: Panduan, profile: Profile, 'atur-password': AturPassword, 'lupa-password': LupaPassword,
};
// bersamaan dengan pemeriksaan sesi, supaya halamannya tidak menunggu giliran
void AWAL[window.location.pathname.split('/')[1] ?? '']?.muat();

const PLACEHOLDER_ROUTES = MENU.flatMap((s) => s.items).filter((i) => i.phase);

/** Halaman yang kini menjadi tab di halaman lain; alamat lamanya tetap bisa dibuka. */
const PINDAH = [['perubahan-siswa', '/approval?jenis=siswa'], ['blast-tagihan', '/tagihan?tab=pengingat'], ['pengaturan-alert', '/pengaturan?tab=alert']] as const;

function Guarded({ visible, children }: { visible: boolean; children: ReactElement }) {
  return visible ? children : <p className="error">Anda tidak memiliki akses ke halaman ini.</p>;
}

function Shell() {
  const auth = useAuth();
  const { user, loading, logout, hasRole } = auth;
  const { pathname } = useLocation();
  const masuk = !!user && hasRole(...PORTAL_ROLES);
  useEffect(() => (masuk ? siapkanHalaman(Object.values(AWAL)) : undefined), [masuk]);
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
      {/* layar penuh, tanpa menu samping */}
      <Route path="registrasi/baru" element={<Guarded visible={auth.allowed('registrasi', 'create')}><DaftarBaru /></Guarded>} />
      <Route element={<Layout />}>
        <Route index element={<Guarded visible={item('/').visible(auth)}><Dashboard /></Guarded>} />
        <Route path="access" element={<Guarded visible={item('/access').visible(auth)}><AccessUsers /></Guarded>} />
        <Route path="audit" element={<Guarded visible={item('/audit').visible(auth)}><Audit /></Guarded>} />
        {(['guru', 'level', 'jadwal'] as const).map((k) => (
          <Route key={k} path={k} element={<Guarded visible={item('/' + k).visible(auth)}><ResourcePage resource={k} /></Guarded>} />
        ))}
        {([['siswa', Siswa], ['jumlah-siswa', JumlahSiswa], ['buku', Buku], ['registrasi', Registrasi], ['absensi', Absensi], ['nilai', Nilai], ['ujian', Ujian], ['raport', Raport], ['cuti', Cuti], ['tagihan', Tagihan], ['tarif', Tarif], ['pengeluaran', Pengeluaran], ['tutup-buku', TutupBuku], ['payroll', Payroll], ['slip-gaji', SlipGaji], ['pengaturan', Pengaturan]] as const).map(([k, Page]) => (
          <Route key={k} path={k} element={<Guarded visible={item('/' + k).visible(auth)}><Page /></Guarded>} />
        ))}
        <Route path="kalender" element={<Guarded visible={item('/kalender').visible(auth)}><Kalender /></Guarded>} />
        <Route path="pesan" element={<Guarded visible={item('/pesan').visible(auth)}><Pesan jenis="umum" /></Guarded>} />
        {PINDAH.map(([lama, baru]) => <Route key={lama} path={lama} element={<Navigate to={baru} replace />} />)}
        <Route path="sekolah" element={<Guarded visible={item('/sekolah').visible(auth)}><Sekolah /></Guarded>} />
        <Route path="ruang" element={<Guarded visible={item('/ruang').visible(auth)}><Ruang /></Guarded>} />
        <Route path="approval" element={<Guarded visible={item('/approval').visible(auth)}><Persetujuan /></Guarded>} />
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
  return <AuthProvider><UiProvider><VersiBaru /><Suspense fallback={<div className="center"><Loading /></div>}><Shell /></Suspense></UiProvider></AuthProvider>;
}
