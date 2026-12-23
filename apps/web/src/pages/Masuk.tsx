import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ClipboardList, Loader2, Lock, LogIn, Mail, Receipt, FileText, type LucideIcon } from 'lucide-react';
import { AuthSplit, IconInput } from '@ecc/ui';
import Field from '../Field';
import { useForm } from '../form';
import { api, setToken } from '../api';
import { usePublicInfo, waLink } from '../contact';
import type { InfoMasuk, Me } from '../App';

const POINTS: [LucideIcon, string][] = [
  [Receipt, 'Lihat tagihan dan riwayat pembayaran'],
  [FileText, 'Buka raport dan nilai ujian'],
  [ClipboardList, 'Pantau status pendaftaran'],
];

export default function Masuk({ dari, setMe }: { dari: InfoMasuk | null; setMe: (m: Me) => void }) {
  const [f, setF] = useState({ email: dari?.email ?? '', password: '' });
  const nav = useNavigate();
  const fm = useForm();
  const info = usePublicInfo();
  const login = fm.submit(async () => {
    const r = await api<{ accessToken: string; user: Me }>('/auth/login', { method: 'POST', body: JSON.stringify(f) });
    setToken(r.accessToken); setMe(r.user); nav('/akun');
  });
  return (
    <AuthSplit brand="ECC" headline="Belajar lebih terarah, semua info ada di sini." lead="Masuk untuk melihat tagihan, raport, ujian, dan pesan dari lembaga." points={POINTS}
      footLeft="Lembaga kursus Bahasa Inggris, Bimbel, dan Coding"
      footMain={<>Belum punya akun? <Link to="/daftar">Daftar di sini</Link> · <Link to="/status">Cek status pendaftaran</Link></>}>
      <form className="login-card" onSubmit={login} noValidate>
        <h2>Masuk ke akun siswa</h2>
        <p className="lc-sub">Gunakan email dan password yang Anda buat saat mendaftar.</p>
        {dari?.info && !fm.error && <div className="lc-alert lc-ok" role="status"><CheckCircle2 size={18} /><div><span>{dari.info}</span></div></div>}
        {fm.error && <div className="lc-alert" role="alert"><AlertCircle size={18} /><div><strong>Belum bisa masuk</strong><span>{fm.error}</span></div></div>}
        <Field label="Email" name="email" error={fm.errors.email}>
          <IconInput icon={Mail} type="email" inputMode="email" required autoFocus={!dari} autoComplete="username" placeholder="nama@email.com" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field label="Password" name="password" error={fm.errors.password}>
          <IconInput icon={Lock} reveal required autoFocus={!!dari} autoComplete="current-password" placeholder="Masukkan password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
        <button className="primary lc-submit" disabled={fm.busy}>
          {fm.busy ? <><Loader2 size={18} className="spin" />Memproses…</> : <><LogIn size={18} />Masuk</>}
        </button>
        <p className="lc-help">Lupa password? {info?.kontak_wa ? <a href={waLink(info.kontak_wa, `Halo admin ECC, saya lupa password akun siswa saya (${f.email || 'email saya'}). Mohon bantuan reset password.`)} target="_blank" rel="noreferrer">Hubungi admin lewat WhatsApp</a> : 'Hubungi admin lembaga.'}</p>
      </form>
    </AuthSplit>
  );
}
