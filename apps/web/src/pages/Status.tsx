import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { prepareBukti } from '@ecc/ui';
import { api } from '../api';
import Field from '../Field';
import { useForm } from '../form';
import { loadSaved } from './Daftar';

interface St { status: string; nama: string; reason: string | null; biaya: number; total?: number | null; dibebaskan: boolean; has_bukti: boolean }
const STEPS = ['Terkirim', 'Pembayaran diperiksa', 'Disetujui'];
const stepOf = (s: St) => (s.status === 'approved' ? 3 : s.status === 'pending' ? 1 : 0);

export default function Status() {
  const [sp] = useSearchParams();
  const saved = loadSaved();
  const [q, setQ] = useState({ kode: sp.get('kode') ?? saved?.kode ?? '', email: sp.get('email') ?? saved?.email ?? '' });
  const [st, setSt] = useState<St | null>(null);
  const [msg, setMsg] = useState('');
  const fm = useForm();
  const fu = useForm();
  const auto = useRef(false);
  const check = async (x = q) => { setSt(await api<St>('/public/registrasi/status', { method: 'POST', body: JSON.stringify(x) })); };
  // datang dari halaman "Pendaftaran terkirim" (kode+email di alamat): langsung tampilkan status
  useEffect(() => { if (!auto.current && sp.get('kode') && sp.get('email')) { auto.current = true; check().catch(() => {}); } }, []);
  async function upload(file?: File) {
    if (!file) return;
    fu.clear(); setMsg('');
    try { await api('/public/registrasi/bukti', { method: 'POST', body: JSON.stringify({ ...q, bukti: await prepareBukti(file) }) }); setMsg('Bukti pembayaran terkirim. Admin akan memeriksanya.'); await check(); } catch (err) { fu.fail(err); }
  }
  const butuhBukti = st && (st.status === 'pending' || st.status === 'needs_revision') && (st.total ?? (st.dibebaskan ? 0 : st.biaya)) > 0;
  return (
    <div className="card">
      <h2>Cek status pendaftaran</h2>
      <form onSubmit={fm.submit(async () => { setMsg(''); setSt(null); await check(); })} className="grid" noValidate>
        <Field label="Kode pendaftaran" name="kode" error={fm.errors.kode}><input required placeholder="REG-XXXXXXXXXX" autoCapitalize="characters" value={q.kode} onChange={(e) => setQ({ ...q, kode: e.target.value })} /></Field>
        <Field label="Email" name="email" error={fm.errors.email}><input type="email" inputMode="email" required value={q.email} onChange={(e) => setQ({ ...q, email: e.target.value })} /></Field>
        <div>{fm.error && <p className="error" role="alert">{fm.error}</p>}<button className="primary" disabled={fm.busy}>{fm.busy ? 'Memeriksa…' : 'Cek'}</button></div>
      </form>
      {msg && <p className="ok" role="status">{msg}</p>}
      {st && (
        <div className="result">
          <p>Atas nama <strong>{st.nama}</strong></p>
          {['rejected', 'cancelled'].includes(st.status) ? (
            <p className="banner bad"><strong>{st.status === 'rejected' ? 'Pendaftaran ditolak.' : 'Pendaftaran dibatalkan.'}</strong> {st.reason ? `Alasan: ${st.reason}. ` : ''}Anda dapat mendaftar ulang dengan data yang benar, atau hubungi admin.</p>
          ) : (
            <ol className="prog" aria-label="Tahap pendaftaran">
              {STEPS.map((s, i) => <li key={s} className={i < stepOf(st) ? 'done' : i === stepOf(st) ? 'now' : ''}><span>{i < stepOf(st) ? '✓' : i + 1}</span>{s}</li>)}
            </ol>
          )}
          {st.status === 'needs_revision' && <p className="banner warn"><strong>Perlu perbaikan.</strong> {st.reason ?? ''} Unggah ulang bukti pembayaran di bawah ini.</p>}
          {st.status === 'pending' && <p className="muted">Admin sedang memeriksa pendaftaran Anda. Buka halaman ini lagi nanti.</p>}
          {st.status === 'approved' && <p className="banner good"><strong>Disetujui.</strong> Anda sudah bisa masuk dengan email dan password yang dibuat saat mendaftar. <Link className="btn-link primary" to="/masuk">Masuk sekarang</Link></p>}
          {st.reason && st.status === 'pending' && <p className="muted">Catatan admin: {st.reason}</p>}
          {butuhBukti && !!st.total && !st.has_bukti && <p>Total yang perlu dibayar: <strong>Rp {st.total.toLocaleString('id-ID')}</strong>.</p>}
          {butuhBukti && (
            <Field label={st.has_bukti ? 'Ganti bukti pembayaran' : 'Unggah bukti pembayaran'} name="bukti" hint="JPG, PNG, atau PDF. Foto besar dikecilkan otomatis." error={fu.errors.bukti}>
              <input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
            </Field>
          )}
          {fu.error && <p className="error" role="alert">{fu.error}</p>}
        </div>
      )}
    </div>
  );
}
