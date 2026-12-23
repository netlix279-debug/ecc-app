import { ui } from '../components/Ui';
import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Pager, SearchBox, usePaged } from '../paging';
import { ACTION_LABEL, HARI, RESOURCES, STATUS_LABEL } from '../resources';

interface Req {
  id: string; entity_type: keyof typeof RESOURCES; action: string; summary: string; status: string;
  payload_before: Record<string, any> | null; payload_after: Record<string, any> | null;
  requested_by: string; requested_by_name: string | null; decided_by_name: string | null; reason: string | null; created_at: string; decided_at: string | null;
}
type View = 'pending' | 'mine' | 'history';

const label = (type: Req['entity_type'], key: string) => RESOURCES[type].fields.find((f) => f.key === key)?.label ?? key;
type Rujukan = Record<string, Record<string, string>>;
/** Nilai yang bisa dibaca penyetuju: nama (bukan id), nama hari, rupiah, ya/tidak. */
const fmt = (type: Req['entity_type'], key: string, v: unknown, rujukan: Rujukan) => {
  if (v === null || v === undefined || v === '') return '-';
  if (key === 'hari') return HARI[Number(v)] ?? String(v);
  const f = RESOURCES[type].fields.find((x) => x.key === key);
  if (f?.type === 'bool') return v ? 'Ya' : 'Tidak';
  if (f?.type === 'money') return 'Rp ' + Number(v).toLocaleString('id-ID');
  return rujukan[key]?.[String(v)] ?? String(v);
};
const selisih = (a: unknown, b: unknown) => { const d = Number(b) - Number(a); return ` (${d > 0 ? '+' : ''}${d})`; };
const when = (s: string | null) => (s ? new Date(s).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-');

export default function Approvals() {
  const { user, hasRole } = useAuth();
  const isApprover = hasRole('SA', 'Admin');
  const isSA = hasRole('SA');
  const [view, setView] = useState<View>(isApprover ? 'pending' : 'mine');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = usePaged<Req, { rujukan?: Rujukan }>('/approvals', { view });
  const rujukan = list.data?.rujukan ?? {};
  const items = list.items;
  const load = list.reload;

  async function decide(r: Req, decision: 'approve' | 'reject' | 'revise') {
    let reason: string | undefined;
    if (decision !== 'approve') {
      const t = await ui.ask({ title: decision === 'reject' ? 'Tolak pengajuan' : 'Minta revisi', label: decision === 'reject' ? 'Alasan penolakan' : 'Catatan revisi', message: `${r.summary}`, required: true, confirmLabel: decision === 'reject' ? 'Tolak' : 'Kirim catatan', danger: decision === 'reject' });
      if (!t) return;
      reason = t;
    }
    setBusy(true);
    try { await api(`/approvals/${r.id}/decide`, { method: 'POST', body: JSON.stringify({ decision, reason }) }); ui.toast(decision === 'approve' ? 'Pengajuan disetujui.' : decision === 'reject' ? 'Pengajuan ditolak.' : 'Revisi diminta.'); load(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function cancel(r: Req) {
    if (!(await ui.confirm({ title: 'Batalkan pengajuan ini?', confirmLabel: 'Batalkan pengajuan', danger: true }))) return;
    try { await api(`/approvals/${r.id}/cancel`, { method: 'POST' }); load(); } catch (e) { setError((e as Error).message); }
  }

  const tabs: [View, string][] = [...(isApprover ? [['pending', 'Menunggu'] as [View, string]] : []), ['mine', 'Pengajuan saya'], ...(isApprover ? [['history', 'Riwayat'] as [View, string]] : [])];

  return (
    <section className="stack">
      <div className="tabs" role="tablist">
        {tabs.map(([v, l]) => <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'active' : ''} onClick={() => setView(v)}>{l}</button>)}
      </div>
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari pengajuan atau pengaju…" /></div>
      {(error || list.error) && <p className="error" role="alert">{error || list.error}</p>}
      {items.length === 0 && <p className="muted panel">Tidak ada pengajuan.</p>}
      {items.map((r) => (
        <article key={r.id} className="panel req">
          <header>
            <div>
              <strong>{RESOURCES[r.entity_type].title}: {r.summary}</strong>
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
          {r.status === 'pending' && (
            <div className="actions">
              {isApprover && (isSA || r.requested_by !== user?.id) && (
                <>
                  <button className="primary" disabled={busy} onClick={() => decide(r, 'approve')}>Setujui</button>
                  <button disabled={busy} onClick={() => decide(r, 'revise')}>Minta revisi</button>
                  <button className="danger" disabled={busy} onClick={() => decide(r, 'reject')}>Tolak</button>
                </>
              )}
              {r.requested_by === user?.id && <button onClick={() => cancel(r)}>Batalkan</button>}
              {isApprover && !isSA && r.requested_by === user?.id && <span className="muted">Menunggu approver lain (tidak boleh menyetujui sendiri).</span>}
            </div>
          )}
        </article>
      ))}
      <Pager data={list.data} onPage={list.setPage} />
    </section>
  );
}
