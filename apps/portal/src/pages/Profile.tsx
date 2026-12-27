import { useState } from 'react';
import { PASSWORD_MIN_PORTAL, ROLE_LABEL } from '@ecc/shared';
import { api } from '../api';
import { useAuth, type User } from '../auth';
import Field from '../components/Field';
import { useForm } from '../form';

export default function Profile() {
  const { user, setUser, setSession } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [ok1, setOk1] = useState('');
  const [ok2, setOk2] = useState('');
  const f1 = useForm();
  const f2 = useForm();
  if (!user) return null;
  return (
    <div className="stack">
      <form className="panel narrow" noValidate onSubmit={f1.submit(async () => {
        setOk1('');
        const d = await api<{ user: User }>('/auth/me', { method: 'PATCH', body: JSON.stringify({ name }) });
        setUser(d.user); setOk1('Profil disimpan.');
      })}>
        <h2>Data akun</h2>
        <div className="field"><label htmlFor="p-email">Email</label><input id="p-email" value={user.email} disabled /></div>
        <div className="field"><label htmlFor="p-role">Peran</label><input id="p-role" value={user.roles.map((r) => ROLE_LABEL[r]).join(', ')} disabled /></div>
        <Field label="Nama" name="name" hint={user.data_guru ? 'Mengikuti data guru. Minta Staff atau koordinator bila perlu diubah.' : undefined} error={f1.errors.name}><input disabled={user.data_guru} required data-kind="nama" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {f1.error && <p className="error" role="alert">{f1.error}</p>}{ok1 && <p className="ok" role="status">{ok1}</p>}
        {!user.data_guru && <button className="primary" disabled={f1.busy}>Simpan</button>}
      </form>
      <form className="panel narrow" noValidate onSubmit={f2.submit(async () => {
        setOk2('');
        const d = await api<{ accessToken: string; user: User }>('/auth/password', { method: 'POST', body: JSON.stringify(pw) });
        setSession(d.accessToken, d.user); setPw({ current: '', next: '' });
        setOk2('Password diganti. Sesi di perangkat lain berakhir.');
      })}>
        <h2>Ganti password</h2>
        <Field label="Password saat ini" name="current" error={f2.errors.current}><input type="password" required autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
        <Field label="Password baru" name="next" hint={`Minimal ${PASSWORD_MIN_PORTAL} karakter, misalnya gabungan beberapa kata`} error={f2.errors.next}><input type="password" required data-kind="password" data-min={PASSWORD_MIN_PORTAL} autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
        {f2.error && <p className="error" role="alert">{f2.error}</p>}{ok2 && <p className="ok" role="status">{ok2}</p>}
        <button className="primary" disabled={f2.busy}>Ganti password</button>
      </form>
    </div>
  );
}
