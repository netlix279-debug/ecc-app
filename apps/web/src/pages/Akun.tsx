import { useEffect, useState } from 'react';
import { usePublicInfo, waLink } from '../contact';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { MessageCircle, Bell, CalendarRange, FileText, Receipt, UserRound, ClipboardList, LogOut } from 'lucide-react';
import { api, setToken } from '../api';
import type { Me } from '../App';
import Tagihan from './Tagihan';
import Raport from './Raport';
import Kalender from './Kalender';
import Ujian from './Ujian';
import Pesan from './Pesan';
import Profil from './Profil';

const PORTAL_URL = (import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_PORTAL_URL;

/** Area siswa setelah login: menu bawah di HP, tab di desktop, dengan penanda tagihan belum lunas dan pesan baru. */
export default function Akun({ me, siswa, setMe }: { me: Me; siswa: boolean; setMe: (m: Me | null) => void }) {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [badge, setBadge] = useState({ tagihan: 0, pesan: 0 });
  useEffect(() => {
    if (!siswa) return;
    Promise.all([
      api<{ total_sisa: number }>('/keuangan/tagihan?page=1').then((r) => (r.total_sisa > 0 ? 1 : 0)).catch(() => 0),
      api<{ belum_dibaca: number }>('/pesan/inbox?page=1').then((r) => r.belum_dibaca).catch(() => 0),
    ]).then(([tagihan, pesan]) => setBadge({ tagihan, pesan }));
  }, [siswa, pathname]);
  const info = usePublicInfo();
  const wa = info?.kontak_wa ? waLink(info.kontak_wa, `Halo admin ECC, saya ${me.name}. `) : '';
  async function logout() { await api('/auth/logout', { method: 'POST' }).catch(() => {}); setToken(null); setMe(null); nav('/masuk'); }

  if (!siswa) return (
    <div className="card">
      <h2>Halo, {me.name}</h2>
      <p>Akun ini adalah akun staf. Silakan gunakan portal admin, bukan halaman ini.</p>
      {PORTAL_URL && <p><a className="btn-link" href={PORTAL_URL}>Buka portal admin</a></p>}
      <button onClick={logout}>Keluar</button>
    </div>
  );
  const items: [string, string, typeof Receipt, number][] = [
    ['tagihan', 'Tagihan', Receipt, badge.tagihan], ['kalender', 'Kalender', CalendarRange, 0], ['raport', 'Raport', FileText, 0], ['ujian', 'Ujian', ClipboardList, 0], ['pesan', 'Pesan', Bell, badge.pesan], ['profil', 'Data saya', UserRound, 0],
  ];
  return (
    <div className="akun">
      <aside className="akun-side">
        <div className="akun-who"><strong>{me.name}</strong><span>Siswa</span></div>
        <nav className="akun-nav" aria-label="Menu siswa">
          {items.map(([to, label, Icon, n]) => (
            <NavLink key={to} to={`/akun/${to}`}><span className="ic"><Icon size={20} />{n > 0 && <i className="dot-badge" aria-label={to === 'pesan' ? `${n} pesan baru` : 'ada tagihan belum lunas'}>{to === 'pesan' ? n : '!'}</i>}</span><span>{label}</span></NavLink>
          ))}
        </nav>
        {wa && <a className="akun-wa" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={16} />Hubungi admin</a>}
        <button className="akun-out" onClick={logout}><LogOut size={16} />Keluar</button>
      </aside>
      <div>
        <div className="akun-top"><span>Halo, <strong>{me.name}</strong></span>{wa && <a className="btn-link" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={16} />Admin</a>}<button onClick={logout}><LogOut size={16} /> Keluar</button></div>
      <div className="card akun-body">
        <Routes>
          <Route index element={<Navigate to="tagihan" replace />} />
          <Route path="tagihan" element={<Tagihan />} />
          <Route path="kalender" element={<><h2>Kalender saya</h2><Kalender /></>} />
          <Route path="raport" element={<Raport />} />
          <Route path="ujian" element={<Ujian />} />
          <Route path="pesan" element={<Pesan />} />
          <Route path="profil" element={<Profil />} />
          <Route path="*" element={<Navigate to="tagihan" replace />} />
        </Routes>
      </div>
      </div>
    </div>
  );
}
