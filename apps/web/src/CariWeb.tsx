import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { CariGlobal, type KelompokCari } from '@ecc/ui';
import { api } from './api';

interface Resp { kelompok: { jenis: string; label: string; items: { id: string; judul: string; sub: string; kunci: string }[] }[] }
/** [nama halaman, alamat, kata lain yang mungkin diketik] */
const PUBLIK: [string, string, string][] = [
  ['Pendaftaran siswa baru', '/daftar', 'daftar registrasi biaya program kursus'], ['Cek status pendaftaran', '/status', 'kode bukti pembayaran'],
  ['Kalender akademik', '/kalender', 'libur kegiatan jadwal'], ['Masuk akun siswa', '/masuk', 'login password'],
];
const SISWA: [string, string, string][] = [
  ['Tagihan', '/akun/tagihan', 'pembayaran bayar course fee bukti kwitansi'], ['Kalender', '/akun/kalender', 'jadwal kelas libur kegiatan'], ['Raport', '/akun/raport', 'nilai rapor'],
  ['Ujian', '/akun/ujian', 'try out tryout hasil'], ['Pesan', '/akun/pesan', 'pengumuman'], ['Data saya', '/akun/profil', 'profil password alamat'],
];
const tujuan = (jenis: string, kunci: string, siswa: boolean) => {
  if (jenis === 'kegiatan') return `${siswa ? '/akun/kalender' : '/kalender'}?tanggal=${kunci}`;
  return ({ level: '/daftar', tagihan: '/akun/tagihan', ujian: '/akun/ujian', pesan: '/akun/pesan' } as Record<string, string>)[jenis];
};

/** Pencarian di header web: pengunjung mencari program dan kegiatan, siswa mencari datanya sendiri. */
export default function CariWeb({ siswa }: { siswa: boolean }) {
  const nav = useNavigate();
  const halaman = useCallback((q: string): KelompokCari[] => {
    const t = q.toLowerCase();
    return [{ label: 'Halaman', items: (siswa ? SISWA : PUBLIK).filter(([n, , k]) => `${n} ${k}`.toLowerCase().includes(t)).map(([judul, ke]) => ({ id: `hal:${ke}`, judul, ke })) }];
  }, [siswa]);
  const cari = async (q: string): Promise<KelompokCari[]> =>
    (await api<Resp>(`${siswa ? '/cari' : '/public/cari'}?q=${encodeURIComponent(q)}`)).kelompok.map((k) => ({
      label: k.label, items: k.items.flatMap((i) => { const ke = tujuan(k.jenis, i.kunci, siswa); return ke ? [{ id: `${k.jenis}:${i.id}`, judul: i.judul, sub: i.sub, ke }] : []; }),
    }));
  return <CariGlobal placeholder={siswa ? 'Cari tagihan, ujian, pesan…' : 'Cari program atau kegiatan…'} halaman={halaman} cari={cari} onPilih={(h) => nav(h.ke)} />;
}
