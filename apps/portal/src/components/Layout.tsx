import { ChevronDown, CircleHelp, Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { MENU, MENU_BANYAK, SEGMEN_TERBUKA, titleFor, visibleMenu } from '../menu';
import { alamatPanduan } from '../alamatPanduan';
import Loading from './Loading';
import UserMenu from './UserMenu';
import CariPortal from './CariPortal';
import NotifBell from './NotifBell';
import Tur, { turSelesai } from './Tur';
import { GraduationCap } from 'lucide-react';
import { AlertProvider } from './alert';
import { pasangJudulKolom } from './judulKolom';
import { AntreanProvider, jumlahMenu, totalAntrean, useAntrean } from './antrean';

const KEY = 'ecc.sidebar.collapsed';
const KEY_SEGMEN = 'ecc.menu.segmen';
/** Kelompok menu yang pernah dibuka atau ditutup sendiri oleh pengguna di perangkat ini. */
function segmenAwal(): Record<string, boolean> { try { return JSON.parse(localStorage.getItem(KEY_SEGMEN) ?? '{}') ?? {}; } catch { return {}; } }

function initialCollapsed() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved !== null) return saved === '1';
  } catch { /* penyimpanan tidak tersedia */ }
  return window.innerWidth < 900;
}

/**
 * Di layar sempit tabel ditampilkan sebagai kartu: judul kolom disalin ke atribut data-label tiap sel.
 * `<table data-kartu="Nama,No. HP,Status">` = kartu ringkas: kolom pertama jadi judul, kolom terakhir di kanan atas, di antaranya info penting.
 * Kolom lain baru tampil setelah kartunya diketuk, atau lewat tombol di sel tambahan paling akhir (hanya di layar sempit). Baris `row-click` membuka panel rincian, jadi tidak dilipat.
 */
function labelCells(root: ParentNode, mobile: boolean) {
  root.querySelectorAll('table').forEach((t) => {
    const heads = Array.from(t.querySelectorAll('thead th')).map((h) => (h.textContent ?? '').trim());
    const kartu = t.dataset.kartu?.split(',');
    const baris = Array.from(t.querySelectorAll('tbody tr')).filter((tr) => !tr.querySelector('td[colspan]'));
    // kolom uang rata kanan (CSS data-uang); kelas milik React, jadi dipakai atribut
    heads.forEach((_, i) => {
      const isi = baris.map((tr) => tr.children[i]?.textContent?.trim() ?? '').filter((x) => x && x !== '-');
      const uang = isi.length > 0 && isi.every((x) => /^-?\s?Rp\s?-?\d/.test(x));
      [t.querySelectorAll('thead th')[i], ...baris.map((tr) => tr.children[i])].forEach((c) => c?.toggleAttribute('data-uang', uang));
    });
    t.querySelectorAll('tbody tr').forEach((tr) => {
      Array.from(tr.children).forEach((td, i) => {
        if (heads[i] === undefined || td.hasAttribute('colspan')) return;
        if (td.getAttribute('data-label') !== heads[i]) td.setAttribute('data-label', heads[i]);
        if (!kartu) return;
        const k = kartu.indexOf(heads[i]);
        td.setAttribute('data-hp', k < 0 ? 'rinci' : k === 0 ? 'judul' : k === kartu.length - 1 ? 'status' : 'info');
      });
      if (!kartu || tr.classList.contains('row-click') || tr.querySelector('td[colspan]')) return;
      if (mobile && !tr.hasAttribute('data-lipat')) {
        tr.setAttribute('data-lipat', '');
        const sel = document.createElement('td'), tombol = document.createElement('button');
        sel.className = 'sel-lipat'; tombol.type = 'button'; tombol.textContent = 'Lihat rincian'; tombol.setAttribute('aria-expanded', 'false');
        sel.append(tombol); tr.append(sel);
      } else if (!mobile && tr.hasAttribute('data-lipat')) { tr.querySelector('.sel-lipat')?.remove(); tr.removeAttribute('data-lipat'); tr.removeAttribute('data-buka'); }
      if (mobile) tr.querySelector('.sel-lipat button')?.setAttribute('aria-description', tr.querySelector('[data-hp=judul]')?.textContent?.trim() ?? '');
    });
  });
}
/** Ketuk kartu ringkas = buka atau tutup rinciannya; tombol dan isian di dalamnya tetap bekerja sendiri. */
function lipat(e: MouseEvent) {
  const el = e.target as HTMLElement;
  const tr = el.closest<HTMLElement>('tr[data-lipat]');
  if (!tr || (!el.closest('.sel-lipat') && el.closest('a, button, input, select, textarea, label'))) return;
  const buka = tr.toggleAttribute('data-buka'), tombol = tr.querySelector('.sel-lipat button');
  if (tombol) { tombol.setAttribute('aria-expanded', String(buka)); tombol.textContent = buka ? 'Tutup rincian' : 'Lihat rincian'; }
}

function useMobile() {
  const q = '(max-width: 800px)';
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => { const mq = window.matchMedia(q); const f = () => setM(mq.matches); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, []);
  return m;
}

export default function Layout() { return <AntreanProvider><AlertProvider><LayoutInner /></AlertProvider></AntreanProvider>; }

function LayoutInner() {
  const auth = useAuth();
  const antrean = useAntrean();
  const { pathname, state } = useLocation();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [segmen, setSegmen] = useState(segmenAwal);
  // tombol panduan membuka panduan halaman yang sedang dibuka
  const panduan = MENU.some((s) => s.items.some((i) => i.to === pathname)) ? alamatPanduan(pathname) : '/panduan';
  const segments = visibleMenu(auth);
  const banyak = segments.reduce((n, s) => n + s.items.length, 0) > MENU_BANYAK;
  const iniHalaman = (to: string) => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(to + '/'));
  const mobile = useMobile();
  const [drawer, setDrawer] = useState(false);
  const userId = auth.user!.id;
  const [tur, setTur] = useState(() => !turSelesai(userId));
  useEffect(() => setDrawer(false), [pathname]);
  useEffect(() => {
    const el = document.querySelector<HTMLElement>('main.page'); if (!el) return;
    labelCells(el, mobile);
    const judul = pasangJudulKolom(el);
    const mo = new MutationObserver(() => { labelCells(el, mobile); judul.ukur(); });
    mo.observe(el, { childList: true, subtree: true });
    // di layar sempit tab bisa digulir ke samping; yang dipilih digeser supaya terlihat utuh
    const tab = (e: Event) => (e.target as HTMLElement).closest('[role=tab]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    document.addEventListener('click', tab);
    el.addEventListener('click', lipat);
    return () => { mo.disconnect(); judul.lepas(); document.removeEventListener('click', tab); el.removeEventListener('click', lipat); };
  }, [mobile]);
  const isCollapsed = collapsed && !mobile;
  const total = totalAntrean(antrean);
  // jumlah antrean juga di judul tab browser, agar terlihat walau tab sedang di latar belakang
  const judul = titleFor(pathname, auth);
  useEffect(() => { document.title = (total > 0 ? `(${total}) ` : '') + (judul === 'ECC Portal' ? judul : `${judul} - ECC Portal`); return () => { document.title = 'ECC Portal'; }; }, [total, judul]);

  const toggleSidebar = () => setCollapsed((c) => {
    try { localStorage.setItem(KEY, c ? '0' : '1'); } catch { /* abaikan */ }
    return !c;
  });

  return (
    <div className={'shell' + (isCollapsed ? ' collapsed' : '') + (drawer ? ' drawer-open' : '')}>
      <a className="lewati" href="#isi" onClick={(e) => { e.preventDefault(); document.getElementById('isi')?.focus(); }}>Lewati ke isi halaman</a>
      {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
      <aside className="sidebar" id="sidebar" data-tur={mobile ? undefined : 'menu'}>
        <div className="brand">
          <span className="logo"><GraduationCap size={18} /></span>
          <strong className="label">ECC Portal</strong>
          {mobile && <button className="icon-btn close-drawer" onClick={() => setDrawer(false)} aria-label="Tutup menu"><X size={20} /></button>}
        </div>
        <nav aria-label="Menu utama">
          {segments.map((s) => {
            // saat sidebar dicollapse, semua item tetap terlihat sebagai ikon
            const open = isCollapsed || (segmen[s.segment] ?? (!banyak || SEGMEN_TERBUKA.includes(s.segment) || s.items.some((i) => iniHalaman(i.to))));
            const tersembunyi = open ? 0 : s.items.reduce((n, i) => n + jumlahMenu(antrean, i.to), 0);
            return (
              <div className="seg" key={s.segment}>
                <button
                  className="seg-head"
                  disabled={isCollapsed}
                  aria-expanded={open}
                  onClick={() => setSegmen((x) => { const baru = { ...x, [s.segment]: !open }; try { localStorage.setItem(KEY_SEGMEN, JSON.stringify(baru)); } catch { /* abaikan */ } return baru; })}
                >
                  <span className="label">{s.segment}</span>
                  {tersembunyi > 0 && <span className="nav-badge" aria-label={`${tersembunyi} menunggu`}>{tersembunyi > 99 ? '99+' : tersembunyi}</span>}
                  <ChevronDown size={14} className={'chev' + (open ? '' : ' rot')} />
                </button>
                {open && s.items.map((i) => (
                  <NavLink key={i.to} to={i.to} end={i.to === '/'} className="nav-link" title={isCollapsed ? i.label : undefined}>
                    <i.icon size={18} />
                    <span className="label">{i.label}</span>
                    {(() => { const n = jumlahMenu(antrean, i.to); return n > 0 ? <span className="nav-badge" aria-label={`${n} menunggu`}>{n > 99 ? '99+' : n}</span> : null; })()}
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
            {mobile
              ? <button className="icon-btn" data-tur="menu" onClick={() => setDrawer(true)} aria-label="Buka menu" aria-controls="sidebar" aria-expanded={drawer}><Menu size={22} /></button>
              : <button className="icon-btn" onClick={toggleSidebar} aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}>{collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}</button>}
            <h1 className="page-title">{judul}</h1>
          </div>
          <CariPortal />
          <div className="nav-right"><Link className="icon-btn" data-tur="manual" to={panduan} aria-label="User manual" title="User manual"><CircleHelp size={20} /></Link><NotifBell /><UserMenu onTur={() => { setDrawer(false); setTur(true); }} /></div>
        </header>
        <main className="page" id="isi" tabIndex={-1}><Suspense fallback={<Loading />}><Outlet key={(state as { cari?: number } | null)?.cari} /></Suspense></main>
      </div>
      {tur && <Tur userId={userId} mobile={mobile} onSelesai={() => setTur(false)} />}
    </div>
  );
}
