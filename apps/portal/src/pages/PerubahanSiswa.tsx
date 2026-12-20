import { useState } from 'react';
import { api } from '../api';
import { useForm } from '../form';
import { Pager, SearchBox, usePaged } from '../paging';

interface Row { id: string; status: string; payload: Record<string, string | null>; reason: string | null; created_at: string; nama: string; no_induk: string; sebelum: Record<string, string | null> }
const LABEL: Record<string, string> = { nama: 'Nama', tgl_lahir: 'Tanggal lahir', jenis_kelamin: 'Jenis kelamin', alamat: 'Alamat', hp: 'No. HP', sekolah: 'Sekolah', wali_nama: 'Nama wali', wali_hp: 'HP wali', wali_hubungan: 'Hubungan wali' };
const STATUS: Record<string, [string, string]> = { pending: ['Menunggu', 'pending'], approved: ['Disetujui', 'approved'], rejected: ['Ditolak', 'rejected'], cancelled: ['Dibatalkan', 'cancelled'] };

export default function PerubahanSiswa() {
  const [status, setStatus] = useState('pending');
  const list = usePaged<Row, { canDecide: boolean }>('/siswa-perubahan', { status });
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const fm = useForm();
  const decide = (id: string, decision: 'approve' | 'reject') => fm.submit(async () => { await api(`/siswa-perubahan/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision, reason: reasons[id] }) }); list.reload(); });
  return (
    <div className="stack">
      {(list.error || fm.error) && <p className="error" role="alert">{list.error || fm.error}</p>}
      {Object.values(fm.errors)[0] && <p className="error" role="alert">{Object.values(fm.errors)[0]}</p>}
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari siswa…" />
        <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="pending">Menunggu</option><option value="approved">Disetujui</option><option value="rejected">Ditolak</option><option value="all">Semua</option></select>
      </div>
      {list.items.length === 0 && <div className="panel muted">{list.data ? 'Tidak ada pengajuan.' : 'Memuat…'}</div>}
      {list.items.map((c) => { const [l, cls] = STATUS[c.status] ?? [c.status, '']; return (
        <div className="panel stack" key={c.id}>
          <div className="toolbar"><strong>{c.nama} <span className="muted">{c.no_induk}</span></strong><span className={'status ' + cls}>{l}</span></div>
          <table>
            <thead><tr><th>Data</th><th>Sekarang</th><th>Diajukan</th></tr></thead>
            <tbody>{Object.entries(c.payload).map(([k, v]) => <tr key={k}><td>{LABEL[k] ?? k}</td><td>{c.sebelum[k] ?? '-'}</td><td><strong>{v ?? '-'}</strong></td></tr>)}</tbody>
          </table>
          {c.reason && <p className="muted">Alasan penolakan: {c.reason}</p>}
          {c.status === 'pending' && list.data?.canDecide && (
            <div className="stack">
              <label>Alasan (wajib bila menolak)<input value={reasons[c.id] ?? ''} onChange={(e) => setReasons({ ...reasons, [c.id]: e.target.value })} /></label>
              <div className="actions">
                <form onSubmit={decide(c.id, 'approve')}><button className="primary" disabled={fm.busy}>Setujui</button></form>
                <form onSubmit={decide(c.id, 'reject')}><button className="danger" disabled={fm.busy}>Tolak</button></form>
              </div>
            </div>
          )}
        </div>); })}
      <Pager data={list.data} onPage={list.setPage} />
    </div>
  );
}
