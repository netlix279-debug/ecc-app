import { useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Eye, EyeOff, GraduationCap, type LucideIcon } from 'lucide-react';

/** Input dengan ikon di kiri dan (opsional) tombol tampil/sembunyi. id, name, aria-* dari Field diteruskan ke <input>. */
export function IconInput({ icon: Icon, reveal, ...props }: { icon: LucideIcon; reveal?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="ic-input">
      <Icon size={18} aria-hidden />
      <input {...props} type={reveal ? (show ? 'text' : 'password') : props.type} />
      {reveal && (
        <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? 'Sembunyikan password' : 'Tampilkan password'} aria-pressed={show}>
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      )}
    </div>
  );
}

/** Tata letak halaman masuk: panel brand di kiri (hanya layar lebar), formulir (children) di kanan. */
export default function AuthSplit({ brand, headline, lead, points, footLeft, footMain, children }: {
  brand: string; headline: string; lead: string; points: [LucideIcon, string][]; footLeft?: string; footMain?: ReactNode; children: ReactNode;
}) {
  return (
    <div className="login-split">
      <aside className="login-brand">
        <div className="lb-top"><span className="logo lg"><GraduationCap size={22} /></span><strong>{brand}</strong></div>
        <div className="lb-body">
          <p className="lb-judul">{headline}</p>
          <p>{lead}</p>
          <div className="lb-preview" aria-hidden="true">
            <div className="lbp-bar"><i /><i /><i /></div>
            <div className="lbp-stats"><div><small>Tagihan</small><b>Lunas</b></div><div><small>Raport</small><b>Terbit</b></div><div><small>Kehadiran</small><b>96%</b></div></div>
            <div className="lbp-chart">{[38, 52, 44, 66, 58, 78, 70].map((h, i) => <span key={i} style={{ height: h + '%' }} />)}</div>
          </div>
          <ul className="lb-points">{points.map(([Icon, t]) => <li key={t}><Icon size={18} />{t}</li>)}</ul>
        </div>
        {footLeft && <small className="lb-foot">{footLeft}</small>}
      </aside>
      <main className="login-main">
        <div className="lm-brand-mobile"><span className="logo lg"><GraduationCap size={22} /></span><strong>{brand}</strong></div>
        {children}
        {footMain && <small className="lm-foot">{footMain}</small>}
      </main>
    </div>
  );
}
