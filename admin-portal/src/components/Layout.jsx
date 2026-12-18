import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { ChevronDown, GraduationCap, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { MENU } from '../menu.js';
import UserMenu from './UserMenu.jsx';

export default function Layout() {
  const { can } = useAuth();
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('sidebar') === '1'; } catch { return false; }
  });
  const [closed, setClosed] = useState({}); // segment yang sedang dilipat

  const toggleSidebar = () => setCollapsed((c) => {
    try { localStorage.setItem('sidebar', c ? '0' : '1'); } catch { /* abaikan */ }
    return !c;
  });

  const segments = MENU.map((s) => ({ ...s, items: s.items.filter((i) => can(i.perm)) })).filter((s) => s.items.length);

  return (
    <div className={'shell' + (collapsed ? ' collapsed' : '')}>
      <aside className="sidebar">
        <div className="brand">
          <span className="logo"><GraduationCap size={22} /></span>
          <strong className="label">ECC Admin<small>Manajemen Sekolah</small></strong>
        </div>
        <nav aria-label="Menu utama">
          {segments.map((s) => {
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
                  <NavLink key={i.to} to={i.to} end={i.to === '/'} className="nav-link" title={i.label}>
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
          <button className="icon-btn collapse-btn" onClick={toggleSidebar} aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}>
            {collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
          </button>
          <UserMenu />
        </header>
        <main className="page"><Outlet /></main>
      </div>
    </div>
  );
}
