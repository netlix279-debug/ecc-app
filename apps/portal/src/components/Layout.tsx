import { ChevronDown, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { titleFor, visibleMenu } from '../menu';
import UserMenu from './UserMenu';

const KEY = 'ecc.sidebar.collapsed';

function initialCollapsed() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved !== null) return saved === '1';
  } catch { /* penyimpanan tidak tersedia */ }
  return window.innerWidth < 900;
}

export default function Layout() {
  const auth = useAuth();
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const segments = visibleMenu(auth);

  const toggleSidebar = () => setCollapsed((c) => {
    try { localStorage.setItem(KEY, c ? '0' : '1'); } catch { /* abaikan */ }
    return !c;
  });

  return (
    <div className={'shell' + (collapsed ? ' collapsed' : '')}>
      <aside className="sidebar">
        <div className="brand">
          <span className="logo">E</span>
          <strong className="label">ECC Portal</strong>
        </div>
        <nav aria-label="Menu utama">
          {segments.map((s) => {
            // saat sidebar dicollapse, semua item tetap terlihat sebagai ikon
            const open = collapsed || !closed[s.segment];
            return (
              <div className="seg" key={s.segment}>
                <button
                  className="seg-head"
                  disabled={collapsed}
                  aria-expanded={open}
                  onClick={() => setClosed((c) => ({ ...c, [s.segment]: !c[s.segment] }))}
                >
                  <span className="label">{s.segment}</span>
                  <ChevronDown size={14} className={'chev' + (open ? '' : ' rot')} />
                </button>
                {open && s.items.map((i) => (
                  <NavLink key={i.to} to={i.to} end={i.to === '/'} className="nav-link" title={collapsed ? i.label : undefined}>
                    <i.icon size={18} />
                    <span className="label">{i.label}</span>
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
      </aside>
      <div className="main">
        <header className="navbar">
          <div className="nav-left">
            <button className="icon-btn" onClick={toggleSidebar} aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}>
              {collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
            </button>
            <h1 className="page-title">{titleFor(pathname, auth)}</h1>
          </div>
          <UserMenu />
        </header>
        <main className="page"><Outlet /></main>
      </div>
    </div>
  );
}
