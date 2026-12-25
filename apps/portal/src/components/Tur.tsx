import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';

const kunci = (userId: string) => `ecc.tur.${userId}`;
/** Tur tampil sekali per pengguna di tiap perangkat. Bila penyimpanan tidak tersedia, tur tidak tampil sendiri supaya tidak berulang di setiap login. */
export function turSelesai(userId: string) { try { return localStorage.getItem(kunci(userId)) === '1'; } catch { return true; } }
function tandaiSelesai(userId: string) { try { localStorage.setItem(kunci(userId), '1'); } catch { /* abaikan */ } }

/** `ke` = nilai atribut data-tur pada bagian yang ditunjuk. Bagian yang tidak ada untuk peran pengguna dilewati. */
const LANGKAH: { ke: string; judul: string; isi: string; isiHp?: string }[] = [
  { ke: 'menu', judul: 'Menu', isi: 'Semua halaman ada di sini. Klik nama kelompok, misalnya Data, untuk membuka isinya. Angka oranye adalah jumlah yang menunggu.', isiHp: 'Ketuk tombol ini untuk membuka semua halaman. Angka oranye di menu adalah jumlah yang menunggu.' },
  { ke: 'notif', judul: 'Notifikasi', isi: 'Lonceng menunjukkan pekerjaan yang menunggu Anda. Klik untuk membuka halamannya.' },
  { ke: 'manual', judul: 'User manual', isi: 'Klik tanda tanya untuk membaca panduan halaman yang sedang dibuka.' },
  { ke: 'profil', judul: 'Profil', isi: 'Ganti password atau keluar lewat sini. Tur ini juga bisa diulang dari menu profil.' },
];
const cari = (ke: string) => document.querySelector<HTMLElement>(`[data-tur="${ke}"]`);
const JARAK = 12;

/** Tur sangat singkat: menyorot satu bagian layar per langkah dengan penjelasan satu sampai dua kalimat. */
export default function Tur({ userId, mobile, onSelesai }: { userId: string; mobile: boolean; onSelesai: () => void }) {
  const [langkah, setLangkah] = useState<typeof LANGKAH>([]);
  // dihitung setelah halaman terpasang; saat login pertama kerangka halaman dan tur dibuat bersamaan
  useLayoutEffect(() => setLangkah(LANGKAH.filter((x) => cari(x.ke))), []);
  const [i, setI] = useState(0);
  const [kotak, setKotak] = useState<DOMRect | null>(null);
  const [pos, setPos] = useState({ left: JARAK, top: JARAK });
  const kartu = useRef<HTMLDivElement>(null);
  const utama = useRef<HTMLButtonElement>(null);
  const l = langkah[i];
  const selesai = () => { tandaiSelesai(userId); onSelesai(); };

  useLayoutEffect(() => {
    const ukur = () => {
      const r = l && cari(l.ke)?.getBoundingClientRect();
      const k = kartu.current;
      if (!r || !k) return;
      const batas = (n: number, maks: number) => Math.max(JARAK, Math.min(n, maks - JARAK));
      // sidebar setinggi layar: penjelasan di kanannya; tombol di bagian atas: penjelasan di bawahnya
      const tinggi = r.height > window.innerHeight / 2;
      setKotak(r);
      setPos({ left: batas(tinggi ? r.right + JARAK : r.left + r.width / 2 - k.offsetWidth / 2, window.innerWidth - k.offsetWidth), top: batas(tinggi ? 72 : r.bottom + JARAK, window.innerHeight - k.offsetHeight) });
    };
    ukur();
    // sidebar bisa masih melebar atau menciut saat tur dibuka
    const ro = new ResizeObserver(ukur); const el = l && cari(l.ke); if (el) ro.observe(el);
    window.addEventListener('resize', ukur); window.addEventListener('scroll', ukur, true);
    return () => { ro.disconnect(); window.removeEventListener('resize', ukur); window.removeEventListener('scroll', ukur, true); };
  }, [l, mobile]);
  useEffect(() => { utama.current?.focus(); }, [l]);
  useLayoutEffect(() => { const semula = document.activeElement as HTMLElement | null; return () => semula?.focus?.(); }, []);

  if (!l) return null;
  const terakhir = i === langkah.length - 1;
  const tombol = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return selesai();
    if (e.key !== 'Tab') return;
    // fokus berputar di dalam kartu tur
    const b = Array.from(kartu.current!.querySelectorAll('button'));
    const ujung = e.shiftKey ? b[0] : b[b.length - 1];
    if (document.activeElement === ujung) { e.preventDefault(); (e.shiftKey ? b[b.length - 1] : b[0])?.focus(); }
  };
  return (
    <div className="tur" onKeyDown={tombol}>
      {kotak && <div className="tur-sorot" style={{ left: kotak.left - 4, top: kotak.top - 4, width: kotak.width + 8, height: kotak.height + 8 }} />}
      <div className="tur-kartu" role="dialog" aria-modal="true" aria-labelledby="tur-judul" aria-describedby="tur-isi" ref={kartu} style={pos}>
        <h2 id="tur-judul">{l.judul}</h2>
        <p id="tur-isi">{mobile && l.isiHp ? l.isiHp : l.isi}</p>
        <div className="tur-bawah">
          <span className="muted">{i + 1} dari {langkah.length}</span>
          {!terakhir && <button onClick={selesai}>Lewati</button>}
          <button className="primary" ref={utama} onClick={() => (terakhir ? selesai() : setI(i + 1))}>{terakhir ? 'Selesai' : 'Lanjut'}</button>
        </div>
      </div>
    </div>
  );
}
