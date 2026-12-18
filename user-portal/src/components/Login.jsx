import { useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { useAuth } from '../auth.jsx';

export default function Login({ title, subtitle = 'Masuk dengan akun yang diberikan sekolah.' }) {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try { await login(email, password); } catch (x) { setErr(x.message); }
    setBusy(false);
  };

  return (
    <div className="center">
      <div className="login-wrap">
        <div className="login-art" aria-hidden="true">
          <div className="brand"><span className="logo"><GraduationCap size={22} /></span><strong>ECC</strong></div>
          <span className="dot" /><span className="sunburst" />
          <div style={{ position: 'relative' }}>
            <h2>Belajar, tumbuh,<br />dan berprestasi.</h2>
            <p>Satu tempat untuk data siswa, guru, jadwal, absensi, dan nilai.</p>
          </div>
        </div>
        <form className="login" onSubmit={submit}>
          <h1>{title}</h1>
          <p className="sub">{subtitle}</p>
          <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus autoComplete="username" /></label>
          <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" /></label>
          {err && <p className="error" role="alert">{err}</p>}
          <button className="btn accent" disabled={busy}>{busy ? 'Memproses…' : 'Masuk'}</button>
        </form>
      </div>
    </div>
  );
}
