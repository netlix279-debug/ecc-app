import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api';

export interface Antrean { registrasi: number; approval: number; perubahan_siswa: number; pesan: number; blast_tagihan: number; klaim_bayar: number; reset_password: number }
const KEY_OF: Record<string, keyof Antrean> = { '/registrasi': 'registrasi', '/approval': 'approval', '/perubahan-siswa': 'perubahan_siswa', '/pesan': 'pesan', '/blast-tagihan': 'blast_tagihan', '/tagihan': 'klaim_bayar', '/access': 'reset_password' };
export const antreanKey = (to: string) => KEY_OF[to];

const Ctx = createContext<Antrean | null>(null);
export const useAntrean = () => useContext(Ctx);

/** Memuat jumlah pekerjaan menunggu: saat pindah halaman dan tiap 60 detik. Gagal memuat tidak mengganggu halaman. */
export function AntreanProvider({ children }: { children: ReactNode }) {
  const [d, setD] = useState<Antrean | null>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    let alive = true;
    const load = () => api<Antrean>('/dashboard/antrean').then((x) => alive && setD(x)).catch(() => {});
    load();
    const t = setInterval(load, 60000);
    return () => { alive = false; clearInterval(t); };
  }, [pathname]);
  return <Ctx.Provider value={d}>{children}</Ctx.Provider>;
}

/** Daftar pekerjaan menunggu: kunci data, label, dan halaman tujuan (dipakai lonceng, badge menu, dan Dashboard). */
export const ANTREAN_ITEMS: [keyof Antrean, string, string][] = [
  ['registrasi', 'Pendaftaran menunggu', '/registrasi'], ['approval', 'Pengajuan data master', '/approval'], ['perubahan_siswa', 'Ubah data siswa', '/perubahan-siswa'],
  ['pesan', 'Pesan menunggu persetujuan', '/pesan'], ['blast_tagihan', 'Pengingat tagihan menunggu', '/blast-tagihan'], ['klaim_bayar', 'Pembayaran siswa perlu diperiksa', '/tagihan'], ['reset_password', 'Permintaan reset password', '/access'],
];
export const totalAntrean = (a: Antrean | null) => (a ? a.registrasi + a.approval + a.perubahan_siswa + a.pesan + a.blast_tagihan + (a.klaim_bayar ?? 0) + (a.reset_password ?? 0) : 0);
