import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

export default function Profile() {
  const { user, setUser } = useAuth();
  const [name, setName] = useState(user.name);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [m1, setM1] = useState({ type: '', text: '' });
  const [m2, setM2] = useState({ type: '', text: '' });

  const saveName = async (e) => {
    e.preventDefault();
    try { const d = await api('/me', { method: 'PATCH', body: { name } }); setUser(d.user); setM1({ type: 'ok', text: 'Profil disimpan.' }); }
    catch (x) { setM1({ type: 'error', text: x.message }); }
  };
  const savePw = async (e) => {
    e.preventDefault();
    try { await api('/me/password', { method: 'POST', body: pw }); setPw({ current: '', next: '' }); setM2({ type: 'ok', text: 'Password diganti.' }); }
    catch (x) { setM2({ type: 'error', text: x.message }); }
  };
  const note = (m) => m.text && <p className={m.type === 'ok' ? 'ok' : 'error'} role="status">{m.text}</p>;

  return (
    <>
      <h1>Profil saya</h1>
      <div className="panel" style={{ maxWidth: 440, marginBottom: 16 }}>
        <form onSubmit={saveName}>
          <label>Email<input value={user.email} disabled /></label>
          <label>Role<input value={user.role} disabled /></label>
          <label>Nama<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
          {note(m1)}
          <button className="btn primary">Simpan profil</button>
        </form>
      </div>
      <div className="panel" style={{ maxWidth: 440 }}>
        <form onSubmit={savePw}>
          <label>Password saat ini<input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required /></label>
          <label>Password baru<input type="password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required /></label>
          {note(m2)}
          <button className="btn primary">Ganti password</button>
        </form>
      </div>
    </>
  );
}
