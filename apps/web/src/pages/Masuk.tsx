import { useState } from 'react';
import Field from '../Field';
import { useForm } from '../form';
import { api, setToken } from '../api';
import type { Me } from '../App';
import Tagihan from './Tagihan';
import Raport from './Raport';
import Ujian from './Ujian';
import Pesan from './Pesan';
import Profil from './Profil';

export default function Masuk({ me, setMe }: { me: Me | null; setMe: (m: Me | null) => void }) {
  const [f, setF] = useState({ email: '', password: '' });
  const [sub, setSub] = useState<'tagihan' | 'raport' | 'ujian' | 'pesan' | 'profil'>('tagihan');
  const fm = useForm();
  const login = fm.submit(async () => {
    const r = await api<{ accessToken: string; user: Me }>('/auth/login', { method: 'POST', body: JSON.stringify(f) });
    setToken(r.accessToken); setMe(r.user);
  });
  async function logout() { await api('/auth/logout', { method: 'POST' }).catch(() => {}); setToken(null); setMe(null); }
  if (me) {
    const siswa = me.roles.includes('Siswa');
    return (
      <div className="card">
        <h2>Halo, {me.name}</h2>
        {siswa
          ? <>
              <nav className="tabs" aria-label="Menu siswa">{([['tagihan', 'Course fee'], ['raport', 'Raport'], ['ujian', 'Ujian'], ['pesan', 'Pesan'], ['profil', 'Data saya']] as const).map(([k, l]) => <button key={k} className={sub === k ? 'active' : ''} onClick={() => setSub(k)}>{l}</button>)}</nav>
              {sub === 'tagihan' && <Tagihan />}{sub === 'raport' && <Raport />}{sub === 'ujian' && <Ujian />}{sub === 'pesan' && <Pesan />}{sub === 'profil' && <Profil />}
            </>
          : <p>Akun ini adalah akun staf. Silakan gunakan portal admin, bukan halaman ini.</p>}
        <button onClick={logout}>Keluar</button>
      </div>
    );
  }
  return (
    <form className="card narrow" onSubmit={login} noValidate>
      <h2>Masuk</h2>
      <Field label="Email" name="email" error={fm.errors.email}><input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="username" /></Field>
      <Field label="Password" name="password" error={fm.errors.password}><input type="password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="current-password" /></Field>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <button className="primary" disabled={fm.busy}>{fm.busy ? 'Memproses…' : 'Masuk'}</button>
      <p className="muted">Belum punya akun? Pilih menu <strong>Daftar</strong> di atas.</p>
    </form>
  );
}
