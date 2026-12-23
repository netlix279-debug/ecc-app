import Loading from './Loading';
import { useEffect, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api, setToken } from './api';
import Bantuan from './pages/Bantuan';
import Daftar from './pages/Daftar';
import Depan from './pages/Depan';
import Status from './pages/Status';
import Masuk from './pages/Masuk';
import CariWeb from './CariWeb';
import Akun from './pages/Akun';
import './styles.css';
import '@ecc/ui/ui.css';

export interface Me { id: string; name: string; email: string; roles: string[] }

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const { pathname } = useLocation();

  // pulihkan sesi dari cookie refresh bila ada
  useEffect(() => {
    api<{ accessToken: string }>('/auth/refresh', { method: 'POST' })
      .then(async (r) => { setToken(r.accessToken); setMe((await api<{ user: Me }>('/auth/me')).user); })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  if (!ready) return <div className="wrap"><Loading /></div>;
  const siswa = !!me?.roles.includes('Siswa');
  const routes = (
    <Routes>
      {!siswa && <Route path="/" element={<Depan />} />}
      <Route path="/bantuan" element={siswa ? <Navigate to="/akun/bantuan" replace /> : <div className="card"><Bantuan /></div>} />
      {!siswa && <Route path="/daftar" element={<Daftar />} />}
      {!siswa && <Route path="/status" element={<Status />} />}
      {siswa && <Route path="/kalender" element={<Navigate to="/akun/kalender" replace />} />}
      <Route path="/masuk" element={me ? <Navigate to="/akun" replace /> : <Masuk setMe={setMe} />} />
      <Route path="/akun/*" element={me ? <Akun me={me} siswa={siswa} setMe={setMe} /> : <Navigate to="/masuk" replace />} />
      <Route path="*" element={<Navigate to={siswa ? '/akun' : '/'} replace />} />
    </Routes>
  );
  // halaman masuk tampil layar penuh (split-screen) seperti portal
  if (!me && pathname === '/masuk') return routes;
  return (
    <>
      <header className="site-nav">
        <Link to={siswa ? '/akun' : '/'} className="brand"><span className="logo"><GraduationCap size={20} /></span><span>ECC<small>Pendaftaran dan portal siswa</small></span></Link>
        {siswa && <CariWeb />}
        {/* siswa yang sudah masuk memakai menu di area akunnya */}
        {!siswa && (
          <nav className="tabs" aria-label="Menu utama">
            <NavLink to="/daftar">Daftar</NavLink>
            <NavLink to="/status">Cek status</NavLink>
            {me ? <NavLink to="/akun">Akun saya</NavLink> : <NavLink to="/masuk">Masuk</NavLink>}
          </nav>
        )}
      </header>
      <div className={'wrap' + (pathname === '/' || pathname.startsWith('/akun') ? ' wide' : '')}>
        <main>{routes}</main>
      </div>
    </>
  );
}
