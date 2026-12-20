import { useState } from 'react';
import { api, readFile } from '../api';
import Field from '../Field';
import { useForm } from '../form';

interface St { status: string; nama: string; reason: string | null; biaya: number; dibebaskan: boolean; has_bukti: boolean }
const LABEL: Record<string, string> = { pending: 'Menunggu pemeriksaan admin', approved: 'Disetujui. Anda sudah bisa masuk.', rejected: 'Ditolak', needs_revision: 'Perlu perbaikan', cancelled: 'Dibatalkan' };

export default function Status() {
  const [q, setQ] = useState({ kode: '', email: '' });
  const [st, setSt] = useState<St | null>(null);
  const [msg, setMsg] = useState('');
  const fm = useForm();
  const fu = useForm();
  const check = async () => { setSt(await api<St>('/public/registrasi/status', { method: 'POST', body: JSON.stringify(q) })); };
  async function upload(file?: File) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { fu.setErrors({ bukti: 'Ukuran file maksimal 2 MB' }); return; }
    fu.clear(); setMsg('');
    try { await api('/public/registrasi/bukti', { method: 'POST', body: JSON.stringify({ ...q, bukti: await readFile(file) }) }); setMsg('Bukti pembayaran terkirim.'); await check(); } catch (err) { fu.fail(err); }
  }
  return (
    <div className="card">
      <h2>Cek status pendaftaran</h2>
      <form onSubmit={fm.submit(async () => { setMsg(''); setSt(null); await check(); })} className="grid" noValidate>
        <Field label="Kode pendaftaran" name="kode" error={fm.errors.kode}><input required placeholder="REG-XXXXXXXXXX" value={q.kode} onChange={(e) => setQ({ ...q, kode: e.target.value })} /></Field>
        <Field label="Email" name="email" error={fm.errors.email}><input type="email" required value={q.email} onChange={(e) => setQ({ ...q, email: e.target.value })} /></Field>
        <div>{fm.error && <p className="error" role="alert">{fm.error}</p>}<button className="primary" disabled={fm.busy}>Cek</button></div>
      </form>
      {msg && <p className="ok" role="status">{msg}</p>}
      {st && (
        <div className="result">
          <p>Atas nama <strong>{st.nama}</strong></p>
          <p>Status: <strong>{LABEL[st.status] ?? st.status}</strong></p>
          {st.reason && <p className="muted">Catatan admin: {st.reason}</p>}
          {(st.status === 'pending' || st.status === 'needs_revision') && st.biaya > 0 && !st.dibebaskan && (
            <Field label={st.has_bukti ? 'Ganti bukti pembayaran' : 'Unggah bukti pembayaran'} name="bukti" hint="JPG, PNG, atau PDF, maks. 2 MB" error={fu.errors.bukti}>
              <input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
            </Field>
          )}
          {fu.error && <p className="error" role="alert">{fu.error}</p>}
        </div>
      )}
    </div>
  );
}
