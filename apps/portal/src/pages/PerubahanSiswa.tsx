import { useState } from 'react';
import { api } from '../api';
import { tgl } from '@ecc/ui';
import Kosong from '../components/Kosong';
import SetujuiSemua from '../components/SetujuiSemua';
import { ui } from '../components/Ui';
import { Pager, SearchBox, usePaged } from '../paging';

interface Row { id: string; status: string; payload: Record<string, string | null>; reason: string | null; created_at: string; nama: string; no_induk: string; sebelum: Record<string, string | null> }
const LABEL: Record<string, string> = { nama: 'Nama', tgl_lahir: 'Tanggal lahir', jenis_kelamin: 'Jenis kelamin', alamat: 'Alamat', hp: 'No. HP', sekolah: 'Sekolah', kelas_sekolah: 'Kelas di sekolah', kecamatan: 'Kecamatan', asal_info: 'Tahu ECC dari', tujuan_kursus: 'Tujuan kursus', wali_nama: 'Nama wali', wali_hp: 'HP wali', wali_hubungan: 'Hubungan wali' };
const STATUS: Record<string, [string, string]> = { pending: ['Menunggu', 'pending'], approved: ['Disetujui', 'approved'], rejected: ['Ditolak', 'rejected'], cancelled: ['Dibatalkan', 'cancelled'] };

const isi = (k: string, v?: string | null) => (k === 'tgl_lahir' ? tgl(v) : v ?? '-');

export default function PerubahanSiswa() {
  const [status, setStatus] = useState('pending');
  const list = usePaged<Row, { canDecide: boolean }>('/siswa-perubahan', { status });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const decide = async (c: Row, decision: 'approve' | 'reject') => {
    let reason: string | undefined;
    if (decision === 'reject') {
      const t = await ui.ask({ title: `Tolak perubahan data ${c.nama}?`, message: 'Siswa akan melihat alasan ini.', label: 'Alasan penolakan', required: true, confirmLabel: 'Tolak', danger: true });
      if (!t) return;
      reason = t;
    } else if (!(await ui.confirm({ title: `Setujui perubahan data ${c.nama}?`, message: `Data yang berubah: ${Object.keys(c.payload).map((k) => LABEL[k] ?? k).join(', ')}.`, confirmLabel: 'Setujui' }))) return;
    setBusy(true); setError('');
    try { await api(`/siswa-perubahan/${c.id}/decide`, { method: 'POST', body: JSON.stringify({ decision, reason }) }); ui.toast(decision === 'approve' ? 'Perubahan diterapkan.' : 'Permintaan ditolak.'); list.reload(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="stack">
      {(list.error || error) && <p className="error" role="alert">{list.error || error}</p>}
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari siswa…" />
        <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="pending">Menunggu</option><option value="approved">Disetujui</option><option value="rejected">Ditolak</option><option value="all">Semua</option></select>
      </div>
      {list.data && !list.data.canDecide && <p className="muted" style={{ margin: 0 }}>Yang memutuskan Koordinator Program, Admin, atau SA. Anda bisa melihat isinya.</p>}
      {list.data?.canDecide && <SetujuiSemua dasar="/siswa-perubahan" benda="perubahan data" akibat="Data siswa berikut langsung berubah setelah disetujui:" topik={['siswa-perubahan']} versi={list.data} onSelesai={list.reload} />}
      {list.items.length === 0 && <div className="panel">{list.data ? <Kosong judul="Tidak ada pengajuan">Siswa yang mengubah data dirinya di web muncul di sini untuk disetujui.</Kosong> : 'Memuat…'}</div>}
      {list.items.map((c) => { const [l, cls] = STATUS[c.status] ?? [c.status, '']; return (
        <div className="panel stack" key={c.id}>
          <div className="toolbar"><strong>{c.nama} <span className="muted">{c.no_induk}</span></strong><span className={'status ' + cls}>{l}</span></div>
          <table>
            <thead><tr><th>Data</th><th>Sekarang</th><th>Diajukan</th></tr></thead>
            <tbody>{Object.entries(c.payload).map(([k, v]) => <tr key={k}><td>{LABEL[k] ?? k}</td><td>{isi(k, c.sebelum[k])}</td><td><strong>{isi(k, v)}</strong></td></tr>)}</tbody>
          </table>
          {c.reason && <p className="muted">Alasan penolakan: {c.reason}</p>}
          {c.status === 'pending' && list.data?.canDecide && (
            <div className="actions">
              <button className="primary" disabled={busy} onClick={() => decide(c, 'approve')}>Setujui</button>
              <button className="danger" disabled={busy} onClick={() => decide(c, 'reject')}>Tolak</button>
            </div>
          )}
        </div>); })}
      <Pager data={list.data} onPage={list.setPage} />
    </div>
  );
}
