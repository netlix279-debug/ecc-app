import Loading from './Loading';
import { useEffect, useState } from 'react';
import { api, setToken } from './api';
import Daftar from './pages/Daftar';
import Status from './pages/Status';
import Masuk from './pages/Masuk';
import './styles.css';

type Tab = 'daftar' | 'status' | 'masuk';
export interface Me { id: string; name: string; email: string; roles: string[] }

export default function App() {
  const [tab, setTab] = useState<Tab>('daftar');
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);

  // pulihkan sesi dari cookie refresh bila ada
  useEffect(() => {
    api<{ accessToken: string }>('/auth/refresh', { method: 'POST' })
      .then(async (r) => { setToken(r.accessToken); setMe((await api<{ user: Me }>('/auth/me')).user); })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  if (!ready) return <div className="wrap"><Loading /></div>;
  return (
    <div className="wrap">
      <header>
        <div className="logo">E</div>
        <div><h1>ECC</h1><p className="muted">Pendaftaran dan portal siswa</p></div>
      </header>
      <nav className="tabs" role="tablist">
        {([['daftar', 'Daftar'], ['status', 'Cek status'], ['masuk', me ? 'Akun saya' : 'Masuk']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </nav>
      <main>
        {tab === 'daftar' && <Daftar onCheck={() => setTab('status')} />}
        {tab === 'status' && <Status />}
        {tab === 'masuk' && <Masuk me={me} setMe={setMe} />}
      </main>
    </div>
  );
}
