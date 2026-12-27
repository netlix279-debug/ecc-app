import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { mulaiRealtime, useRealtime } from '@ecc/ui';
import { api } from '../api';
import { alamatSetuju, PERSETUJUAN } from '../persetujuan';
import { ui } from './Ui';

export interface Antrean { registrasi: number; approval: number; perubahan_siswa: number; pesan: number; blast_tagihan: number; klaim_bayar: number; cuti: number; pengganti: number; reset_password: number; absensi: number; tarif: number; /** pertemuan gratisnya sudah terpakai semua */ gratis_habis: number; /** paket kelas privatnya tersisa 2 pertemuan atau kurang */ privat_habis: number; pengeluaran: number; koreksi_kas: number; selisih_kas: number; /** disetujui, belum dibayar */ bayar_pengeluaran: number; /** hari lalu yang belum ditutup */ tutup_buku: number; payroll: number; /** payroll bulan lalu belum diajukan */ payroll_siapkan: number; slip_terkunci: number; /** akun nonaktif yang gajinya masih dihitung */ berhenti_kosong: number; /** absensi lama yang menahan honor guru ini */ absensi_gaji: number; /** slip sendiri yang belum dibaca */ slip: number; /** petugas ujian yang belum ditandai */ petugas_ujian: number; stok_opname: number }
/** Angka di menu samping: Persetujuan memuat semua yang menunggu keputusan; menu lain hanya pekerjaannya sendiri, jadi tidak ada yang dihitung dua kali. */
const DI_MENU: Record<string, (keyof Antrean)[]> = { '/approval': PERSETUJUAN.map((t) => t.antrean), '/cuti': ['pengganti'], '/access': ['reset_password'], '/absensi': ['absensi'], '/pengeluaran': ['bayar_pengeluaran'], '/tutup-buku': ['tutup_buku'], '/payroll': ['payroll_siapkan', 'slip_terkunci', 'berhenti_kosong'], '/slip-gaji': ['slip', 'absensi_gaji'], '/ujian': ['petugas_ujian'] };
export const jumlahMenu = (a: Antrean | null, to: string) => (a ? (DI_MENU[to] ?? []).reduce((n, k) => n + (a[k] ?? 0), 0) : 0);

const Ctx = createContext<Antrean | null>(null);
export const useAntrean = () => useContext(Ctx);

const TOPIK = ['registrasi', 'approvals', 'master', 'siswa-perubahan', 'pesan', 'keuangan', 'cuti', 'access', 'absensi', 'pertemuan', 'kalender', 'pengeluaran', 'tutup-buku', 'payroll', 'ujian', 'opname-buku'];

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

/** Daftar pekerjaan menunggu: kunci data, label, dan halaman tujuan (dipakai lonceng dan Beranda). */
export const ANTREAN_ITEMS: [keyof Antrean, string, string][] = [
  ['registrasi', 'Pendaftaran menunggu persetujuan', alamatSetuju('registrasi')], ['klaim_bayar', 'Pembayaran siswa perlu diperiksa', alamatSetuju('bayar')], ['bayar_pengeluaran', 'Pengeluaran disetujui, belum dibayar', '/pengeluaran?status=approved'], ['tutup_buku', 'Hari yang belum tutup buku', '/tutup-buku'],
  ['pengeluaran', 'Pengeluaran menunggu persetujuan', alamatSetuju('pengeluaran')], ['koreksi_kas', 'Koreksi pembayaran', alamatSetuju('koreksi')], ['selisih_kas', 'Selisih kas perlu diperiksa', alamatSetuju('selisih')],
  ['payroll', 'Payroll atau THR menunggu persetujuan', alamatSetuju('payroll')], ['payroll_siapkan', 'Payroll bulan lalu belum diajukan', '/payroll'], ['slip_terkunci', 'Slip pegawai masih terkunci', '/payroll?tab=data'], ['berhenti_kosong', 'Pegawai nonaktif belum diisi tanggal berhentinya', '/payroll?tab=data'],
  ['slip', 'Slip gaji atau THR Anda sudah terbit', '/slip-gaji'], ['absensi_gaji', 'Absensi lama belum diisi, honornya belum dihitung', '/slip-gaji'], ['petugas_ujian', 'Petugas ujian belum ditandai', '/ujian'],
  ['absensi', 'Absensi belum disimpan', '/absensi'], ['pengganti', 'Kelas guru cuti belum ada pengganti', '/cuti?tab=pengganti'],
  ['cuti', 'Pengajuan cuti', alamatSetuju('cuti')], ['perubahan_siswa', 'Ubah data siswa', alamatSetuju('siswa')], ['approval', 'Pengajuan data master', alamatSetuju('master')], ['stok_opname', 'Stock opname menunggu persetujuan', alamatSetuju('opname')], ['tarif', 'Usulan tarif', alamatSetuju('tarif')],
  ['gratis_habis', 'Pertemuan gratis habis: lanjut berbayar atau berhenti', '/siswa?status=gratis_habis'], ['privat_habis', 'Paket kelas privat hampir habis', '/siswa?status=privat_habis'],
  ['pesan', 'Pesan menunggu persetujuan', alamatSetuju('pesan')], ['blast_tagihan', 'Pengingat tagihan menunggu persetujuan', alamatSetuju('pengingat')], ['reset_password', 'Permintaan reset password', '/access'],
];
export const totalAntrean = (a: Antrean | null) => (a ? ANTREAN_ITEMS.reduce((n, [k]) => n + (a[k] ?? 0), 0) : 0);
