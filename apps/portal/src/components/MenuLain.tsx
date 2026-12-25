import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Tombol "Lainnya" di samping tombol utama halaman. Isinya tombol yang jarang dipakai, supaya tiap halaman hanya punya satu tombol utama. */
export default function MenuLain({ children }: { children: ReactNode }) {
  const [buka, setBuka] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!buka) return;
    const luar = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setBuka(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setBuka(false); ref.current?.querySelector('button')?.focus(); } };
    document.addEventListener('mousedown', luar); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', luar); document.removeEventListener('keydown', esc); };
  }, [buka]);
  return (
    <div className="menu-lain" ref={ref}>
      <button type="button" aria-expanded={buka} onClick={() => setBuka(!buka)}>Lainnya <ChevronDown size={16} aria-hidden /></button>
      {/* tetap terpasang saat tertutup, supaya unduhan yang sedang disiapkan tidak terputus */}
      <div className="menu" hidden={!buka} onClick={() => setBuka(false)}>{children}</div>
    </div>
  );
}
