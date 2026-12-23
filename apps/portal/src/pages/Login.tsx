import { useState } from 'react';
import AuthLink from '../components/AuthLink';
import { AlertCircle, BookOpenCheck, Loader2, Lock, LogIn, Mail, Users, Wallet, type LucideIcon } from 'lucide-react';
import { AuthSplit, IconInput } from '@ecc/ui';
import { useAuth } from '../auth';
import Field from '../components/Field';
import { useForm } from '../form';

export const POINTS: [LucideIcon, string][] = [
  [Users, 'Pendaftaran dan data siswa'],
  [BookOpenCheck, 'Absensi, nilai, ujian, dan raport'],
  [Wallet, 'Tagihan, pembayaran, dan laporan keuangan'],
];

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const f = useForm();
  return (
    <AuthSplit brand="ECC Portal" headline="Kelola kursus dengan lebih rapi dan cepat." lead="Satu tempat untuk pendaftaran, kegiatan belajar, dan keuangan lembaga Anda." points={POINTS}
      footLeft="Lembaga kursus Bahasa Inggris, Bimbel, dan Coding" footMain="Siswa masuk lewat halaman siswa, bukan portal ini.">
      <form className="login-card" onSubmit={f.submit(() => login(email, password))} noValidate>
          <h2>Selamat datang kembali</h2>
          <p className="lc-sub">Masuk dengan akun staf Anda untuk melanjutkan.</p>
          {f.error && <div className="lc-alert" role="alert"><AlertCircle size={18} /><div><strong>Belum bisa masuk</strong><span>{f.error}</span></div></div>}
          <Field label="Email" name="email" error={f.errors.email}>
            <IconInput icon={Mail} type="email" required autoFocus autoComplete="username" placeholder="nama@lembaga.id" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password" name="password" error={f.errors.password}>
            <IconInput icon={Lock} reveal required autoComplete="current-password" placeholder="Masukkan password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <button className="primary lc-submit" disabled={f.busy}>
            {f.busy ? <><Loader2 size={18} className="spin" />Memproses…</> : <><LogIn size={18} />Masuk</>}
          </button>
          <p className="lc-help"><AuthLink to="/lupa-password">Lupa password?</AuthLink></p>
      </form>
    </AuthSplit>
  );
}
