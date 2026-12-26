import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { CariGlobal, type KelompokCari } from '@ecc/ui';
import { api } from './api';

interface Resp { kelompok: { jenis: string; label: string; items: { id: string; judul: string; sub: string; kunci: string }[] }[] }
/** [nama halaman, alamat, kata lain yang mungkin diketik] */
const SISWA: [string, string, string][] = [
  ['Home', '/akun/beranda', 'beranda kelas berikutnya ringkasan'], ['Tagihan', '/akun/tagihan', 'spp iuran uang pembayaran bayar biaya kursus course fee bukti kwitansi'], ['Kalender', '/akun/kalender', 'jadwal kelas guru ruang libur kegiatan'], ['Raport', '/akun/raport', 'nilai rapor'],
  ['Ujian & Try Out', '/akun/ujian', 'tryout tryout hasil'], ['Pesan', '/akun/pesan', 'pengumuman'], ['Cuti', '/akun/cuti', 'izin berhenti sementara libur'], ['Data saya', '/akun/profil', 'profil ganti ubah password kata sandi alamat'], ['Bantuan', '/akun/bantuan', 'cara tolong panduan help'],
];
const tujuan = (jenis: string, kunci: string) => (jenis === 'kegiatan' ? `/akun/kalender?tanggal=${kunci}`
  : ({ tagihan: '/akun/tagihan', ujian: '/akun/ujian', pesan: '/akun/pesan' } as Record<string, string>)[jenis]);

/** Pencarian di header web, hanya untuk siswa yang sudah masuk: mencari datanya sendiri. */
export default function CariWeb() {
  const nav = useNavigate();
  const halaman = useCallback((q: string): KelompokCari[] => {
    const kata = q.toLowerCase().split(/\s+/);
    return [{ label: 'Halaman', items: SISWA.filter(([n, , k]) => kata.every((t) => `${n} ${k}`.toLowerCase().includes(t))).map(([judul, ke]) => ({ id: `hal:${ke}`, judul, ke })) }];
  }, []);
  const cari = async (q: string): Promise<KelompokCari[]> =>
    (await api<Resp>(`/cari?q=${encodeURIComponent(q)}`)).kelompok.map((k) => ({
      label: k.label, items: k.items.flatMap((i) => { const ke = tujuan(k.jenis, i.kunci); return ke ? [{ id: `${k.jenis}:${i.id}`, judul: i.judul, sub: i.sub, ke }] : []; }),
    }));
  return <CariGlobal placeholder="Cari tagihan, ujian, pesan…" halaman={halaman} cari={cari} onPilih={(h) => nav(h.ke)} />;
}
