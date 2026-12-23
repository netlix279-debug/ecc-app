import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { CariGlobal, type KelompokCari } from '@ecc/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { visibleMenu } from '../menu';
import { alamatPanduan } from '../pages/Panduan';
import { PANDUAN } from '../panduan';

interface Resp { kelompok: { jenis: string; label: string; items: { id: string; judul: string; sub: string; kunci: string }[] }[] }
/** Halaman tujuan per jenis hasil; `kunci` mengisi pencarian di halaman itu supaya barisnya langsung terlihat. */
const TUJUAN: Record<string, (kunci: string) => string> = {
  ...Object.fromEntries(['siswa', 'guru', 'jadwal', 'level', 'buku', 'tagihan', 'ujian', 'access'].map((j) => [j, (k: string) => `/${j}?q=${encodeURIComponent(k)}`])),
  registrasi: (k) => `/registrasi?status=all&q=${encodeURIComponent(k)}`,
  kegiatan: (k) => `/kalender?tanggal=${k}`,
};

export default function CariPortal() {
  const auth = useAuth();
  const nav = useNavigate();
  const halaman = useCallback((q: string): KelompokCari[] => {
    const t = q.toLowerCase();
    const menu = visibleMenu(auth);
    return [{ label: 'Menu', items: menu.flatMap((s) => s.items.filter((i) => `${i.label} ${i.kata ?? ''}`.toLowerCase().includes(t)).map((i) => ({ id: `menu:${i.to}`, judul: i.label, sub: s.segment, ke: i.to }))) },
    { label: 'User manual', items: menu.flatMap((s) => s.items.filter((i) => PANDUAN[i.to] && `panduan cara manual ${i.label} ${PANDUAN[i.to]!.bagian.filter((b) => !b.untuk || auth.hasRole(...b.untuk)).map((b) => b.judul).join(' ')}`.toLowerCase().includes(t))
      .slice(0, 4).map((i) => ({ id: `panduan:${i.to}`, judul: `Panduan ${i.label}`, sub: PANDUAN[i.to]!.ringkas, ke: alamatPanduan(i.to) }))) }];
  }, [auth]);
  const cari = async (q: string): Promise<KelompokCari[]> =>
    (await api<Resp>(`/cari?q=${encodeURIComponent(q)}`)).kelompok.filter((k) => TUJUAN[k.jenis])
      .map((k) => ({ label: k.label, items: k.items.map((i) => ({ id: `${k.jenis}:${i.id}`, judul: i.judul, sub: i.sub, ke: TUJUAN[k.jenis]!(i.kunci) })) }));
  // `cari` di state memaksa halaman dimuat ulang walau tujuannya halaman yang sedang dibuka (lihat Layout)
  return <CariGlobal placeholder="Cari siswa, tagihan, jadwal, menu…" halaman={halaman} cari={cari} onPilih={(h) => nav(h.ke, { state: { cari: Date.now() } })} />;
}
