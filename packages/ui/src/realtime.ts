import { useEffect, useRef } from 'react';

/** `topik` = jenis data yang berubah ('semua' = muat ulang semuanya). `lain` = ada perubahan dari orang lain, bukan dari akun ini sendiri. `luas` = banyak pengguna dikabari bersamaan. */
export interface Kabar { kursor: string; topik: string[]; lain: boolean; luas?: boolean }
type Pendengar = (k: Kabar) => void;
const pendengar = new Set<Pendengar>();
const BATAS_MS = 40_000;
/** Kabar untuk banyak pengguna dimuat ulang pada saat yang acak dalam rentang ini, supaya server tidak menerima semuanya sekaligus. */
const SEBAR_MS = 5_000;

/** Menunggu kabar perubahan dari server selama halaman terbuka. Mengembalikan fungsi untuk berhenti. Putus koneksi: mencoba lagi dengan jeda yang makin panjang. */
export function mulaiRealtime(ambil: (path: string, signal: AbortSignal) => Promise<Kabar>): () => void {
  let hidup = true;
  let permintaan: AbortController | null = null;
  let bangun: (() => void) | null = null;
  const jeda = (ms: number) => new Promise<void>((ok) => { const t = setTimeout(ok, ms); bangun = () => { clearTimeout(t); ok(); }; });
  const online = () => bangun?.();
  window.addEventListener('online', online);
  (async () => {
    let kursor = '', gagal = 0;
    while (hidup) {
      const ac = permintaan = new AbortController();
      const batas = setTimeout(() => ac.abort(), BATAS_MS);
      const awal = Date.now();
      try {
        const k = await ambil(`/realtime${kursor ? `?sejak=${encodeURIComponent(kursor)}` : ''}`, ac.signal);
        if (!hidup) break;
        gagal = 0;
        const pertama = !kursor;
        kursor = k.kursor;
        if (k.topik.length) {
          if (k.luas) await jeda(Math.random() * SEBAR_MS);
          if (hidup) for (const f of [...pendengar]) f(k);
        } else if (!pertama && Date.now() - awal < 1000) await jeda(2000);
      } catch {
        if (hidup) await jeda(Math.min(60_000, 1000 * 2 ** ++gagal));
      } finally { clearTimeout(batas); }
    }
  })();
  return () => { hidup = false; window.removeEventListener('online', online); permintaan?.abort(); bangun?.(); };
}

/** Menjalankan `fn` setiap kali salah satu `topik` berubah di server. */
export function useRealtime(topik: readonly string[], fn: (k: Kabar) => void) {
  const terbaru = useRef({ topik, fn });
  terbaru.current = { topik, fn };
  useEffect(() => {
    const f: Pendengar = (k) => { const t = terbaru.current; if (k.topik.some((x) => x === 'semua' || t.topik.includes(x))) t.fn(k); };
    pendengar.add(f);
    return () => { pendengar.delete(f); };
  }, []);
}

/** Satu pembaruan sesi pada satu waktu untuk semua tab: token lama yang dipakai dua kali dianggap pencurian dan mengakhiri semua sesi. */
export const satuPerSatu = <T>(fn: () => Promise<T>): Promise<T> =>
  (navigator.locks ? navigator.locks.request('ecc-refresh', fn) as Promise<T> : fn());
