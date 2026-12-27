import { Suspense, useEffect, useState } from 'react';
import { usePublicInfo, waLink } from '../contact';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { MessageCircle, Bell, CalendarOff, CalendarRange, FileText, Receipt, UserRound, ClipboardList, LogOut, House, CircleHelp, Ellipsis } from 'lucide-react';
import { namaJenisUjian } from '@ecc/shared';
import { halaman, mulaiRealtime, siapkanHalaman, useRealtime } from '@ecc/ui';
import { api, setToken } from '../api';
import Loading from '../Loading';
import type { InfoMasuk, Me } from '../App';
import Beranda from './Beranda';

const Bantuan = halaman(() => import('./Bantuan'));
const Tagihan = halaman(() => import('./Tagihan'));
const Raport = halaman(() => import('./Raport'));
const Kalender = halaman(() => import('./Kalender'));
const Ujian = halaman(() => import('./Ujian'));
const Cuti = halaman(() => import('./Cuti'));
const Pesan = halaman(() => import('./Pesan'));
const Profil = halaman(() => import('./Profil'));
const HALAMAN: Record<string, { muat: () => Promise<void> }> = { tagihan: Tagihan, kalender: Kalender, pesan: Pesan, raport: Raport, ujian: Ujian, cuti: Cuti, profil: Profil, bantuan: Bantuan };
void HALAMAN[window.location.pathname.split('/')[2] ?? '']?.muat();

const PORTAL_URL = (import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_PORTAL_URL;

/** Area siswa setelah login: menu bawah di HP, tab di desktop, dengan penanda tagihan belum lunas dan pesan baru. */
export default function Akun({ me, siswa, onKeluar }: { me: Me; siswa: boolean; onKeluar: (info?: InfoMasuk) => void }) {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [badge, setBadge] = useState({ tagihan: 0, pesan: 0 });
  const muatBadge = () => {
    if (!siswa) return;
    Promise.all([
      api<{ total_sisa: number }>('/keuangan/tagihan?page=1').then((r) => (r.total_sisa > 0 ? 1 : 0)).catch(() => 0),
      api<{ belum_dibaca: number }>('/pesan/inbox?page=1').then((r) => r.belum_dibaca).catch(() => 0),
    ]).then(([tagihan, pesan]) => setBadge({ tagihan, pesan }));
  };
  useEffect(muatBadge, [siswa, pathname]);
  // tagihan, pesan, dan hasil persetujuan muncul tanpa memuat ulang halaman
  useEffect(() => (siswa ? mulaiRealtime((path, signal) => api(path, { signal, diam: true })) : undefined), [siswa]);
  useRealtime(['keuangan', 'cuti', 'pesan', 'ujian', 'siswa'], muatBadge);
  useEffect(() => (siswa ? siapkanHalaman(Object.values(HALAMAN)) : undefined), [siswa]);
  const info = usePublicInfo();
  const wa = info?.kontak_wa ? waLink(info.kontak_wa, `Halo admin ECC, saya ${me.name}. `) : '';
  async function logout(info?: InfoMasuk) { await api('/auth/logout', { method: 'POST' }).catch(() => {}); setToken(null); onKeluar(info); nav('/masuk'); }

  if (!siswa) return (
    <div className="card">
      <h1>Halo, {me.name}</h1>
      <p>Akun ini adalah akun staf. Silakan gunakan portal admin, bukan halaman ini.</p>
      {PORTAL_URL && <p><a className="btn-link" href={PORTAL_URL}>Buka portal admin</a></p>}
      <button onClick={() => logout()}>Keluar</button>
    </div>
  );
  // menu ujian mengikuti program siswa, dan tidak ada bila programnya belum memakainya
  // di HP empat menu pertama tampil di bawah, sisanya di halaman Lainnya
  const items: [string, string, typeof Receipt, number][] = [
    ['beranda', 'Home', House, 0], ['tagihan', 'Tagihan', Receipt, badge.tagihan], ['kalender', 'Kalender', CalendarRange, 0], ['pesan', 'Pesan', Bell, badge.pesan],
    ['raport', 'Raport', FileText, 0], ...(me.jenis_ujian?.length ? [['ujian', namaJenisUjian(me.jenis_ujian), ClipboardList, 0] as [string, string, typeof Receipt, number]] : []), ['cuti', 'Cuti', CalendarOff, 0], ['profil', 'Data saya', UserRound, 0], ['bantuan', 'Bantuan', CircleHelp, 0],
  ];
  const lain = items.slice(4);
  const diLain = lain.some(([to]) => pathname.startsWith(`/akun/${to}`));
  return (
    <div className="akun">
      <aside className="akun-side">
        <div className="akun-who"><strong>{me.name}</strong><span>Siswa</span></div>
        <nav className="akun-nav" aria-label="Menu siswa">
          {items.map(([to, label, Icon, n], i) => (
            <NavLink key={to} to={`/akun/${to}`} className={({ isActive }) => (isActive ? 'active' : '') + (i > 3 ? ' lain' : '')}><span className="ic"><Icon size={20} />{n > 0 && <i className="dot-badge" aria-label={to === 'pesan' ? `${n} pesan baru` : 'ada tagihan belum lunas'}>{to === 'pesan' ? n : '!'}</i>}</span><span>{label}</span></NavLink>
          ))}
          <NavLink to="/akun/lainnya" className={({ isActive }) => (isActive || diLain ? 'active' : '') + ' hp-saja'}><span className="ic"><Ellipsis size={20} /></span><span>Lainnya</span></NavLink>
        </nav>
        {wa && <a className="akun-wa" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={16} />Hubungi admin</a>}
        <button className="akun-out" onClick={() => logout()}><LogOut size={16} />Keluar</button>
      </aside>
      <div>
        {pathname.endsWith('/beranda') && <div className="akun-top"><span>Halo, <strong>{me.name}</strong></span>{wa && <a className="btn-link" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={16} />Admin</a>}</div>}
      <div className="card akun-body">
        <Suspense fallback={<Loading />}><Routes>
          <Route index element={<Navigate to="beranda" replace />} />
          <Route path="beranda" element={<Beranda />} />
          <Route path="bantuan" element={<Bantuan siswa />} />
          <Route path="lainnya" element={<><h1>Lainnya</h1><nav className="lainnya" aria-label="Menu lainnya">{lain.map(([to, label, Icon]) => <Link key={to} to={`/akun/${to}`}><Icon size={20} aria-hidden />{label}</Link>)}
            {wa && <a href={wa} target="_blank" rel="noreferrer"><MessageCircle size={20} aria-hidden />Hubungi admin</a>}
            <button onClick={() => logout()}><LogOut size={20} aria-hidden />Keluar</button></nav></>} />
          <Route path="tagihan" element={<Tagihan />} />
          <Route path="kalender" element={<><h1>Kalender saya</h1><Kalender /></>} />
          <Route path="raport" element={<Raport />} />
          <Route path="ujian" element={<Ujian nama={namaJenisUjian(me.jenis_ujian)} />} />
          <Route path="cuti" element={<Cuti />} />
          <Route path="pesan" element={<Pesan />} />
          <Route path="profil" element={<Profil onPasswordDiganti={() => logout({ info: 'Password sudah diganti. Masuk lagi dengan password baru.', email: me.email })} />} />
          <Route path="*" element={<Navigate to="beranda" replace />} />
        </Routes></Suspense>
      </div>
      </div>
    </div>
  );
}
