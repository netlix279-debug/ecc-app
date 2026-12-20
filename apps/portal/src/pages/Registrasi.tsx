import Loading from '../components/Loading';
import { useEffect, useState } from 'react';
import { WALI_HUBUNGAN } from '@ecc/shared';
import { api, apiBlob } from '../api';
import Field from '../components/Field';
import { useForm } from '../form';
import { useAuth } from '../auth';
import { Pager, SearchBox, usePaged } from '../paging';
import { STATUS_LABEL } from '../resources';
import { useLookups } from './Lookups';

interface Row { id: string; kode: string; status: string; nama: string; email: string; hp: string | null; biaya: number; dibebaskan: boolean; has_bukti: boolean; requested_by: string | null; requested_by_name: string | null; created_at: string; reason: string | null }
interface Detail { item: Row & Record<string, any>; programs: { program: string; level: string }[] }
const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');
const readFile = (f: File) => new Promise<{ nama: string; tipe: string; data: string }>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok({ nama: f.name, tipe: f.type, data: String(r.result).split(',')[1] ?? '' });
  r.onerror = () => no(new Error('File tidak terbaca.'));
  r.readAsDataURL(f);
});

function Bukti({ id }: { id: string }) {
  const [url, setUrl] = useState('');
  const [type, setType] = useState('');
  useEffect(() => {
    let u = '';
    apiBlob(`/registrasi/${id}/bukti`).then((b) => { u = URL.createObjectURL(b); setUrl(u); setType(b.type); }).catch(() => setUrl(''));
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [id]);
  if (!url) return <Loading text="Memuat bukti…" />;
  return type === 'application/pdf' ? <a href={url} target="_blank" rel="noreferrer">Buka bukti (PDF)</a> : <img className="bukti" src={url} alt="Bukti pembayaran" />;
}

function DetailPanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { user, hasRole } = useAuth();
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [waive, setWaive] = useState(false);
  const isApprover = hasRole('SA', 'Admin');
  const load = () => api<Detail>(`/registrasi/${id}`).then(setD).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]);
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); await load(); onChanged(); } catch (e) { setError((e as Error).message); } };
  if (!d) return <div className="panel">{error ? <p className="error">{error}</p> : <Loading />}</div>;
  const r = d.item;
  const decide = (decision: string) => {
    let reason: string | undefined;
    if (decision !== 'approve') { reason = window.prompt(decision === 'reject' ? 'Alasan penolakan:' : 'Catatan revisi:')?.trim(); if (!reason) return; }
    run(() => api(`/registrasi/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision, reason, waive }) }));
  };
  const upload = async (f: File | undefined) => { if (f) run(async () => api(`/registrasi/${id}/bukti`, { method: 'POST', body: JSON.stringify(await readFile(f)) })); };
  const pending = r.status === 'pending';
  return (
    <div className="panel stack">
      <div className="toolbar"><h2 style={{ margin: 0 }}>{r.nama} <span className="badge">{r.kode}</span> <span className={`status ${r.status}`}>{STATUS_LABEL[r.status]}</span></h2><button onClick={onClose}>Tutup</button></div>
      {error && <p className="error" role="alert">{error}</p>}
      <dl className="kv">
        {[['Email', r.email], ['HP', r.hp], ['Tanggal lahir', r.tgl_lahir], ['Jenis kelamin', r.jenis_kelamin], ['Sekolah', r.sekolah], ['Alamat', r.alamat], ['Wali', r.wali_nama ? `${r.wali_nama} (${r.wali_hubungan ?? '-'}) ${r.wali_hp ?? ''}` : null], ['Biaya registrasi', r.dibebaskan ? 'Dibebaskan' : rp(r.biaya)], ['Dibuat oleh', r.requested_by_name ?? 'Pendaftar (publik)']]
          .map(([k, v]) => <div key={k as string}><dt>{k}</dt><dd>{(v as string) || '-'}</dd></div>)}
        <div><dt>Program</dt><dd>{d.programs.map((p) => `${p.program} - ${p.level}`).join(', ')}</dd></div>
      </dl>
      {r.reason && <p className="muted">Catatan: {r.reason}</p>}
      <h3>Bukti pembayaran</h3>
      {r.has_bukti ? <Bukti id={id} /> : <p className="muted">{r.biaya > 0 && !r.dibebaskan ? 'Belum ada bukti pembayaran.' : 'Tidak diperlukan.'}</p>}
      {(pending || r.status === 'needs_revision') && <label>Unggah / ganti bukti (JPG, PNG, PDF, maks. 2 MB)<input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label>}
      {pending && (
        <div className="stack">
          {isApprover && (
            <>
              {r.biaya > 0 && !r.dibebaskan && <label className="check"><input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} />Bebaskan biaya registrasi (tanpa bukti bayar)</label>}
              <div className="actions">
                <button className="primary" onClick={() => decide('approve')}>Setujui (pembayaran valid)</button>
                <button onClick={() => decide('revise')}>Minta revisi</button>
                <button className="danger" onClick={() => decide('reject')}>Tolak</button>
              </div>
            </>
          )}
          {r.requested_by === user?.id && <div><button onClick={() => window.confirm('Batalkan pendaftaran?') && run(() => api(`/registrasi/${id}/cancel`, { method: 'POST' }))}>Batalkan</button></div>}
        </div>
      )}
    </div>
  );
}

function CreateForm({ onDone }: { onDone: () => void }) {
  const lk = useLookups();
  const fm = useForm();
  const [f, setF] = useState<Record<string, any>>({ jenis_kelamin: '' });
  const [pick, setPick] = useState({ program_id: '', level_id: '' });
  const [bukti, setBukti] = useState<Awaited<ReturnType<typeof readFile>> | null>(null);
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const minor = (() => { if (!f.tgl_lahir) return false; const b = new Date(f.tgl_lahir), t = new Date(); let a = t.getFullYear() - b.getFullYear(); if (t < new Date(t.getFullYear(), b.getMonth(), b.getDate())) a--; return a < 18; })();
  const submit = fm.submit(async () => {
    await api('/registrasi', { method: 'POST', body: JSON.stringify({ ...f, jenis_kelamin: f.jenis_kelamin || null, programs: [{ program_id: Number(pick.program_id), level_id: pick.level_id }], bukti: bukti ?? undefined }) });
    onDone();
  });
  return (
    <form className="panel stack" onSubmit={submit} noValidate>
      <h2>Pendaftaran baru</h2>
      <div className="grid2">
        <Field label="Nama *" name="nama" error={fm.errors.nama}><input required value={f.nama ?? ''} onChange={set('nama')} /></Field>
        <Field label="Tanggal lahir *" name="tgl_lahir" error={fm.errors.tgl_lahir}><input type="date" required value={f.tgl_lahir ?? ''} onChange={set('tgl_lahir')} /></Field>
        <Field label="Jenis kelamin" name="jenis_kelamin" error={fm.errors.jenis_kelamin}><select value={f.jenis_kelamin} onChange={set('jenis_kelamin')}><option value="">-</option><option value="L">Laki-laki</option><option value="P">Perempuan</option></select></Field>
        <Field label="Email *" name="email" error={fm.errors.email}><input type="email" required value={f.email ?? ''} onChange={set('email')} /></Field>
        <Field label="No. HP" name="hp" error={fm.errors.hp}><input type="tel" value={f.hp ?? ''} onChange={set('hp')} /></Field>
        <Field label="Sekolah" name="sekolah" error={fm.errors.sekolah}><input value={f.sekolah ?? ''} onChange={set('sekolah')} /></Field>
        <Field label="Alamat" name="alamat" error={fm.errors.alamat}><input value={f.alamat ?? ''} onChange={set('alamat')} /></Field>
        <Field label={`Nama wali${minor ? ' *' : ''}`} name="wali_nama" error={fm.errors.wali_nama}><input required={minor} value={f.wali_nama ?? ''} onChange={set('wali_nama')} /></Field>
        <Field label={`HP wali${minor ? ' *' : ''}`} name="wali_hp" error={fm.errors.wali_hp}><input type="tel" required={minor} value={f.wali_hp ?? ''} onChange={set('wali_hp')} /></Field>
        <Field label={`Hubungan wali${minor ? ' *' : ''}`} name="wali_hubungan" error={fm.errors.wali_hubungan}><select required={minor} value={f.wali_hubungan ?? ''} onChange={set('wali_hubungan')}><option value="">—</option>{WALI_HUBUNGAN.map((h) => <option key={h} value={h}>{h}</option>)}</select></Field>
        <Field label="Password akun siswa" name="password" hint="Opsional, minimal 8 karakter. Tanpa password, siswa belum bisa login." error={fm.errors.password}><input type="password" minLength={8} autoComplete="new-password" value={f.password ?? ''} onChange={set('password')} /></Field>
        <Field label="Program *" name="programs" error={fm.errors.programs}><select required value={pick.program_id} onChange={(e) => setPick({ program_id: e.target.value, level_id: '' })}><option value="">—</option>{lk.programs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></Field>
        <Field label="Level *" name="level_id" error={fm.errors.level_id}><select required value={pick.level_id} onChange={(e) => setPick({ ...pick, level_id: e.target.value })} disabled={!pick.program_id}><option value="">—</option>{lk.levels.filter((l) => l.group === Number(pick.program_id)).map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></Field>
        <Field label="Bukti bayar" name="bukti" hint="JPG, PNG, atau PDF, maks. 2 MB" error={fm.errors.bukti}><input type="file" accept="image/jpeg,image/png,application/pdf" onChange={async (e) => setBukti(e.target.files?.[0] ? await readFile(e.target.files[0]) : null)} /></Field>
      </div>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Kirim pendaftaran</button><button type="button" onClick={onDone}>Batal</button></div>
    </form>
  );
}

export default function Registrasi() {
  const [status, setStatus] = useState('pending');
  const list = usePaged<Row, { canCreate: boolean }>('/registrasi', { status });
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  return (
    <section className="stack">
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari nama, email, kode, HP…" />
        <div className="actions">
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="pending">Menunggu</option><option value="needs_revision">Perlu revisi</option><option value="approved">Disetujui</option><option value="rejected">Ditolak</option><option value="all">Semua</option>
          </select>
          {list.data?.canCreate && !creating && <button className="primary" onClick={() => setCreating(true)}>+ Pendaftaran baru</button>}
        </div>
      </div>
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {creating && <CreateForm onDone={() => { setCreating(false); list.reload(); }} />}
      {open && <DetailPanel id={open} onClose={() => setOpen(null)} onChanged={list.reload} />}
      <div className="panel scroll"><table>
        <thead><tr><th>Kode</th><th>Nama</th><th>Email</th><th>Biaya</th><th>Bukti</th><th>Masuk</th><th>Status</th></tr></thead>
        <tbody>
          {list.items.length === 0 && <tr><td colSpan={7} className="muted">{list.q ? 'Tidak ada yang cocok.' : 'Tidak ada pendaftaran.'}</td></tr>}
          {list.items.map((r) => (
            <tr key={r.id} className="row-click" tabIndex={0} onClick={() => setOpen(r.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(r.id)}>
              <td>{r.kode}</td><td>{r.nama}</td><td>{r.email}</td><td>{r.dibebaskan ? 'Dibebaskan' : rp(r.biaya)}</td><td>{r.has_bukti ? 'Ada' : '-'}</td>
              <td>{new Date(r.created_at).toLocaleDateString('id-ID')}</td><td><span className={`status ${r.status}`}>{STATUS_LABEL[r.status]}</span></td>
            </tr>
          ))}
        </tbody>
      </table><Pager data={list.data} onPage={list.setPage} /></div>
    </section>
  );
}
