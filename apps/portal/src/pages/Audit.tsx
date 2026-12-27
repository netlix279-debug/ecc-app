import { kalimatRiwayat, rincianRiwayat } from '@ecc/shared';
import { tglJam } from '@ecc/ui';
import { Pager, SearchBox, usePaged } from '../paging';

interface Log { id: number; actor_name: string | null; action: string; entity: string; objek: string | null; meta: Record<string, unknown> | null; ip: string | null; created_at: string }

export default function Audit() {
  const list = usePaged<Log>('/audit');
  return (
    <section className="stack">
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari pelaku atau kegiatan…" /></div>
      <div className="panel scroll">
        {list.error && <p className="error" role="alert">{list.error}</p>}
        <table data-kartu="Kejadian,Waktu">
          <thead><tr><th>Waktu</th><th>Kejadian</th><th>Alamat IP</th></tr></thead>
          <tbody>
            {list.items.map((l) => (
              <tr key={l.id}>
                <td className="nw">{tglJam(l.created_at)}</td>
                <td>{kalimatRiwayat(l)}{rincianRiwayat(l) && <div className="muted">{rincianRiwayat(l)}</div>}</td>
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
