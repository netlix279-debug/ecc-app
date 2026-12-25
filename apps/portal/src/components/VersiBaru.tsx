import { useEffect, useState } from 'react';

const berkas = (html: string) => html.match(/<script[^>]+type="module"[^>]+src="([^"]*\/assets\/[^"]+)"/)?.[1];
const JEDA = 5 * 60_000;

/**
 * Tab yang dibiarkan terbuka tetap menjalankan versi lama setelah portal diperbarui. Komponen ini membandingkan berkas yang sedang
 * berjalan dengan yang ada di server, saat tab dibuka lagi dan setiap 5 menit, lalu menawarkan muat ulang.
 */
export default function VersiBaru() {
  const [ada, setAda] = useState(false);
  useEffect(() => {
    const kini = document.querySelector('script[type=module][src*="/assets/"]')?.getAttribute('src');
    if (!kini) return; // mode pengembangan
    let terakhir = 0;
    const cek = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - terakhir < 30_000) return;
      terakhir = Date.now();
      try { const baru = berkas(await (await fetch('/index.html', { cache: 'no-store' })).text()); if (baru && baru !== kini) setAda(true); } catch { /* sedang offline */ }
    };
    const t = setInterval(cek, JEDA);
    document.addEventListener('visibilitychange', cek);
    cek();
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', cek); };
  }, []);
  if (!ada) return null;
  return <div className="versi-baru" role="status"><span>Portal sudah diperbarui. Muat ulang untuk memakai versi terbaru.</span><button onClick={() => window.location.reload()}>Muat ulang</button></div>;
}
