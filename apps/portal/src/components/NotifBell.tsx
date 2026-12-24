import { Bell, CheckCircle2, TriangleAlert, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAlert } from './alert';
import { ANTREAN_ITEMS, totalAntrean, useAntrean } from './antrean';

/** Lonceng di kanan atas, di samping profil: jumlah semua pekerjaan yang menunggu dan hal yang perlu diperhatikan, dengan tautan ke tiap halaman. Alert tidak menambah angka, cukup titik. */
export default function NotifBell() {
  const a = useAntrean();
  const alert = useAlert();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { pathname, search } = useLocation();
  useEffect(() => setOpen(false), [pathname, search]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  const total = totalAntrean(a);
  const rows = a ? ANTREAN_ITEMS.filter(([k]) => a[k] > 0) : [];
  return (
    <div className="notif" data-tur="notif" ref={ref}>
      <button className={'icon-btn bell' + (total > 0 || alert.length ? ' has' : '')} onClick={() => setOpen(!open)} aria-haspopup="true" aria-expanded={open} aria-label={total > 0 ? `Notifikasi: ${total} pekerjaan menunggu` : alert.length ? `Notifikasi: ${alert.length} hal perlu diperhatikan` : 'Notifikasi: tidak ada yang menunggu'}>
        <Bell size={20} />
        {total > 0 ? <span className="bell-badge">{total > 99 ? '99+' : total}</span> : alert.length > 0 && <span className="bell-badge titik" />}
      </button>
      {open && (
        <div className="notif-pop" role="menu">
          <div className="notif-head"><strong>Perlu tindakan</strong><span className="muted">{total > 0 ? `${total} menunggu` : alert.length ? '' : 'Semua beres'}</span><button className="icon-btn" aria-label="Tutup" onClick={() => setOpen(false)}><X size={18} aria-hidden /></button></div>
          {rows.length === 0
            ? <p className="notif-empty"><CheckCircle2 size={18} /> Tidak ada yang menunggu.</p>
            : rows.map(([k, label, to]) => <Link key={k} to={to} role="menuitem"><span>{label}</span><b>{a![k]}</b></Link>)}
          {alert.length > 0 && <>
            <div className="notif-sub">Perlu perhatian</div>
            {alert.slice(0, 4).map((x) => <Link key={x.kunci} to={x.ke} role="menuitem" className={'notif-alert' + (x.penting ? ' penting' : '')}><TriangleAlert size={16} aria-hidden /><span>{x.teks}</span></Link>)}
            {alert.length > 4 && <Link to="/" role="menuitem"><span>Lihat semua di Beranda</span><b>{alert.length}</b></Link>}
          </>}
        </div>
      )}
    </div>
  );
}
