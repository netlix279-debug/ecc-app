import { Bell, CheckCircle2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { ANTREAN_ITEMS, totalAntrean, useAntrean } from './antrean';

/** Lonceng di kanan atas, di samping profil: jumlah semua pekerjaan yang menunggu, dengan rincian dan tautan ke tiap halaman. */
export default function NotifBell() {
  const a = useAntrean();
  const { hasRole } = useAuth();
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
  if (!hasRole('SA', 'Admin', 'Staff', 'Guru')) return null;
  const total = totalAntrean(a);
  const rows = a ? ANTREAN_ITEMS.filter(([k]) => a[k] > 0) : [];
  return (
    <div className="notif" data-tur="notif" ref={ref}>
      <button className={'icon-btn bell' + (total > 0 ? ' has' : '')} onClick={() => setOpen(!open)} aria-haspopup="true" aria-expanded={open} aria-label={total > 0 ? `Notifikasi: ${total} pekerjaan menunggu` : 'Notifikasi: tidak ada yang menunggu'}>
        <Bell size={20} />
        {total > 0 && <span className="bell-badge">{total > 99 ? '99+' : total}</span>}
      </button>
      {open && (
        <div className="notif-pop" role="menu">
          <div className="notif-head"><strong>Perlu tindakan</strong><span className="muted">{total > 0 ? `${total} menunggu` : 'Semua beres'}</span><button className="icon-btn" aria-label="Tutup" onClick={() => setOpen(false)}><X size={18} aria-hidden /></button></div>
          {rows.length === 0
            ? <p className="notif-empty"><CheckCircle2 size={18} /> Tidak ada yang menunggu.</p>
            : rows.map(([k, label, to]) => <Link key={k} to={to} role="menuitem"><span>{label}</span><b>{a![k]}</b></Link>)}
        </div>
      )}
    </div>
  );
}
