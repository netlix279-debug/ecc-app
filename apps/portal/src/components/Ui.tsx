import { ApiError } from '../api';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';

type Kind = 'ok' | 'error';
interface Toast { id: number; kind: Kind; text: string }
interface AskOpts { title: string; message?: ReactNode; label?: string; required?: boolean; confirmLabel: string; batalLabel?: string; danger?: boolean; input?: boolean; secret?: boolean; minLength?: number; /** isian awal */ awal?: string; maxLength?: number; /** popup lebih lebar untuk isi yang panjang */ lebar?: boolean }
interface Ctx {
  toast: (text: string, kind?: Kind) => void;
  /** Dialog konfirmasi. Mengembalikan true bila dikonfirmasi. */
  confirm: (o: Omit<AskOpts, 'input'>) => Promise<boolean>;
  /** Dialog dengan isian teks (alasan, password). Mengembalikan teks, atau null bila dibatalkan. */
  ask: (o: Omit<AskOpts, 'input'>) => Promise<string | null>;
}
const UiCtx = createContext<Ctx | null>(null);
let current: Ctx | null = null;

/** Mengirim perubahan yang mungkin perlu ditegaskan dulu. Bila server menjawab dengan peringatan di `field`, pengguna ditanya, lalu dikirim lagi dengan `ya`. false = tidak jadi. */
export async function kirimDenganPeringatan(field: string, o: { title: string; confirmLabel: string }, kirim: (ya: boolean) => Promise<unknown>): Promise<boolean> {
  try { await kirim(false); return true; } catch (e) {
    const pesan = e instanceof ApiError ? e.fields[field] : undefined;
    if (!pesan) throw e;
    if (!(await ui.confirm({ ...o, message: pesan, danger: true }))) return false;
    await kirim(true); return true;
  }
}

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
  const [v, setV] = useState(o.awal ?? '');
  const [err, setErr] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>(o.input ? 'textarea, input' : o.danger ? 'button' : 'button.primary')?.focus({ preventScroll: true }); // isi yang panjang dibaca dari atas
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
  // di akhir body, supaya tampil di atas popup lain yang sedang terbuka
  return createPortal(
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onDone(null)}>
      <div className={'modal modal-tanya' + (o.lebar ? ' lebar' : '')} role="dialog" aria-modal="true" aria-labelledby="dlg-t" ref={ref}>
        <h2 id="dlg-t">{o.title}</h2>
        {o.message && <div className="modal-isi">{o.message}</div>}
        {o.input && (
          <div className={'field' + (err ? ' has-error' : '')}>
            <label htmlFor="dlg-i">{o.label ?? 'Keterangan'}</label>
            {o.secret
              ? <input id="dlg-i" type="password" autoComplete="new-password" value={v} onChange={(e) => { setV(e.target.value); setErr(''); }} aria-invalid={!!err} onKeyDown={(e) => e.key === 'Enter' && ok()} />
              : <textarea id="dlg-i" rows={3} maxLength={o.maxLength} value={v} onChange={(e) => { setV(e.target.value); setErr(''); }} aria-invalid={!!err} />}
            {err && <small className="field-error" role="alert">{err}</small>}
          </div>
        )}
        <div className="actions end">
          <button onClick={() => onDone(null)}>{o.batalLabel ?? 'Batal'}</button>
          <button className={o.danger ? 'danger solid' : 'primary'} onClick={ok}>{o.confirmLabel}</button>
        </div>
        <TutupX onClick={() => onDone(null)} />
      </div>
    </div>, document.body);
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
  useEffect(() => { document.addEventListener('keydown', putarTab); return () => document.removeEventListener('keydown', putarTab); }, []);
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

const BISA_FOKUS = 'a[href], button, input, select, textarea, summary, [tabindex="0"]';
/** Tab berputar di dalam dialog paling atas (panel atau popup mana pun), tidak pindah ke halaman di belakangnya. */
function putarTab(e: KeyboardEvent) {
  if (e.key !== 'Tab' || e.defaultPrevented) return;
  const dlg = [...document.querySelectorAll<HTMLElement>('[role=dialog]')].at(-1);
  if (!dlg) return;
  const ada = [...dlg.querySelectorAll<HTMLElement>(BISA_FOKUS)].filter((x) => !x.matches(':disabled, [tabindex="-1"]') && x.getClientRects().length > 0);
  // satu kelompok radio hanya satu perhentian Tab: yang sedang fokus, yang terpilih, atau yang pertama
  const wakil = (r: HTMLInputElement) => { const g = ada.filter((x): x is HTMLInputElement => x instanceof HTMLInputElement && x.type === 'radio' && x.name === r.name && x.form === r.form); return g.find((x) => x === document.activeElement) ?? g.find((x) => x.checked) ?? g[0]; };
  const isi = ada.filter((x) => !(x instanceof HTMLInputElement && x.type === 'radio' && x.name) || wakil(x) === x);
  const i = isi.indexOf(document.activeElement as HTMLElement);
  const diDalam = dlg.contains(document.activeElement);
  if (!diDalam || (e.shiftKey ? i <= 0 : i === isi.length - 1)) { e.preventDefault(); (isi.at(e.shiftKey ? -1 : 0) ?? dlg).focus(); }
}

/** Panel detail dari sisi kanan (layar penuh di HP). Selalu terlihat di mana pun baris diklik. `isian`: berisi formulir, jadi klik di luar panel atau Esc tidak menutupnya. Tombol Tutup selalu ada di atas, jadi isinya tidak perlu membuat sendiri. */
export function Drawer({ onClose, isian, children }: { onClose: () => void; isian?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // dibaca saat render, sebelum isian ber-autoFocus mengambil fokus
  const [asal] = useState(() => { const el = document.activeElement as HTMLElement | null; return { el, teks: el?.matches('button') ? el.textContent : null }; });
  useEffect(() => {
    const el = ref.current!;
    if (!el.contains(document.activeElement)) el.focus();
    // nama panel untuk pembaca layar mengikuti judul di dalamnya, yang bisa baru tampil setelah datanya dimuat
    const namai = () => { const t = el.querySelector('h2, h3')?.textContent; el.setAttribute('aria-label', t || 'Rincian'); };
    namai();
    const mo = new MutationObserver(namai); mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      mo.disconnect();
      // tombol pembuka bisa dibuat ulang oleh halamannya, jadi dicari lagi lewat tulisannya
      const main = document.querySelector<HTMLElement>('main.page');
      const balik = asal.el?.isConnected && asal.el !== document.body ? asal.el : asal.teks ? [...(main?.querySelectorAll('button') ?? [])].find((b) => b.textContent === asal.teks) : null;
      (balik ?? main)?.focus();
    };
  }, []);
  useEffect(() => {
    // Esc saat popup terbuka hanya menutup popupnya
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !isian && !document.querySelector('.modal')) onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, []);
  return (
    <div className="drawer-scrim" onMouseDown={(e) => e.target === e.currentTarget && !isian && onClose()}>
      <div className="drawer" role="dialog" aria-modal="true" aria-label="Rincian" tabIndex={-1} ref={ref}>
        <div className="drawer-atas"><button type="button" onClick={onClose}><X size={18} aria-hidden />Tutup</button></div>
        {children}
      </div>
    </div>
  );
}
