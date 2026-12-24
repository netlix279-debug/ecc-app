import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { tgl, useRealtime } from '@ecc/ui';
import { api } from '../api';
import { ui } from './Ui';

interface Daftar { items: { id: string; judul: string; ket: string }[]; total: number; dilewati: number }
export interface Gagal { id: string; judul: string; alasan: string }
const baca = (ket: string) => ket.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (x) => tgl(x));

/** Yang tidak bisa disetujui, beserta alasannya. */
export function DaftarGagal({ gagal }: { gagal: Gagal[] }) {
  if (!gagal.length) return null;
  return (
    <div className="panel" role="alert">
      <strong>{gagal.length} belum bisa disetujui</strong>
      <ul className="gagal-list">{gagal.map((g) => <li key={g.id}>{g.judul}. <span className="error">{g.alasan}</span></li>)}</ul>
    </div>
  );
}

interface Props {
  /** Alamat antreannya di API, misalnya `/cuti/siswa`. */
  dasar: string;
  /** Tambahan alamat daftarnya, misalnya `?jenis=umum`. */
  saringan?: string;
  /** Kata benda untuk tombol dan popup, misalnya "pengajuan cuti siswa". */
  benda: string;
  /** Akibatnya bila disetujui, tampil di popup. */
  akibat: ReactNode;
  topik: string[];
  /** Berubah setiap kali daftar di halaman dimuat ulang, supaya jumlahnya ikut segar. */
  versi?: unknown;
  onSelesai: () => void;
}

/** Baris "n menunggu" dengan tombol Setujui semua. Tidak tampil bila tidak ada yang bisa disetujui pengguna ini. */
export default function SetujuiSemua({ dasar, saringan = '', benda, akibat, topik, versi, onSelesai }: Props) {
  const [jumlah, setJumlah] = useState(0);
  const [busy, setBusy] = useState(false);
  const [gagal, setGagal] = useState<Gagal[]>([]);
  const ambil = useCallback(async () => { const d = await api<Daftar>(`${dasar}/bisa-disetujui${saringan}`); setJumlah(d.total); return d; }, [dasar, saringan]);
  useEffect(() => { ambil().catch(() => {}); }, [ambil, versi]);
  useRealtime(topik, () => { ambil().catch(() => {}); });

  async function jalankan() {
    setBusy(true); setGagal([]);
    try {
      // diambil ulang saat diklik: yang disetujui persis yang tampil di popup, bukan yang masuk sesudahnya
      const d = await ambil();
      if (!d.items.length) { ui.toast('Tidak ada lagi yang bisa disetujui.'); onSelesai(); return; }
      const ya = await ui.confirm({
        title: `Setujui ${d.items.length} ${benda} sekaligus?`,
        message: <>
          <p>{akibat}</p>
          <ul>{d.items.map((i) => <li key={i.id}><strong>{i.judul}</strong>: {baca(i.ket)}</li>)}</ul>
          {d.total > d.items.length && <p>Masih ada {d.total - d.items.length} lagi yang bisa disetujui setelah ini.</p>}
          {d.dilewati > 0 && <p>{d.dilewati} buatan Anda sendiri dilewati, karena harus disetujui orang lain.</p>}
        </>,
        confirmLabel: `Setujui ${d.items.length} ${benda}`,
      });
      if (!ya) return;
      const h = await api<{ disetujui: number; gagal: { id: string; alasan: string }[] }>(`${dasar}/setujui-banyak`, { method: 'POST', body: JSON.stringify({ ids: d.items.map((i) => i.id) }) });
      if (h.disetujui) ui.toast(`${h.disetujui} ${benda} disetujui.`);
      setGagal(h.gagal.map((g) => ({ ...g, judul: d.items.find((i) => i.id === g.id)?.judul ?? '-' })));
      onSelesai(); ambil().catch(() => {});
    } catch (e) { ui.toast((e as Error).message, 'error'); onSelesai(); }
    finally { setBusy(false); }
  }
  if (!jumlah && !gagal.length) return null;
  return (
    <>
      {jumlah > 0 && <div className="jenis-bar setujui-semua"><span>{jumlah} {benda} menunggu persetujuan Anda.</span><button className="primary" disabled={busy} onClick={jalankan}>Setujui semua</button></div>}
      <DaftarGagal gagal={gagal} />
    </>
  );
}
