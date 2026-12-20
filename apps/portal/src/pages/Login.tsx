import { useState } from 'react';
import { useAuth } from '../auth';
import Field from '../components/Field';
import { useForm } from '../form';

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const f = useForm();
  return (
    <div className="center">
      <form className="panel login" onSubmit={f.submit(() => login(email, password))} noValidate>
        <h1>Masuk ke Portal ECC</h1>
        <Field label="Email" name="email" error={f.errors.email}><input type="email" required autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password" name="password" error={f.errors.password}><input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {f.error && <p className="error" role="alert">{f.error}</p>}
        <button className="primary" disabled={f.busy}>{f.busy ? 'Memproses…' : 'Masuk'}</button>
      </form>
    </div>
  );
}
