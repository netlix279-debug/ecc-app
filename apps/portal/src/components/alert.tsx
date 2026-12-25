import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { JenisAlert } from '@ecc/shared';
import { useRealtime } from '@ecc/ui';
import { api } from '../api';

export interface ItemAlert { jenis: JenisAlert; kunci: string; teks: string; ke: string; penting?: boolean }
const Ctx = createContext<ItemAlert[]>([]);
export const useAlert = () => useContext(Ctx);

const TOPIK = ['alert', 'master', 'approvals', 'keuangan', 'ujian', 'absensi', 'registrasi', 'siswa', 'access', 'cuti'];
const TIAP = 5 * 60_000;

/** Hal yang perlu diperhatikan menurut aturan di Pengaturan, tab Alert dan batas angka. Tidak pernah memunculkan popup: hanya di Beranda dan lonceng, dan hilang sendiri setelah masalahnya beres. */
export function AlertProvider({ children }: { children: ReactNode }) {
  const [d, setD] = useState<ItemAlert[]>([]);
  const muat = useCallback(() => { api<{ items: ItemAlert[] }>('/alert', { diam: true }).then((x) => setD(x.items)).catch(() => {}); }, []);
  useEffect(() => { muat(); const t = setInterval(muat, TIAP); return () => clearInterval(t); }, [muat]);
  useRealtime(TOPIK, muat);
  return <Ctx.Provider value={d}>{children}</Ctx.Provider>;
}
