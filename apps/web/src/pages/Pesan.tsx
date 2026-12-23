import { useEffect, useState } from 'react';
import { api } from '../api';
import { tglJam, useRealtime } from '@ecc/ui';
import Kosong from '../Kosong';
import Loading from '../Loading';

interface M { id: string; judul: string; isi: string; jenis: string; sent_at: string; dibaca_at: string | null }
interface Res { items: M[]; total: number; page: number; pageSize: number; belum_dibaca: number }

export default function Pesan() {
  const [page, setPage] = useState(1);
  const [d, setD] = useState<Res | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const load = () => api<Res>(`/pesan/inbox?page=${page}`).then(setD).catch((e) => setErr(e.message));
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [page]);
  useRealtime(['pesan'], load);
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!d) return <Loading />;
  const pages = Math.max(1, Math.ceil(d.total / d.pageSize));
  const toggle = (m: M) => { setOpen(open === m.id ? null : m.id); if (!m.dibaca_at) api(`/pesan/inbox/${m.id}/baca`, { method: 'POST' }).then(load).catch(() => {}); };
  return (
    <section>
      <h3>Pesan {d.belum_dibaca > 0 && <span className="pill">{d.belum_dibaca} baru</span>}</h3>
      {d.items.length === 0 && <Kosong judul="Belum ada pesan">Pengumuman dan pengingat dari ECC masuk ke sini.</Kosong>}
      <ul className="bills">
        {d.items.map((m) => (
          <li key={m.id} className={'bill' + (m.dibaca_at ? '' : ' unread')}>
            <button className="bill-btn" onClick={() => toggle(m)} aria-expanded={open === m.id}>
              <span className="bill-head"><strong>{m.judul}</strong>{m.jenis === 'tagihan' && <span className="pill">Tagihan</span>}</span>
              <span className="bill-meta"><span>{tglJam(m.sent_at)}</span></span>
            </button>
            {open === m.id && <p className="msg">{m.isi}</p>}
          </li>
        ))}
      </ul>
      {d.total > 0 && <div className="pager"><button disabled={page <= 1} onClick={() => setPage(page - 1)}>Sebelumnya</button><span className="muted">Hal. {d.page} / {pages}</span><button disabled={page >= pages} onClick={() => setPage(page + 1)}>Berikutnya</button></div>}
    </section>
  );
}
