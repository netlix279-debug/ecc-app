import { canCreateRequest, isApprover, type ApprovalObject } from '@ecc/shared';
import type { AuthState } from './auth';
import type { Antrean } from './components/antrean';

/** Jenis persetujuan di halaman Persetujuan, alamatnya `/approval?jenis=<key>`. Modul baru yang perlu persetujuan: tambahkan di sini, lalu isinya di pages/Persetujuan.tsx. */
export type JenisSetuju = 'registrasi' | 'bayar' | 'siswa' | 'cuti' | 'master' | 'pesan' | 'pengingat' | 'tarif' | 'pengeluaran' | 'payroll' | 'koreksi' | 'selisih' | 'opname';
export interface TabSetuju { key: JenisSetuju; label: string; /** jumlah yang menunggu pengguna ini */ antrean: keyof Antrean; visible: (a: AuthState) => boolean }

const memutuskan = (...o: ApprovalObject[]) => (a: AuthState) => o.some((x) => isApprover(a.user?.roles ?? [], x));
export const PERSETUJUAN: TabSetuju[] = [
  { key: 'registrasi', label: 'Pendaftaran', antrean: 'registrasi', visible: memutuskan('registrasi_siswa') },
  { key: 'bayar', label: 'Pembayaran siswa', antrean: 'klaim_bayar', visible: (a) => a.allowed('pembayaran', 'update') },
  { key: 'pengeluaran', label: 'Pengeluaran', antrean: 'pengeluaran', visible: memutuskan('pengeluaran', 'pengeluaran_besar', 'pengeluaran_gaji') },
  { key: 'payroll', label: 'Payroll', antrean: 'payroll', visible: memutuskan('payroll') },
  { key: 'koreksi', label: 'Koreksi pembayaran', antrean: 'koreksi_kas', visible: memutuskan('koreksi_kas') },
  { key: 'selisih', label: 'Selisih kas', antrean: 'selisih_kas', visible: memutuskan('selisih_kas') },
  { key: 'siswa', label: 'Ubah data siswa', antrean: 'perubahan_siswa', visible: (a) => ['all', 'program'].includes(a.cakupan('siswa', 'update') ?? '') },
  { key: 'cuti', label: 'Cuti', antrean: 'cuti', visible: memutuskan('cuti_siswa', 'cuti_pegawai') },
  { key: 'master', label: 'Data master', antrean: 'approval', visible: (a) => memutuskan('buku')(a) || canCreateRequest(a.user?.roles ?? [], 'buku') },
  { key: 'opname', label: 'Stock opname', antrean: 'stok_opname', visible: memutuskan('stok_opname') },
  { key: 'pesan', label: 'Pesan', antrean: 'pesan', visible: memutuskan('pesan') },
  { key: 'pengingat', label: 'Pengingat tagihan', antrean: 'blast_tagihan', visible: memutuskan('blast_tagihan') },
  { key: 'tarif', label: 'Usulan tarif', antrean: 'tarif', visible: memutuskan('tarif') },
];
export const tabSetuju = (a: AuthState) => PERSETUJUAN.filter((t) => t.visible(a));
export const alamatSetuju = (key: JenisSetuju) => `/approval?jenis=${key}`;
