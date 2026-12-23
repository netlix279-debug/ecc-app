import Loading from '../components/Loading';
import { useEffect, useState } from 'react';
import { api, apiBlob } from '../api';
import { useAuth } from '../auth';
import { dariUrl, Pager, SearchBox, usePaged } from '../paging';
import { STATUS_LABEL } from '../resources';
import { useLookups } from './Lookups';
import { RegistrasiForm, prepareBukti, type BiayaResp } from '@ecc/ui';
import { Drawer, ui } from '../components/Ui';
import ApprovePanel from '../components/ApprovePanel';

interface Row { id: string; kode: string; status: string; nama: string; email: string; hp: string | null; biaya: number; dibebaskan: boolean; has_bukti: boolean; requested_by: string | null; requested_by_name: string | null; created_at: string; reason: string | null }
interface Detail { item: Row & Record<string, any>; programs: { program: string; level: string; tipe: string }[] }
const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');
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
  const [approving, setApproving] = useState(false);
  const isApprover = hasRole('SA', 'Admin');
  const load = () => api<Detail>(`/registrasi/${id}`).then(setD).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]);
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); await load(); onChanged(); } catch (e) { setError((e as Error).message); } };
  if (!d) return <div className="panel">{error ? <p className="error">{error}</p> : <Loading />}</div>;
  const r = d.item;
  const decide = async (decision: string) => {
    let reason: string | undefined;
    if (decision !== 'approve') {
      const t = await ui.ask({ title: decision === 'reject' ? `Tolak pendaftaran ${r.nama}?` : `Minta revisi untuk ${r.nama}`, label: decision === 'reject' ? 'Alasan penolakan' : 'Catatan revisi', message: decision === 'reject' ? 'Alasan ini terlihat oleh pendaftar saat cek status.' : 'Catatan ini terlihat oleh pendaftar saat cek status.', required: true, confirmLabel: decision === 'reject' ? 'Tolak pendaftaran' : 'Kirim catatan', danger: decision === 'reject' });
      if (!t) return;
      reason = t;
    } else if (r.biaya > 0 && !r.dibebaskan && !waive && !r.has_bukti) {
      if (!(await ui.confirm({ title: 'Setujui tanpa bukti bayar?', message: 'Belum ada bukti pembayaran. Setujui hanya jika pembayaran sudah Anda verifikasi di tempat.', confirmLabel: 'Tetap setujui' }))) return;
    }
    run(async () => { await api(`/registrasi/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision, reason, waive }) }); ui.toast(decision === 'approve' ? `${r.nama} disetujui. Akun siswa aktif.` : decision === 'reject' ? 'Pendaftaran ditolak.' : 'Revisi diminta.'); });
  };
  const upload = async (f: File | undefined) => { if (f) run(async () => { await api(`/registrasi/${id}/bukti`, { method: 'POST', body: JSON.stringify(await prepareBukti(f)) }); ui.toast('Bukti pembayaran diunggah.'); }); };
  const pending = r.status === 'pending';
  const bolehPutus = isApprover && (hasRole('SA') || r.requested_by !== user?.id);
  return (
    <div className="panel stack">
      <div className="toolbar"><h2 style={{ margin: 0 }}>{r.nama} <span className="badge">{r.kode}</span> <span className={`status ${r.status}`}>{STATUS_LABEL[r.status]}</span></h2><button onClick={onClose}>Tutup</button></div>
      {error && <p className="error" role="alert">{error}</p>}
      <dl className="kv">
        {[['Email', r.email], ['HP', r.hp], ['Tanggal lahir', r.tgl_lahir], ['Jenis kelamin', r.jenis_kelamin], ['Sekolah', r.sekolah], ['Alamat', r.alamat], ['Wali', r.wali_nama ? `${r.wali_nama} (${r.wali_hubungan ?? '-'}) ${r.wali_hp ?? ''}` : null], ['Biaya registrasi', r.dibebaskan ? 'Dibebaskan' : rp(r.biaya)], ['Dibuat oleh', r.requested_by_name ?? 'Pendaftar (publik)']]
          .map(([k, v]) => <div key={k as string}><dt>{k}</dt><dd>{(v as string) || '-'}</dd></div>)}
        <div><dt>Program</dt><dd>{d.programs.map((p) => `${p.program} - ${p.level} (${{ paket4: 'paket 4 bulan', paket6: 'paket 6 bulan' }[p.tipe] ?? 'bulanan'})`).join(', ')}</dd></div>
      </dl>
      {r.reason && <p className="muted">Catatan: {r.reason}</p>}
      <h3>Bukti pembayaran</h3>
      {r.has_bukti ? <Bukti id={id} /> : <p className="muted">{r.biaya > 0 && !r.dibebaskan ? 'Belum ada bukti pembayaran.' : 'Tidak diperlukan.'}</p>}
      {(pending || r.status === 'needs_revision') && <label>Unggah / ganti bukti (JPG, PNG, PDF; foto besar dikecilkan otomatis)<input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label>}
      {pending && (
        <div className="stack">
          {isApprover && !bolehPutus && <p className="muted">Menunggu approver lain (tidak boleh menyetujui sendiri).</p>}
          {bolehPutus && (
            <>
              {r.biaya > 0 && !r.dibebaskan && <label className="check"><input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} />Bebaskan biaya registrasi (tanpa bukti bayar)</label>}
              {approving && <ApprovePanel id={id} waive={waive || r.dibebaskan} onCancel={() => setApproving(false)} onSubmit={async (body) => { await api(`/registrasi/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision: 'approve', waive, ...body }) }); ui.toast(`${r.nama} disetujui. Akun siswa aktif dan tagihan dibuat.`); setApproving(false); await load(); onChanged(); }} />}
              <div className="actions">
                <button className="primary" onClick={() => setApproving(true)}>Setujui (pembayaran valid)</button>
                <button onClick={() => decide('revise')}>Minta revisi</button>
                <button className="danger" onClick={() => decide('reject')}>Tolak</button>
              </div>
            </>
          )}
          {r.requested_by === user?.id && <div><button onClick={async () => (await ui.confirm({ title: 'Batalkan pendaftaran?', confirmLabel: 'Batalkan pendaftaran', danger: true })) && run(async () => { await api(`/registrasi/${id}/cancel`, { method: 'POST' }); ui.toast('Pendaftaran dibatalkan.'); })}>Batalkan</button></div>}
        </div>
      )}
    </div>
  );
}

function CreateForm({ onDone }: { onDone: () => void }) {
  const lk = useLookups();
  const info = {
    programs: lk.programs.map((p) => ({ id: Number(p.value), name: p.label })),
    levels: lk.levels.map((l) => ({ id: String(l.value), program_id: Number(l.group), nama: l.label })),
  };
  return (
    <div className="panel stack">
      <h2>Pendaftaran baru</h2>
      {info.programs.length === 0 ? <Loading /> : (
        <RegistrasiForm mode="staf" info={info} loadBiaya={(p) => api<BiayaResp>(`/public/biaya?picks=${p.map((x) => `${x.program_id}:${x.level_id}`).join(',')}`)} onCancel={onDone} onSubmit={async (body) => {
          const r = await api<{ kode: string }>('/registrasi', { method: 'POST', body: JSON.stringify(body) });
          ui.toast(`Pendaftaran dibuat. Kode ${r.kode ?? ''}`.trim());
          onDone();
        }} />
      )}
    </div>
  );
}

export default function Registrasi() {
  const [status, setStatus] = useState(dariUrl('status', 'pending'));
  const list = usePaged<Row, { canCreate: boolean }>('/registrasi', { status }, dariUrl('q'));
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
          {list.data?.canCreate && !creating && <button className="primary" onClick={() => setCreating(true)}>Pendaftaran baru</button>}
        </div>
      </div>
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {creating && <Drawer isian onClose={() => setCreating(false)}><CreateForm onDone={() => { setCreating(false); list.reload(); }} /></Drawer>}
      {open && <Drawer onClose={() => setOpen(null)}><DetailPanel id={open} onClose={() => setOpen(null)} onChanged={list.reload} /></Drawer>}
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
