import Loading from './Loading';
import { Suspense, useEffect, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { JenisUjian } from '@ecc/shared';
import { halaman, siapkanHalaman } from '@ecc/ui';
import { api, refreshSession, setToken } from './api';
import CariWeb from './CariWeb';
import './styles.css';
import '@ecc/ui/ui.css';

const Bantuan = halaman(() => import('./pages/Bantuan'));
const Daftar = halaman(() => import('./pages/Daftar'));
const Depan = halaman(() => import('./pages/Depan'));
const Status = halaman(() => import('./pages/Status'));
const Masuk = halaman(() => import('./pages/Masuk'));
const Akun = halaman(() => import('./pages/Akun'));
const GantiPassword = halaman(() => import('./pages/Profil').then((m) => ({ default: m.GantiPassword })));

// halaman pertama diunduh bersamaan dengan pemeriksaan sesi, supaya tidak menunggu giliran
void ({ '': Depan, daftar: Daftar, status: Status, masuk: Masuk, akun: Akun, bantuan: Bantuan } as Record<string, { muat: () => Promise<void> }>)[window.location.pathname.split('/')[1] ?? '']?.muat();

export interface Me { id: string; name: string; email: string; roles: string[]; /** password dibuatkan kantor dan harus diganti dulu */ ganti_password?: boolean; jenis_ujian?: JenisUjian[] }

/** Nama halaman di tab browser, dicocokkan dari awal alamat. */
const JUDUL: [string, string][] = [
  ['/akun/tagihan', 'Tagihan'], ['/akun/kalender', 'Kalender'], ['/akun/pesan', 'Pesan'], ['/akun/raport', 'Raport'], ['/akun/ujian', 'Ujian'], ['/akun/cuti', 'Cuti'],
  ['/akun/profil', 'Data saya'], ['/akun/bantuan', 'Bantuan'], ['/akun/lainnya', 'Menu lainnya'], ['/akun', 'Home'],
  ['/daftar', 'Daftar'], ['/status', 'Cek status'], ['/bantuan', 'Bantuan'], ['/masuk', 'Masuk'],
];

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

  useEffect(() => { const j = JUDUL.find(([awal]) => pathname.startsWith(awal))?.[1]; document.title = j ? `${j} - ECC Siswa` : 'ECC Siswa'; }, [pathname]);

  const siswa = !!me?.roles.includes('Siswa');
  // pengunjung biasanya lanjut ke pendaftaran atau halaman masuk; halaman siswa disiapkan di Akun
  useEffect(() => (ready && !siswa ? siapkanHalaman([Daftar, Masuk]) : undefined), [ready, siswa]);

  if (!ready) return <div className="wrap"><Loading /></div>;
  const routes = (
    <Suspense fallback={<Loading />}><Routes>
      {!siswa && <Route path="/" element={<Depan />} />}
      <Route path="/bantuan" element={siswa ? <Navigate to="/akun/bantuan" replace /> : <div className="card"><Bantuan /></div>} />
      {!siswa && <Route path="/daftar" element={<Daftar />} />}
      {!siswa && <Route path="/status" element={<Status />} />}
      {siswa && <Route path="/kalender" element={<Navigate to="/akun/kalender" replace />} />}
      <Route path="/masuk" element={me ? <Navigate to="/akun" replace /> : <Masuk dari={infoMasuk} setMe={(m) => { setInfoMasuk(null); setMe(m); }} />} />
      <Route path="/akun/*" element={me && siswa && me.ganti_password ? <GantiPassword awal onSelesai={async (user) => setMe(user)} onKeluar={async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); setToken(null); setMe(null); }} /> : me ? <Akun me={me} siswa={siswa} onKeluar={(info) => { setInfoMasuk(info ?? null); setMe(null); }} /> : <Navigate to="/masuk" replace />} />
      <Route path="*" element={<Navigate to={siswa ? '/akun' : '/'} replace />} />
    </Routes></Suspense>
  );
  // halaman masuk tampil layar penuh (split-screen) seperti portal
  if (!me && pathname === '/masuk') return routes;
  return (
    <>
      <a className="lewati" href="#isi" onClick={(e) => { e.preventDefault(); document.getElementById('isi')?.focus(); }}>Lewati ke isi halaman</a>
      <header className={'site-nav' + (siswa ? '' : ' tamu')}>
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
        <main id="isi" tabIndex={-1}>{routes}</main>
      </div>
    </>
  );
}
