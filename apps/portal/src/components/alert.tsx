import { ChevronRight, TriangleAlert } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { JenisAlert } from '@ecc/shared';
import { useRealtime } from '@ecc/ui';
import { api } from '../api';

export interface ItemAlert { jenis: JenisAlert; kunci: string; teks: string; ke: string; penting?: boolean }
const Ctx = createContext<ItemAlert[]>([]);
export const useAlert = () => useContext(Ctx);

const TOPIK = ['alert', 'master', 'approvals', 'keuangan', 'ujian', 'absensi', 'registrasi', 'siswa', 'access', 'cuti'];
const TIAP = 5 * 60_000;
/** Paling banyak yang langsung tampil di Beranda; sisanya dibuka dengan tombol. */
const TAMPIL = 5;

/** Hal yang perlu diperhatikan menurut aturan di Pengaturan alert. Tidak pernah memunculkan popup: hanya di Beranda dan lonceng, dan hilang sendiri setelah masalahnya beres. */
export function AlertProvider({ children }: { children: ReactNode }) {
  const [d, setD] = useState<ItemAlert[]>([]);
  const muat = useCallback(() => { api<{ items: ItemAlert[] }>('/alert', { diam: true }).then((x) => setD(x.items)).catch(() => {}); }, []);
  useEffect(() => { muat(); const t = setInterval(muat, TIAP); return () => clearInterval(t); }, [muat]);
  useRealtime(TOPIK, muat);
  return <Ctx.Provider value={d}>{children}</Ctx.Provider>;
}

export function DaftarAlert() {
  const d = useAlert();
  const [semua, setSemua] = useState(false);
  if (!d.length) return null;
  return (
    <section className="panel stack">
      <h2 style={{ margin: 0 }}>Perlu perhatian</h2>
      <ul className="alert-daftar">{(semua ? d : d.slice(0, TAMPIL)).map((x) => <li key={x.kunci}><Link to={x.ke} className={x.penting ? 'penting' : ''}><TriangleAlert size={18} aria-hidden /><span>{x.teks}</span><ChevronRight size={18} className="panah" aria-hidden /></Link></li>)}</ul>
      {d.length > TAMPIL && <div><button onClick={() => setSemua(!semua)}>{semua ? 'Tampilkan lebih sedikit' : `Tampilkan semua (${d.length})`}</button></div>}
    </section>
  );
}
