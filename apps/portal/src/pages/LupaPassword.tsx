import { PASSWORD_MIN_PORTAL, PASSWORD_MIN_SISWA } from '@ecc/shared';
import { AlertCircle, Loader2, Lock, Mail } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import AuthLink from '../components/AuthLink';
import { AuthSplit, IconInput } from '@ecc/ui';
import { api } from '../api';
import Field from '../components/Field';
import { useForm } from '../form';
import { POINTS } from './Login';

function Frame({ children }: { children: ReactNode }) {
  return (
    <AuthSplit brand="ECC Portal" headline="Kelola kursus dengan lebih rapi dan cepat." lead="Satu tempat untuk pendaftaran, kegiatan belajar, dan keuangan lembaga Anda." points={POINTS}
      footLeft="Lembaga kursus Bahasa Inggris, Bimbel, dan Coding">{children}</AuthSplit>
  );
}
const Gagal = ({ text }: { text: string }) => <div className="lc-alert" role="alert"><AlertCircle size={18} /><div><span>{text}</span></div></div>;

export function LupaPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const f = useForm();
  if (sent) return (
    <Frame><div className="login-card" role="status">
      <h2>Permintaan diterima</h2>
      <p className="lc-sub">Jika {email} terdaftar sebagai akun staf aktif, Admin atau Super Admin (SA) akan melihat permintaan ini dan mengirimkan tautan untuk membuat password baru. Bila mendesak, hubungi mereka langsung.</p>
      <p className="lc-help"><AuthLink to="/">Kembali ke halaman masuk</AuthLink></p>
    </div></Frame>
  );
  return (
    <Frame><form className="login-card" noValidate onSubmit={f.submit(async () => {
      await api('/auth/forgot', { method: 'POST', body: JSON.stringify({ email }) });
      setSent(true);
    })}>
      <h2>Lupa password</h2>
      <p className="lc-sub">Masukkan email akun staf Anda. Admin atau Super Admin (SA) akan mengirimkan tautan untuk membuat password baru.</p>
      {f.error && <Gagal text={f.error} />}
      <Field label="Email" name="email" error={f.errors.email}>
        <IconInput icon={Mail} type="email" required autoFocus autoComplete="username" placeholder="nama@lembaga.id" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <button className="primary lc-submit" disabled={f.busy}>{f.busy ? <><Loader2 size={18} className="spin" />Memproses…</> : 'Minta reset password'}</button>
      <p className="lc-help"><AuthLink to="/">Kembali ke halaman masuk</AuthLink></p>
    </form></Frame>
  );
}

export function AturPassword() {
  const [token] = useState(() => window.location.hash.slice(1));
  const [pw, setPw] = useState('');
  const [ulang, setUlang] = useState('');
  const [done, setDone] = useState<{ portal: boolean; masuk?: string } | null>(null);
  const f = useForm();
  // token dihapus dari bilah alamat dan riwayat browser setelah dibaca
  useEffect(() => { window.history.replaceState(window.history.state, '', window.location.pathname); }, []);
  if (done) return (
    <Frame><div className="login-card" role="status">
      <h2>Password berhasil diganti</h2>
      <p className="lc-sub">Semua sesi lama sudah diakhiri. {done.portal ? 'Silakan masuk dengan password baru.' : 'Silakan masuk lewat halaman siswa dengan password baru.'}</p>
      {done.portal && <p className="lc-help"><AuthLink to="/">Masuk ke portal</AuthLink></p>}
      {done.masuk && <p className="lc-help"><a href={done.masuk}>Buka halaman masuk siswa</a></p>}
    </div></Frame>
  );
  if (!token) return (
    <Frame><div className="login-card">
      <h2>Tautan tidak lengkap</h2>
      <p className="lc-sub">Buka kembali tautan lengkap yang dikirim Admin atau SA, atau minta tautan baru.</p>
      <p className="lc-help"><AuthLink to="/lupa-password">Minta tautan baru</AuthLink></p>
    </div></Frame>
  );
  return (
    <Frame><form className="login-card" noValidate onSubmit={f.submit(async () => {
      if (pw !== ulang) { f.setErrors({ ulang: 'Password tidak sama' }); return; }
      setDone(await api<{ portal: boolean; masuk?: string }>('/auth/reset', { method: 'POST', body: JSON.stringify({ token, password: pw }) }));
    })}>
      <h2>Buat password baru</h2>
      <p className="lc-sub">Setelah disimpan, Anda perlu masuk lagi di semua perangkat.</p>
      {f.error && <Gagal text={f.error} />}
      <Field label="Password baru" name="password" hint={`Akun portal minimal ${PASSWORD_MIN_PORTAL} karakter, akun siswa minimal ${PASSWORD_MIN_SISWA}`} error={f.errors.password}>
        <IconInput icon={Lock} reveal required autoFocus data-kind="password" data-min={PASSWORD_MIN_SISWA} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      </Field>
      <Field label="Ulangi password baru" name="ulang" error={f.errors.ulang}>
        <IconInput icon={Lock} reveal required autoComplete="new-password" value={ulang} onChange={(e) => setUlang(e.target.value)} />
      </Field>
      <button className="primary lc-submit" disabled={f.busy}>{f.busy ? <><Loader2 size={18} className="spin" />Memproses…</> : 'Simpan password'}</button>
      <p className="lc-help"><AuthLink to="/lupa-password">Minta tautan baru</AuthLink></p>
    </form></Frame>
  );
}
