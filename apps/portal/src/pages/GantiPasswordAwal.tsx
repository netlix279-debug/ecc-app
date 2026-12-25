import { useState } from 'react';
import { AlertCircle, Loader2, Lock } from 'lucide-react';
import { PASSWORD_MIN_PORTAL } from '@ecc/shared';
import { AuthSplit, IconInput } from '@ecc/ui';
import { api } from '../api';
import { useAuth, type User } from '../auth';
import Field from '../components/Field';
import { useForm } from '../form';
import { POINTS } from './Login';

/** Tampil sebagai pengganti portal selama password akun masih buatan orang lain. */
export default function GantiPasswordAwal() {
  const { user, logout, setSession } = useAuth();
  const [pw, setPw] = useState({ current: '', next: '', ulang: '' });
  const f = useForm();
  const isi = (k: keyof typeof pw) => (e: { target: { value: string } }) => setPw({ ...pw, [k]: e.target.value });
  return (
    <AuthSplit brand="ECC Portal" headline="Satu langkah lagi sebelum mulai." lead="Password baru hanya Anda yang tahu, jadi akun Anda lebih aman." points={POINTS}
      footLeft="Lembaga kursus Bahasa Inggris, Bimbel, dan Coding" footMain="Setelah disimpan, portal langsung terbuka.">
      <form className="login-card" noValidate onSubmit={f.submit(async () => {
        if (pw.next !== pw.ulang) { f.setErrors({ ulang: 'Password tidak sama' }); return; }
        const d = await api<{ accessToken: string; user: User }>('/auth/password', { method: 'POST', body: JSON.stringify({ current: pw.current, next: pw.next }) });
        setSession(d.accessToken, d.user);
      })}>
        <h2>Ganti password Anda</h2>
        <p className="lc-sub">Password akun {user?.email} dibuatkan oleh kantor. Buat password Anda sendiri untuk melanjutkan.</p>
        {f.error && <div className="lc-alert" role="alert"><AlertCircle size={18} /><div><strong>Belum berhasil</strong><span>{f.error}</span></div></div>}
        <Field label="Password dari kantor" name="current" error={f.errors.current}><IconInput icon={Lock} reveal required autoFocus autoComplete="current-password" value={pw.current} onChange={isi('current')} /></Field>
        <Field label="Password baru" name="next" hint={`Minimal ${PASSWORD_MIN_PORTAL} karakter, misalnya gabungan beberapa kata`} error={f.errors.next}><IconInput icon={Lock} reveal required data-kind="password" data-min={PASSWORD_MIN_PORTAL} autoComplete="new-password" value={pw.next} onChange={isi('next')} /></Field>
        <Field label="Ulangi password baru" name="ulang" error={f.errors.ulang}><IconInput icon={Lock} reveal required autoComplete="new-password" value={pw.ulang} onChange={isi('ulang')} /></Field>
        <button className="primary lc-submit" disabled={f.busy}>{f.busy ? <><Loader2 size={18} className="spin" />Memproses…</> : 'Simpan dan lanjutkan'}</button>
        <p className="lc-help"><button type="button" className="link" onClick={logout}>Keluar</button></p>
      </form>
    </AuthSplit>
  );
}
