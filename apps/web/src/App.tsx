import Loading from './Loading';
import { useEffect, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { JenisUjian } from '@ecc/shared';
import { api, refreshSession, setToken } from './api';
import Bantuan from './pages/Bantuan';
import Daftar from './pages/Daftar';
import Depan from './pages/Depan';
import Status from './pages/Status';
import Masuk from './pages/Masuk';
import CariWeb from './CariWeb';
import Akun from './pages/Akun';
import { GantiPassword } from './pages/Profil';
import './styles.css';
import '@ecc/ui/ui.css';

export interface Me { id: string; name: string; email: string; roles: string[]; /** password dibuatkan kantor dan harus diganti dulu */ ganti_password?: boolean; jenis_ujian?: JenisUjian[] }

/** Pesan di halaman masuk setelah siswa dikeluarkan karena mengganti password. */
export interface InfoMasuk { info: string; email: string }

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [infoMasuk, setInfoMasuk] = useState<InfoMasuk | null>(null);
  const [ready, setReady] = useState(false);
  const { pathname } = useLocation();

  // pulihkan sesi dari cookie refresh bila ada
  useEffect(() => {
    refreshSession()
      .then(async (ada) => { if (ada) setMe((await api<{ user: Me }>('/auth/me')).user); })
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
      <Route path="/masuk" element={me ? <Navigate to="/akun" replace /> : <Masuk dari={infoMasuk} setMe={(m) => { setInfoMasuk(null); setMe(m); }} />} />
      <Route path="/akun/*" element={me && siswa && me.ganti_password ? <GantiPassword awal onSelesai={async (user) => setMe(user)} onKeluar={async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); setToken(null); setMe(null); }} /> : me ? <Akun me={me} siswa={siswa} onKeluar={(info) => { setInfoMasuk(info ?? null); setMe(null); }} /> : <Navigate to="/masuk" replace />} />
      <Route path="*" element={<Navigate to={siswa ? '/akun' : '/'} replace />} />
    </Routes>
  );
  // halaman masuk tampil layar penuh (split-screen) seperti portal
  if (!me && pathname === '/masuk') return routes;
  return (
    <>
      <header className="site-nav">
        <Link to={siswa ? '/akun' : '/'} className="brand"><span className="logo"><GraduationCap size={20} /></span><span>ECC<small>Pendaftaran dan portal siswa</small></span></Link>
        {siswa && !me?.ganti_password && <CariWeb />}
        <nav className="tabs" aria-label="Menu utama">
          {/* siswa yang sudah masuk memakai menu di area akunnya, jadi di sini cukup jalan pulangnya */}
          <NavLink to={siswa ? '/akun/beranda' : '/'} end>Home</NavLink>
          {!siswa && <>
            <NavLink to="/daftar">Daftar</NavLink>
            <NavLink to="/status">Cek status</NavLink>
            <NavLink to="/bantuan">Bantuan</NavLink>
            {me ? <NavLink to="/akun">Akun saya</NavLink> : <NavLink to="/masuk">Masuk</NavLink>}
          </>}
        </nav>
      </header>
      <div className={'wrap' + (pathname === '/' || pathname.startsWith('/akun') ? ' wide' : '')}>
        <main>{routes}</main>
      </div>
    </>
  );
}
