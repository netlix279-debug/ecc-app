import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import BayarPendaftaran from '../Bayar';
import Field from '../Field';
import { useForm } from '../form';
import { loadSaved } from './Daftar';

interface St { status: string; nama: string; reason: string | null; biaya: number; total?: number | null; dibebaskan: boolean; has_bukti: boolean; metode?: string | null; /** setelah disetujui */ email_masuk?: string }
const totalOf = (s: St) => s.total ?? (s.dibebaskan ? 0 : s.biaya);
/** Tahap yang ditampilkan dan tahap sekarang. Tahap pembayaran hanya ada bila memang ada yang dibayar. */
function tahap(s: St): [string[], number] {
  if (totalOf(s) <= 0 && !s.has_bukti) return [['Terkirim', 'Diperiksa admin', 'Disetujui'], s.status === 'approved' ? 3 : 1];
  return [['Terkirim', 'Menunggu pembayaran', 'Pembayaran diperiksa', 'Disetujui'], s.status === 'approved' ? 4 : s.status === 'pending' && s.has_bukti ? 2 : 1];
}

export default function Status() {
  const [sp] = useSearchParams();
  const saved = loadSaved();
  const [q, setQ] = useState({ kode: sp.get('kode') ?? saved?.kode ?? '', email: sp.get('email') ?? saved?.email ?? '' });
  const [st, setSt] = useState<St | null>(null);
  const [msg, setMsg] = useState('');
  const fm = useForm();
  const auto = useRef(false);
  const diperiksa = useRef(q);
  const check = async (x = q, diam = false) => { const r = await api<St>('/public/registrasi/status', { method: 'POST', body: JSON.stringify(x), diam }); diperiksa.current = x; setSt(r); };
  // datang dari halaman "Pendaftaran terkirim" (kode+email di alamat): langsung tampilkan status
  useEffect(() => { if (!auto.current && sp.get('kode') && sp.get('email')) { auto.current = true; check().catch(() => {}); } }, []);
  // selama menunggu admin, status diperiksa ulang sendiri supaya hasilnya muncul tanpa memuat ulang halaman
  const menunggu = st?.status === 'pending' || st?.status === 'needs_revision';
  useEffect(() => {
    if (!menunggu) return;
    const t = setInterval(() => { if (!document.hidden) check(diperiksa.current, true).catch(() => {}); }, 20_000);
    return () => clearInterval(t);
  }, [menunggu]);
  const butuhBukti = st && (st.status === 'pending' || st.status === 'needs_revision') && totalOf(st) > 0;
  const [langkah, kini] = st ? tahap(st) : [[], 0];
  return (
    <div className="card">
      <h1>Cek status pendaftaran</h1>
      <form onSubmit={fm.submit(async () => { setMsg(''); setSt(null); await check(); })} className="cek-form" noValidate>
        <Field label="Kode pendaftaran" name="kode" error={fm.errors.kode}><input required placeholder="REG-XXXXXXXXXX" autoCapitalize="characters" value={q.kode} onChange={(e) => setQ({ ...q, kode: e.target.value })} /></Field>
        <Field label="Email" name="email" error={fm.errors.email}><input type="email" inputMode="email" required value={q.email} onChange={(e) => setQ({ ...q, email: e.target.value })} /></Field>
        <div className="cek-tombol"><button className="primary" disabled={fm.busy}>{fm.busy ? 'Memeriksa…' : 'Cek'}</button></div>
        {fm.error && <p className="error" role="alert">{fm.error}</p>}
      </form>
      {msg && <p className="ok" role="status">{msg}</p>}
      {st && (
        <div className="result">
          <p>Atas nama <strong>{st.nama}</strong></p>
          {['rejected', 'cancelled'].includes(st.status) ? (
            <p className="banner bad"><strong>{st.status === 'rejected' ? 'Pendaftaran ditolak.' : 'Pendaftaran dibatalkan.'}</strong> {st.reason ? `Alasan: ${st.reason}. ` : ''}Anda dapat mendaftar ulang dengan data yang benar, atau hubungi admin.</p>
          ) : (
            <ol className="prog" aria-label="Tahap pendaftaran">
              {langkah.map((s, i) => <li key={s} className={i < kini ? 'done' : i === kini ? 'now' : ''} aria-current={i === kini ? 'step' : undefined}><span>{i < kini ? '✓' : i + 1}</span>{s}</li>)}
            </ol>
          )}
          {st.status === 'needs_revision' && <p className="banner warn"><strong>Perlu perbaikan.</strong> {st.reason ?? ''} Perbaiki pembayarannya di bawah ini, lalu kirim ulang.</p>}
          {st.status === 'pending' && (butuhBukti && !st.has_bukti
            ? <p className="banner warn"><strong>Menunggu pembayaran.</strong> {!st.metode ? 'Pilih cara bayar di bawah ini.' : st.metode === 'tunai' ? 'Bayar di kantor ECC. Pendaftaran disetujui setelah admin menerima pembayarannya.' : 'Pendaftaran disetujui setelah pembayaran Anda diterima. Bila sudah membayar, tunggu admin memeriksanya.'}</p>
            : <p className="muted">Admin sedang memeriksa pendaftaran Anda. Hasilnya muncul sendiri di halaman ini, atau buka lagi nanti.</p>)}
          {st.status === 'approved' && <p className="banner good"><strong>Disetujui.</strong> Anda sudah bisa masuk dengan email {st.email_masuk ? <strong>{st.email_masuk}</strong> : 'pendaftaran'} dan password yang dibuat saat mendaftar. <Link className="btn-link primary" to="/masuk">Masuk sekarang</Link></p>}
          {st.reason && st.status === 'pending' && <p className="muted">Catatan admin: {st.reason}</p>}
          {butuhBukti && <BayarPendaftaran kode={q.kode} email={q.email} total={totalOf(st)} key={`${st.status}-${st.metode}-${st.has_bukti}`} metode={st.metode} adaBukti={st.has_bukti} revisi={st.status === 'needs_revision'} onTerkirim={async (_m, bukti) => { setMsg(bukti ? 'Bukti pembayaran terkirim. Admin akan memeriksanya.' : 'Cara bayar tersimpan.'); await check(); }} />}
        </div>
      )}
    </div>
  );
}
