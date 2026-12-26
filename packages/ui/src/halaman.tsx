import { createElement, lazy, useState, type ComponentType } from 'react';

type Isi<P> = { default: ComponentType<P> };
export type Halaman<P> = ComponentType<P> & { /** mulai mengunduh tanpa menampilkan */ muat: () => Promise<void> };

const KUNCI = 'ecc.halaman.muat-ulang';
const JEDA_MS = 30_000;

/** true bila halaman boleh dimuat ulang sendiri: sedang online dan belum baru saja dilakukan, supaya tidak berulang terus. */
function bolehMuatUlang() {
  if (!navigator.onLine) return false;
  try {
    if (Date.now() - Number(sessionStorage.getItem(KUNCI) ?? 0) < JEDA_MS) return false;
    sessionStorage.setItem(KUNCI, String(Date.now()));
    return true;
  } catch { return false; }
}

function GagalMuat() {
  return (
    <div role="alert">
      <p className="error">Halaman ini belum bisa dibuka. Periksa koneksi internet, lalu muat ulang.</p>
      <button onClick={() => window.location.reload()}>Muat ulang</button>
    </div>
  );
}

/**
 * Halaman yang kodenya diunduh saat dibuka, supaya pembukaan pertama ringan.
 * Setelah rilis baru, berkas versi lama sudah tidak ada di server. Tab yang masih memakai versi lama lalu memuat ulang sendiri, dan karena
 * alamatnya sudah berganti, halaman yang dituju langsung terbuka dengan versi terbaru.
 */
export function halaman<P extends object>(ambil: () => Promise<Isi<P>>): Halaman<P> {
  let siap: ComponentType<P> | null = null;
  const unduh = () => ambil().then((m) => { siap = m.default; return m; });
  const Malas = lazy(() => unduh().catch((): Isi<P> | Promise<Isi<P>> => {
    if (!bolehMuatUlang()) return { default: GagalMuat };
    window.location.reload();
    return new Promise(() => {});
  })) as ComponentType<P>;
  // yang sudah terunduh langsung digambar; lewat Suspense, React menahan tampilannya sampai 0,3 detik
  function Halaman(props: P) {
    const [Isi] = useState(() => siap ?? Malas);
    return createElement(Isi, props);
  }
  return Object.assign(Halaman, { muat: () => unduh().then(() => {}, () => {}) });
}

/** Mengunduh halaman lain satu per satu saat browser menganggur, supaya pindah menu langsung terbuka. Tidak dilakukan bila pengguna menghemat data. */
export function siapkanHalaman(daftar: { muat: () => Promise<void> }[]): () => void {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return () => {};
  let hidup = true;
  const t = setTimeout(async () => {
    for (const h of daftar) { if (!hidup) return; await h.muat(); }
  }, 3000);
  return () => { hidup = false; clearTimeout(t); };
}
