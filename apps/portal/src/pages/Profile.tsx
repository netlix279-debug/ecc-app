import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAuth, type User } from '../auth';

type Note = { type: 'ok' | 'error'; text: string } | null;

export default function Profile() {
  const { user, setUser, setSession } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [n1, setN1] = useState<Note>(null);
  const [n2, setN2] = useState<Note>(null);
  if (!user) return null;

  async function saveName(e: FormEvent) {
    e.preventDefault();
    try {
      const d = await api<{ user: User }>('/auth/me', { method: 'PATCH', body: JSON.stringify({ name }) });
      setUser(d.user);
      setN1({ type: 'ok', text: 'Profil disimpan.' });
    } catch (err) { setN1({ type: 'error', text: (err as Error).message }); }
  }
  async function savePassword(e: FormEvent) {
    e.preventDefault();
    try {
      const d = await api<{ accessToken: string; user: User }>('/auth/password', { method: 'POST', body: JSON.stringify(pw) });
      setSession(d.accessToken, d.user);
      setPw({ current: '', next: '' });
      setN2({ type: 'ok', text: 'Password diganti. Sesi di perangkat lain berakhir.' });
    } catch (err) { setN2({ type: 'error', text: (err as Error).message }); }
  }
  const note = (n: Note) => n && <p className={n.type === 'ok' ? 'ok' : 'error'} role="status">{n.text}</p>;

  return (
    <div className="stack">
      <form className="panel narrow" onSubmit={saveName}>
        <h2>Data akun</h2>
        <label>Email<input value={user.email} disabled /></label>
        <label>Role<input value={user.roles.join(', ')} disabled /></label>
        <label>Nama<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
        {note(n1)}
        <button className="primary">Simpan</button>
      </form>
      <form className="panel narrow" onSubmit={savePassword}>
        <h2>Ganti password</h2>
        <label>Password saat ini<input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required /></label>
        <label>Password baru (min. 8 karakter)<input type="password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required /></label>
        {note(n2)}
        <button className="primary">Ganti password</button>
      </form>
    </div>
  );
}
