import { LogOut, Signpost, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ROLE_LABEL } from '@ecc/shared';
import { useAuth } from '../auth';
import { bolehTinggal } from '../jaga';

export default function UserMenu({ onTur }: { onTur: () => void }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  if (!user) return null;
  const initials = user.name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  return (
    <div className="usermenu" data-tur="profil" ref={ref}>
      <button className="avatar" aria-haspopup="menu" aria-expanded={open} aria-label="Menu profil" onClick={() => setOpen((o) => !o)}>
        {initials}
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-id">
            <strong>{user.name}</strong>
            <span>{user.email}</span>
            <span className="badges">{user.roles.map((r) => <span className="badge" key={r}>{ROLE_LABEL[r]}</span>)}</span>
          </div>
          <Link to="/profile" role="menuitem" onClick={() => setOpen(false)}><UserRound size={16} />Profil saya</Link>
          <button role="menuitem" onClick={() => { setOpen(false); onTur(); }}><Signpost size={16} />Lihat tur singkat</button>
          <button role="menuitem" onClick={async () => { if (await bolehTinggal()) logout(); }}><LogOut size={16} />Keluar</button>
        </div>
      )}
    </div>
  );
}
