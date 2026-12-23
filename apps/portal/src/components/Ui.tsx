import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';

type Kind = 'ok' | 'error';
interface Toast { id: number; kind: Kind; text: string }
interface AskOpts { title: string; message?: ReactNode; label?: string; required?: boolean; confirmLabel: string; danger?: boolean; input?: boolean; secret?: boolean; minLength?: number }
interface Ctx {
  toast: (text: string, kind?: Kind) => void;
  /** Dialog konfirmasi. Mengembalikan true bila dikonfirmasi. */
  confirm: (o: Omit<AskOpts, 'input'>) => Promise<boolean>;
  /** Dialog dengan isian teks (alasan, password). Mengembalikan teks, atau null bila dibatalkan. */
  ask: (o: Omit<AskOpts, 'input'>) => Promise<string | null>;
}
const UiCtx = createContext<Ctx | null>(null);
let current: Ctx | null = null;
/** Akses tanpa hook, untuk handler di mana saja (mis. `await ui.confirm(...)`). */
export const ui: Ctx = {
  toast: (t, k) => current?.toast(t, k),
  confirm: async (o) => (current ? current.confirm(o) : window.confirm(o.title)),
  ask: async (o) => (current ? current.ask(o) : window.prompt(o.title)),
};
export const useUi = () => { const c = useContext(UiCtx); if (!c) throw new Error('UiProvider belum dipasang'); return c; };

/** Tombol silang di pojok kanan atas popup. Diletakkan terakhir di DOM supaya fokus awal tetap ke isi atau tombol utama. */
export const TutupX = ({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) => (
  <button type="button" className="icon-btn modal-x" aria-label="Tutup" title="Tutup" disabled={disabled} onClick={onClick}><X size={20} aria-hidden /></button>
);

function Dialog({ o, onDone }: { o: AskOpts; onDone: (v: string | null) => void }) {
  const [v, setV] = useState('');
  const [err, setErr] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>(o.input ? 'textarea, input' : o.danger ? 'button' : 'button.primary')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onDone(null); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, []);
  const ok = () => {
    const t = v.trim();
    if (o.input && o.required && !t) { setErr('Wajib diisi'); return; }
    if (o.input && o.minLength && t.length < o.minLength) { setErr(`Minimal ${o.minLength} karakter`); return; }
    onDone(o.input ? t : '');
  };
  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onDone(null)}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-t" ref={ref}>
        <h2 id="dlg-t">{o.title}</h2>
        {o.message && <div className="modal-isi">{o.message}</div>}
        {o.input && (
          <div className={'field' + (err ? ' has-error' : '')}>
            <label htmlFor="dlg-i">{o.label ?? 'Keterangan'}</label>
            {o.secret
              ? <input id="dlg-i" type="password" autoComplete="new-password" value={v} onChange={(e) => { setV(e.target.value); setErr(''); }} aria-invalid={!!err} onKeyDown={(e) => e.key === 'Enter' && ok()} />
              : <textarea id="dlg-i" rows={3} value={v} onChange={(e) => { setV(e.target.value); setErr(''); }} aria-invalid={!!err} />}
            {err && <small className="field-error" role="alert">{err}</small>}
          </div>
        )}
        <div className="actions end">
          <button onClick={() => onDone(null)}>Batal</button>
          <button className={o.danger ? 'danger solid' : 'primary'} onClick={ok}>{o.confirmLabel}</button>
        </div>
        <TutupX onClick={() => onDone(null)} />
      </div>
    </div>
  );
}

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dlg, setDlg] = useState<{ o: AskOpts; res: (v: string | null) => void } | null>(null);
  const seq = useRef(0);
  const toast = useCallback((text: string, kind: Kind = 'ok') => {
    const id = ++seq.current;
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 4000);
  }, []);
  const open = useCallback((o: AskOpts) => new Promise<string | null>((res) => setDlg({ o, res })), []);
  const ctx: Ctx = {
    toast,
    confirm: async (o) => (await open({ ...o, input: false })) !== null,
    ask: (o) => open({ ...o, input: true }),
  };
  current = ctx;
  return (
    <UiCtx.Provider value={ctx}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={'toast ' + t.kind} role={t.kind === 'error' ? 'alert' : 'status'}>
            {t.kind === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}<span>{t.text}</span>
            <button className="icon-btn" aria-label="Tutup" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}><X size={16} /></button>
          </div>
        ))}
      </div>
      {dlg && <Dialog o={dlg.o} onDone={(v) => { dlg.res(v); setDlg(null); }} />}
    </UiCtx.Provider>
  );
}

/** Panel detail dari sisi kanan (layar penuh di HP). Selalu terlihat di mana pun baris diklik. `isian`: berisi formulir, jadi klik di luar panel atau Esc tidak menutupnya. Tombol Tutup selalu ada di atas, jadi isinya tidak perlu membuat sendiri. */
export function Drawer({ onClose, isian, children }: { onClose: () => void; isian?: boolean; children: ReactNode }) {
  useEffect(() => {
    // Esc saat popup terbuka hanya menutup popupnya
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !isian && !document.querySelector('.modal')) onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, []);
  return (
    <div className="drawer-scrim" onMouseDown={(e) => e.target === e.currentTarget && !isian && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true">
        <div className="drawer-atas"><button type="button" onClick={onClose}><X size={18} aria-hidden />Tutup</button></div>
        {children}
      </aside>
    </div>
  );
}
