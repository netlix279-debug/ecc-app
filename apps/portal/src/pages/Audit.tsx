import { tglJam } from '@ecc/ui';
import { Pager, SearchBox, usePaged } from '../paging';

interface Log { id: number; actor_id: string | null; actor_name: string | null; action: string; entity: string; entity_id: string | null; ip: string | null; created_at: string }

export default function Audit() {
  const list = usePaged<Log>('/audit');
  return (
    <section className="stack">
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari aksi, objek, atau pelaku…" /></div>
      <div className="panel scroll">
        {list.error && <p className="error" role="alert">{list.error}</p>}
        <table data-kartu="Aksi,Pelaku,Waktu">
          <thead><tr><th>Waktu</th><th>Aksi</th><th>Objek</th><th>Pelaku</th><th>IP</th></tr></thead>
          <tbody>
            {list.items.map((l) => (
              <tr key={l.id}>
                <td>{tglJam(l.created_at)}</td>
                <td>{l.action}</td>
                <td>{l.entity}{l.entity_id ? ` ${l.entity_id.slice(0, 8)}` : ''}</td>
                <td>{l.actor_name ?? (l.actor_id ? l.actor_id.slice(0, 8) : '-')}</td>
                <td>{l.ip ?? '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.items.length && !list.error && <p className="muted">{list.q ? 'Tidak ada catatan yang cocok.' : 'Belum ada catatan.'}</p>}
        <Pager data={list.data} onPage={list.setPage} />
      </div>
    </section>
  );
}
