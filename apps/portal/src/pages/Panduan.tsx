import { BookOpenText, ExternalLink, Info } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Role } from '@ecc/shared';
import { useAuth } from '../auth';
import { visibleMenu } from '../menu';
import { PANDUAN, PANDUAN_UMUM } from '../panduan';

/** Alamat panduan untuk sebuah halaman: /siswa -> /panduan/siswa, / -> /panduan/dashboard. */
export const alamatPanduan = (to: string) => `/panduan/${to === '/' ? 'dashboard' : to.slice(1)}`;

/** User manual per modul. Hanya modul dan langkah yang sesuai peran pengguna yang ditampilkan. */
export default function PanduanPage() {
  const auth = useAuth();
  const { modul } = useParams();
  const isi = useRef<HTMLElement>(null);
  const untukSaya = (r?: Role[]) => !r || auth.hasRole(...r);
  const menu = visibleMenu(auth).map((s) => ({ ...s, items: s.items.filter((i) => PANDUAN[i.to]) })).filter((s) => s.items.length > 0);
  const item = menu.flatMap((s) => s.items).find((i) => alamatPanduan(i.to) === `/panduan/${modul}`);
  const p = item ? PANDUAN[item.to]! : PANDUAN_UMUM;
  const alamat = item ? alamatPanduan(item.to) : '/panduan';
  const catatan = (p.catatan ?? []).filter((c) => untukSaya(c.untuk));
  // di HP daftar modul ada di atas isi; setelah memilih modul, langsung ke isinya
  useEffect(() => { if (modul && window.matchMedia('(max-width: 800px)').matches) isi.current?.scrollIntoView({ block: 'start' }); else window.scrollTo({ top: 0 }); }, [modul]);

  return (
    <div className="pand">
      <nav className="pand-nav panel" aria-label="Daftar panduan">
        <Link to="/panduan" className={item ? '' : 'aktif'} aria-current={item ? undefined : 'page'}><BookOpenText size={17} />Dasar penggunaan</Link>
        {menu.map((s) => (
          <div key={s.segment}>
            <h3>{s.segment}</h3>
            {s.items.map((i) => <Link key={i.to} to={alamatPanduan(i.to)} className={i === item ? 'aktif' : ''} aria-current={i === item ? 'page' : undefined}><i.icon size={17} />{i.label}</Link>)}
          </div>
        ))}
      </nav>
      <article className="panel pand-isi" ref={isi} key={alamat}>
        <header>
          <div><h2>{item ? item.label : 'Dasar penggunaan'}</h2><p className="muted">{p.ringkas}</p></div>
          {item && <Link className="btn-buka" to={item.to}>Buka halaman <ExternalLink size={15} aria-hidden /></Link>}
        </header>
        {p.bagian.filter((b) => untukSaya(b.untuk)).map((b) => (
          <section key={b.judul}>
            <h3>{b.judul}</h3>
            {b.langkah.length > 1 ? <ol>{b.langkah.map((l) => <li key={l}>{l}</li>)}</ol> : <p>{b.langkah[0]}</p>}
          </section>
        ))}
        {catatan.length > 0 && <aside><Info size={18} aria-hidden /><div>{catatan.map((c) => <p key={c.teks}>{c.teks}</p>)}</div></aside>}
      </article>
    </div>
  );
}
