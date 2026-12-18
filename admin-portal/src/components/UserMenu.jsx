import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LogOut, UserRound } from 'lucide-react';
import { useAuth } from '../auth.jsx';

export default function UserMenu({ profilePath = '/profile' }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const onDown = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const initials = user.name.split(' ').filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  return (
    <div className="usermenu" ref={ref}>
      <button className="avatar" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label="Menu profil">
        {user.avatar_url ? <img src={user.avatar_url} alt="" /> : initials}
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-id">
            <strong>{user.name}</strong>
            <span>{user.email}</span>
            <span className="badge">{user.role}</span>
          </div>
          <Link to={profilePath} role="menuitem" onClick={() => setOpen(false)}><UserRound size={16} />Profil saya</Link>
          <button role="menuitem" onClick={logout}><LogOut size={16} />Keluar</button>
        </div>
      )}
    </div>
  );
}
