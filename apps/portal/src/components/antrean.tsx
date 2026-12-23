import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { mulaiRealtime, useRealtime } from '@ecc/ui';
import { api } from '../api';
import { ui } from './Ui';

export interface Antrean { registrasi: number; approval: number; perubahan_siswa: number; pesan: number; blast_tagihan: number; klaim_bayar: number; cuti: number; pengganti: number; reset_password: number; absensi: number }
const KEY_OF: Record<string, keyof Antrean> = { '/registrasi': 'registrasi', '/approval': 'approval', '/perubahan-siswa': 'perubahan_siswa', '/pesan': 'pesan', '/blast-tagihan': 'blast_tagihan', '/tagihan': 'klaim_bayar', '/cuti': 'cuti', '/access': 'reset_password', '/absensi': 'absensi' };
export const antreanKey = (to: string) => KEY_OF[to];
/** Angka di menu samping. Menu Cuti juga menghitung kelas yang belum ada penggantinya. */
export const jumlahMenu = (a: Antrean | null, to: string) => { const k = antreanKey(to); return a && k ? a[k] + (k === 'cuti' ? a.pengganti ?? 0 : 0) : 0; };

const Ctx = createContext<Antrean | null>(null);
export const useAntrean = () => useContext(Ctx);

const TOPIK = ['registrasi', 'approvals', 'master', 'siswa-perubahan', 'pesan', 'keuangan', 'cuti', 'access', 'absensi', 'pertemuan', 'kalender'];

/** Memuat jumlah pekerjaan menunggu: begitu ada perubahan di server, saat pindah halaman, dan tiap 60 detik sebagai cadangan. Gagal memuat tidak mengganggu halaman. */
export function AntreanProvider({ children }: { children: ReactNode }) {
  const [d, setD] = useState<Antrean | null>(null);
  const { pathname } = useLocation();
  const lama = useRef<Antrean | null>(null);
  const urut = useRef(0);
  // tetap diingat bila permintaan ini disusul permintaan lain sebelum selesai
  const perluKabar = useRef(false);
  const load = useCallback((beriTahu = false) => {
    const no = ++urut.current;
    perluKabar.current ||= beriTahu;
    api<Antrean>('/dashboard/antrean', { diam: true }).then((x) => {
      if (no !== urut.current) return;
      const sebelum = lama.current;
      lama.current = x; setD(x);
      const kabari = perluKabar.current;
      perluKabar.current = false;
      // absensi bertambah karena jam kelasnya selesai, bukan karena kiriman orang lain, jadi selalu dikabarkan
      if (sebelum && x.absensi > sebelum.absensi) ui.toast(`Ada kelas yang absensinya belum disimpan (${x.absensi}). Buka menu Absensi.`);
      if (kabari && sebelum) for (const [k, label] of ANTREAN_ITEMS) if (k !== 'absensi' && x[k] > sebelum[k]) ui.toast(`Baru masuk: ${label} (${x[k]}).`);
    }).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(() => load(), 60000);
    return () => clearInterval(t);
  }, [pathname, load]);
  useEffect(() => mulaiRealtime((path, signal) => api(path, { signal, diam: true })), []);
  useRealtime(TOPIK, (k) => load(k.lain));
  return <Ctx.Provider value={d}>{children}</Ctx.Provider>;
}

/** Daftar pekerjaan menunggu: kunci data, label, dan halaman tujuan (dipakai lonceng, badge menu, dan Dashboard). */
export const ANTREAN_ITEMS: [keyof Antrean, string, string][] = [
  ['registrasi', 'Pendaftaran menunggu', '/registrasi'], ['approval', 'Pengajuan data master', '/approval'], ['perubahan_siswa', 'Ubah data siswa', '/perubahan-siswa'],
  ['pesan', 'Pesan menunggu persetujuan', '/pesan'], ['blast_tagihan', 'Pengingat tagihan menunggu', '/blast-tagihan'], ['klaim_bayar', 'Pembayaran siswa perlu diperiksa', '/tagihan'], ['cuti', 'Pengajuan cuti', '/cuti'], ['pengganti', 'Kelas guru cuti belum ada pengganti', '/cuti?tab=pengganti'], ['reset_password', 'Permintaan reset password', '/access'], ['absensi', 'Absensi belum disimpan', '/absensi'],
];
export const totalAntrean = (a: Antrean | null) => (a ? a.registrasi + a.approval + a.perubahan_siswa + a.pesan + a.blast_tagihan + (a.klaim_bayar ?? 0) + (a.cuti ?? 0) + (a.pengganti ?? 0) + (a.reset_password ?? 0) + (a.absensi ?? 0) : 0);
