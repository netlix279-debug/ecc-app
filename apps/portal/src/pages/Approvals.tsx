import { InputRupiah, rupiah, tgl, tglJam as when } from '@ecc/ui';
import Kosong from '../components/Kosong';
import { DaftarGagal, type Gagal } from '../components/SetujuiSemua';
import { ui } from '../components/Ui';
import { useState } from 'react';
import Field from '../components/Field';
import { isApprover as penyetuju } from '@ecc/shared';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Pager, SearchBox, usePaged } from '../paging';
import { antreanKey, useAntrean } from '../components/antrean';
import { ACTION_LABEL, HARI, RESOURCES, STATUS_LABEL } from '../resources';

interface Req {
  id: string; entity_type: keyof typeof RESOURCES; action: string; summary: string; status: string;
  payload_before: Record<string, any> | null; payload_after: Record<string, any> | null;
  requested_by: string; requested_by_name: string | null; decided_by_name: string | null; reason: string | null; created_at: string; decided_at: string | null;
  /** boleh diputuskan pengguna ini */ boleh: boolean;
}
type Jenis = Req['entity_type'];
type View = 'pending' | 'mine' | 'history';

const label = (type: Req['entity_type'], key: string) => RESOURCES[type].fields.find((f) => f.key === key)?.label ?? key;
type Rujukan = Record<string, Record<string, string>>;
/** Nilai yang bisa dibaca penyetuju: nama (bukan id), nama hari, rupiah, ya/tidak. */
const fmt = (type: Req['entity_type'], key: string, v: unknown, rujukan: Rujukan) => {
  if (v === null || v === undefined || v === '') return '-';
  if (key === 'hari') return HARI[Number(v)] ?? String(v);
  const f = RESOURCES[type].fields.find((x) => x.key === key);
  if (f?.type === 'bool') return v ? 'Ya' : 'Tidak';
  if (f?.type === 'money') return rupiah(Number(v));
  if (f?.type === 'date') return tgl(String(v));
  if (Array.isArray(v)) return v.map((x) => rujukan[key]?.[String(x)] ?? String(x)).join(', ') || '-';
  return rujukan[key]?.[String(v)] ?? String(v);
};
const selisih = (a: unknown, b: unknown) => { const d = Number(b) - Number(a); return ` (${d > 0 ? '+' : ''}${d})`; };

const URUTAN: Jenis[] = ['guru', 'level', 'buku', 'jadwal'];
/** Persetujuan yang punya halaman sendiri, masing-masing dengan Setujui semua kecuali pendaftaran. */
const DI_TEMPAT_LAIN: [string, string][] = [['/registrasi', 'Pendaftaran siswa'], ['/perubahan-siswa', 'Ubah data siswa'], ['/pesan', 'Pesan'], ['/blast-tagihan', 'Pengingat tagihan'], ['/cuti', 'Cuti'], ['/tagihan', 'Pembayaran siswa'], ['/tarif', 'Usulan tarif']];

export default function Approvals() {
  const { user, allowed } = useAuth();
  const isApprover = penyetuju(user?.roles ?? [], 'buku');
  // buku yang diajukan Staff belum berharga; penyetuju yang boleh mengatur harga mengisinya di sini
  const isiHarga = allowed('harga_buku', 'update');
  const [harga, setHarga] = useState<Record<string, { harga_jual?: string; harga_beli?: string }>>({});
  const kurangHarga = (r: Req) => (['harga_jual', 'harga_beli'] as const).filter((k) => r.entity_type === 'buku' && r.action === 'create' && r.status === 'pending' && r.payload_after?.[k] == null);
  const [view, setView] = useState<View>(isApprover ? 'pending' : 'mine');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [jenis, setJenis] = useState<Jenis | ''>('');
  const [gagal, setGagal] = useState<Gagal[]>([]);
  const antrean = useAntrean();
  const list = usePaged<Req, { rujukan?: Rujukan; jumlah?: Partial<Record<Jenis, number>> }>('/approvals', { view, ...(jenis ? { jenis } : {}) });
  const jumlah = list.data?.jumlah ?? {};
  const semua = URUTAN.reduce((n, k) => n + (jumlah[k] ?? 0), 0);
  const rujukan = list.data?.rujukan ?? {};
  const items = list.items;
  const load = list.reload;

  async function decide(r: Req, decision: 'approve' | 'reject' | 'revise') {
    let reason: string | undefined;
    const kurang = decision === 'approve' && isiHarga ? kurangHarga(r) : [];
    if (kurang.some((k) => !harga[r.id]?.[k])) return setError(`Isi harga jual dan harga beli ${r.summary} dulu.`);
    if (decision !== 'approve') {
      const t = await ui.ask({ title: decision === 'reject' ? 'Tolak pengajuan' : 'Minta revisi', label: decision === 'reject' ? 'Alasan penolakan' : 'Catatan revisi', message: `${r.summary}`, required: true, confirmLabel: decision === 'reject' ? 'Tolak' : 'Kirim catatan', danger: decision === 'reject' });
      if (!t) return;
      reason = t;
    } else if (!(await ui.confirm({ title: 'Setujui pengajuan ini?', message: <><p><strong>{r.summary}</strong></p><p>{ACTION_LABEL[r.action]}, diajukan oleh {r.requested_by_name ?? '-'}. Langsung berlaku setelah disetujui.</p></>, confirmLabel: 'Setujui' }))) return;
    setBusy(true); setError(''); setGagal([]);
    try { await api(`/approvals/${r.id}/decide`, { method: 'POST', body: JSON.stringify({ decision, reason, ...Object.fromEntries(kurang.map((k) => [k, Number(harga[r.id]![k])])) }) }); ui.toast(decision === 'approve' ? 'Pengajuan disetujui.' : decision === 'reject' ? 'Pengajuan ditolak.' : 'Revisi diminta.'); load(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  /** Menyetujui semua pengajuan pada tab jenis yang dibuka. Yang disetujui persis yang tampil di popup, bukan pengajuan yang masuk sesudahnya. */
  async function setujuiSemua() {
    setBusy(true); setError(''); setGagal([]);
    try {
      const d = await api<{ items: Pick<Req, 'id' | 'entity_type' | 'action' | 'summary'>[]; total: number; dilewati: number }>(`/approvals/bisa-disetujui${jenis ? `?jenis=${jenis}` : ''}`);
      if (!d.items.length) { ui.toast(d.dilewati ? 'Semua pengajuan di sini buatan Anda sendiri, jadi harus disetujui orang lain.' : 'Tidak ada pengajuan yang menunggu.', 'error'); list.reload(); return; }
      const ya = await ui.confirm({
        title: `Setujui ${d.items.length} pengajuan${jenis ? ` ${RESOURCES[jenis].title.toLowerCase()}` : ''} sekaligus?`,
        message: <>
          <p>Semuanya langsung berlaku setelah disetujui:</p>
          <ul>{d.items.map((i) => <li key={i.id}><strong>{i.summary}</strong> ({ACTION_LABEL[i.action]!.toLowerCase()})</li>)}</ul>
          {d.total > d.items.length && <p>Masih ada {d.total - d.items.length} lagi yang bisa disetujui setelah ini.</p>}
          {d.dilewati > 0 && <p>{d.dilewati} pengajuan buatan Anda sendiri dilewati.</p>}
        </>,
        confirmLabel: `Setujui ${d.items.length} pengajuan`,
      });
      if (!ya) return;
      const h = await api<{ disetujui: number; gagal: { id: string; summary: string; alasan: string }[] }>('/approvals/setujui-banyak', { method: 'POST', body: JSON.stringify({ ids: d.items.map((i) => i.id) }) });
      if (h.disetujui) ui.toast(`${h.disetujui} pengajuan disetujui.`);
      setGagal(h.gagal.map((g) => ({ id: g.id, judul: g.summary, alasan: g.alasan })));
      load();
    } catch (e) { setError((e as Error).message); load(); }
    finally { setBusy(false); }
  }
  async function cancel(r: Req) {
    if (!(await ui.confirm({ title: 'Batalkan pengajuan ini?', message: r.summary, confirmLabel: 'Batalkan pengajuan', danger: true }))) return;
    try { await api(`/approvals/${r.id}/cancel`, { method: 'POST' }); load(); } catch (e) { setError((e as Error).message); }
  }

  const lain = DI_TEMPAT_LAIN.map(([to, l]) => [to, l, antrean?.[antreanKey(to)!] ?? 0] as const).filter(([, , n]) => n > 0);
  const tabs: [View, string][] = [...(isApprover ? [['pending', 'Menunggu'] as [View, string]] : []), ['mine', 'Pengajuan saya'], ...(isApprover ? [['history', 'Riwayat'] as [View, string]] : [])];

  return (
    <section className="stack">
      <div className="tabs" role="tablist">
        {tabs.map(([v, l]) => <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'active' : ''} onClick={() => { setView(v); setJenis(''); setGagal([]); }}>{l}</button>)}
      </div>
      <div className="jenis-bar">
        <div className="tabs" role="tablist" aria-label="Jenis data">
          {(['', ...URUTAN] as (Jenis | '')[]).map((k) => <button key={k} role="tab" aria-selected={jenis === k} className={jenis === k ? 'active' : ''} onClick={() => setJenis(k)}>{k ? RESOURCES[k].title : 'Semua'}<span className="jml">{k ? jumlah[k] ?? 0 : semua}</span></button>)}
        </div>
        {view === 'pending' && <button className="primary" disabled={busy || !(jenis ? jumlah[jenis] : semua)} onClick={setujuiSemua}>{jenis ? `Setujui semua ${RESOURCES[jenis].title.toLowerCase()}` : 'Setujui semua'}</button>}
      </div>
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari pengajuan atau pengaju…" /></div>
      {(error || list.error) && <p className="error" role="alert">{error || list.error}</p>}
      <DaftarGagal gagal={gagal} />
      {list.data && items.length === 0 && <div className="panel"><Kosong judul={list.q ? 'Tidak ada yang cocok' : view === 'pending' ? 'Tidak ada yang menunggu persetujuan' : 'Belum ada pengajuan'}>{list.q ? 'Periksa ejaannya atau coba kata yang lebih pendek.' : 'Data guru, level, buku, dan jadwal yang baru atau diubah masuk ke sini sebelum berlaku.'}</Kosong></div>}
      {items.map((r) => (
        <article key={r.id} className="panel req">
          <header>
            <div>
              <strong>{r.summary}</strong>
              <div className="muted">{ACTION_LABEL[r.action]} · oleh {r.requested_by_name ?? '-'} · {when(r.created_at)}</div>
            </div>
            <span className={`status ${r.status}`}>{STATUS_LABEL[r.status]}</span>
          </header>
          {r.payload_after && (
            <dl className="diff">
              {Object.entries(r.payload_after).map(([k, v]) => (
                <div key={k}>
                  <dt>{label(r.entity_type, k)}</dt>
                  <dd>{r.payload_before && k in r.payload_before ? <><s>{fmt(r.entity_type, k, r.payload_before[k], rujukan)}</s> → <b>{fmt(r.entity_type, k, v, rujukan)}</b>{k === 'stok' && selisih(r.payload_before[k], v)}</> : fmt(r.entity_type, k, v, rujukan)}</dd>
                </div>
              ))}
            </dl>
          )}
          {r.reason && <p className="muted">Catatan: {r.reason}{r.decided_by_name ? ` (${r.decided_by_name}, ${when(r.decided_at)})` : ''}</p>}
          {r.boleh && kurangHarga(r).length > 0 && (isiHarga ? (
            <div className="grid2">{kurangHarga(r).map((k) => <Field key={k} label={k === 'harga_jual' ? 'Harga jual (Rp) *' : 'Harga beli (Rp) *'} name={`${k}-${r.id}`} hint="Belum diisi pengaju"><InputRupiah value={harga[r.id]?.[k] ?? ''} onChange={(v) => setHarga({ ...harga, [r.id]: { ...harga[r.id], [k]: v } })} /></Field>)}</div>
          ) : <p className="muted">Harganya belum diisi. Koordinator Program, Admin, atau SA yang mengisinya saat menyetujui.</p>)}
          {r.status === 'pending' && (
            <div className="actions">
              {r.boleh && (
                <>
                  <button className="primary" disabled={busy} onClick={() => decide(r, 'approve')}>Setujui</button>
                  <button disabled={busy} onClick={() => decide(r, 'revise')}>Minta revisi</button>
                  <button className="danger" disabled={busy} onClick={() => decide(r, 'reject')}>Tolak</button>
                </>
              )}
              {r.requested_by === user?.id && <button onClick={() => cancel(r)}>Batalkan</button>}
              {isApprover && !r.boleh && r.requested_by === user?.id && <span className="muted">Menunggu disetujui orang lain. Pengajuan sendiri tidak bisa Anda setujui.</span>}
            </div>
          )}
        </article>
      ))}
      <Pager data={list.data} onPage={list.setPage} />
      {view === 'pending' && lain.length > 0 && <p className="muted" style={{ margin: 0 }}>Menunggu di menu lain: {lain.map(([to, l, n], i) => <span key={to}>{i > 0 && ', '}<Link to={to}>{l} ({n})</Link></span>)}.</p>}
    </section>
  );
}
