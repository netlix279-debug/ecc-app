import { useEffect, useState } from 'react';
import { api } from '../api';
import Loading from '../Loading';

interface T { id: string; nomor: string; jenis: string; deskripsi: string; jumlah: number; dibayar: number; sisa: number; status: string; jatuh_tempo: string; diskon: number; diskon_alasan: string | null }
interface Res { items: T[]; total: number; page: number; pageSize: number; total_sisa: number }
const rp = (n: number) => 'Rp ' + Math.round(n).toLocaleString('id-ID');
const LABEL: Record<string, string> = { belum_bayar: 'Belum bayar', sebagian: 'Dibayar sebagian', lunas: 'Lunas', batal: 'Dibatalkan' };

export default function Tagihan() {
  const [page, setPage] = useState(1);
  const [d, setD] = useState<Res | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api<Res>(`/keuangan/tagihan?page=${page}`).then(setD).catch((e) => setErr(e.message)); }, [page]);
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!d) return <Loading />;
  const pages = Math.max(1, Math.ceil(d.total / d.pageSize));
  return (
    <section>
      <h3>Tagihan &amp; course fee</h3>
      <p>Total yang belum dibayar: <strong>{rp(d.total_sisa)}</strong></p>
      {d.items.length === 0 && <p className="muted">Belum ada tagihan.</p>}
      <ul className="bills">
        {d.items.map((t) => (
          <li key={t.id} className={'bill ' + t.status}>
            <div className="bill-head"><strong>{t.deskripsi}</strong><span className={'pill ' + t.status}>{LABEL[t.status] ?? t.status}</span></div>
            <div className="bill-meta"><span>{t.nomor}</span><span>Jatuh tempo {t.jatuh_tempo}</span></div>
            <div className="bill-amt">
              <span>Total <strong>{rp(t.jumlah)}</strong>{t.diskon > 0 && <small className="muted"> (diskon {rp(t.diskon)}{t.diskon_alasan ? `: ${t.diskon_alasan}` : ''})</small>}</span>
              {t.status !== 'batal' && t.status !== 'lunas' && <span>Sisa <strong>{rp(t.sisa)}</strong></span>}
            </div>
          </li>
        ))}
      </ul>
      {d.total > 0 && (
        <div className="pager">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Sebelumnya</button>
          <span className="muted">Hal. {d.page} / {pages}</span>
          <button disabled={page >= pages} onClick={() => setPage(page + 1)}>Berikutnya</button>
        </div>
      )}
      <p className="muted">Pembayaran dilakukan melalui admin ECC (transfer, QRIS, atau tunai). Setelah dicatat, status tagihan akan berubah menjadi lunas.</p>
    </section>
  );
}
