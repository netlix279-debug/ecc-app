import { Search, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';

export interface HasilCari { id: string; judul: string; sub?: string; ke: string }
export interface KelompokCari { label: string; items: HasilCari[] }

/**
 * Pencarian di bagian atas halaman. `halaman` = hasil lokal (menu) yang langsung tampil, `cari` = hasil dari API (ditunda 300 ms).
 * Desktop: kolom di navbar (Ctrl+K). HP: ikon yang membuka kolom selebar layar.
 */
export default function CariGlobal({ placeholder, halaman, cari, onPilih }: {
  placeholder: string; halaman: (q: string) => KelompokCari[]; cari: (q: string) => Promise<KelompokCari[]>; onPilih: (h: HasilCari) => void;
}) {
  const id = useId();
  const [q, setQ] = useState('');
  const [buka, setBuka] = useState(false); // daftar hasil terlihat
  const [layar, setLayar] = useState(false); // kolom terbuka di HP
  const [data, setData] = useState<{ q: string; kelompok: KelompokCari[]; error: string } | null>(null);
  const [aktif, setAktif] = useState(-1);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const cariRef = useRef(cari); cariRef.current = cari;
  const teks = q.trim();
  const cukup = teks.length >= 2;

  useEffect(() => {
    if (!cukup) { setData(null); return; }
    let hidup = true;
    const t = setTimeout(() => {
      cariRef.current(teks).then((kelompok) => hidup && setData({ q: teks, kelompok, error: '' }))
        .catch((e) => hidup && setData({ q: teks, kelompok: [], error: e instanceof Error ? e.message : 'Pencarian gagal.' }));
    }, 300);
    return () => { hidup = false; clearTimeout(t); };
  }, [teks, cukup]);
  useEffect(() => setAktif(-1), [teks]);

  const tutup = () => { setBuka(false); setLayar(false); };
  useEffect(() => {
    const klik = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) tutup(); };
    const tombol = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setLayar(true); setBuka(true); requestAnimationFrame(() => input.current?.focus()); }
    };
    document.addEventListener('mousedown', klik); document.addEventListener('keydown', tombol);
    return () => { document.removeEventListener('mousedown', klik); document.removeEventListener('keydown', tombol); };
  }, []);

  const kelompok = useMemo(() => (cukup ? [...halaman(teks), ...(data?.kelompok ?? [])].filter((k) => k.items.length > 0) : []), [cukup, teks, data, halaman]);
  const rata = kelompok.flatMap((k) => k.items);
  const memuat = cukup && data?.q !== teks;
  const pilih = (h: HasilCari) => { setQ(''); tutup(); input.current?.blur(); onPilih(h); };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { if (q) setQ(''); else { tutup(); input.current?.blur(); } return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); setBuka(true);
      if (rata.length) setAktif((i) => (e.key === 'ArrowDown' ? (i + 1) % rata.length : (i <= 0 ? rata.length : i) - 1));
    }
    if (e.key === 'Enter') { e.preventDefault(); const h = rata[aktif] ?? (memuat ? undefined : rata[0]); if (h) pilih(h); }
  };
  useEffect(() => { if (aktif >= 0) document.getElementById(`${id}-${aktif}`)?.scrollIntoView({ block: 'nearest' }); }, [aktif, id]);

  let n = -1;
  const tampil = buka && cukup;
  return (
    <div className={'cari' + (layar ? ' layar' : '')} ref={root}>
      <button type="button" className="icon-btn cari-btn" aria-label="Cari" onClick={() => { setLayar(true); setBuka(true); requestAnimationFrame(() => input.current?.focus()); }}><Search size={20} /></button>
      <div className="cari-box">
        <Search size={16} aria-hidden />
        <input ref={input} type="search" value={q} placeholder={placeholder} aria-label={placeholder} maxLength={100} autoComplete="off"
          role="combobox" aria-expanded={tampil} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={aktif >= 0 ? `${id}-${aktif}` : undefined}
          onChange={(e) => { setQ(e.target.value); setBuka(true); }} onFocus={() => setBuka(true)} onKeyDown={onKey} />
        <button type="button" className="icon-btn cari-tutup" aria-label="Tutup pencarian" onClick={() => { setQ(''); tutup(); }}><X size={18} /></button>
      </div>
      {tampil && (
        <div className="cari-pop" tabIndex={-1}>
          <div id={`${id}-list`} role="listbox" aria-label="Hasil pencarian">
            {kelompok.map((k) => (
              <div key={k.label} role="group" aria-label={k.label}>
                <div className="cari-label" aria-hidden>{k.label}</div>
                {k.items.map((h) => { n += 1; const i = n; return (
                  <div key={h.id} id={`${id}-${i}`} role="option" aria-selected={i === aktif} className={'cari-item' + (i === aktif ? ' aktif' : '')} onMouseEnter={() => setAktif(i)} onClick={() => pilih(h)}>
                    <span>{h.judul}</span>{h.sub && <small>{h.sub}</small>}
                  </div>
                ); })}
              </div>
            ))}
          </div>
          <p className="cari-info" role="status">{memuat ? 'Mencari…' : data?.error ? data.error : rata.length === 0 ? `Tidak ada hasil untuk “${teks}”.` : ''}</p>
        </div>
      )}
    </div>
  );
}
