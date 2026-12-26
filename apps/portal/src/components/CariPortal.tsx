import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CariGlobal, type KelompokCari } from '@ecc/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { visibleMenu } from '../menu';
import { alamatPanduan } from '../alamatPanduan';
import type { Panduan } from '../panduan';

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
  // isi panduan cukup besar, jadi baru diunduh setelah halaman tampil
  const [panduan, setPanduan] = useState<Record<string, Panduan>>({});
  useEffect(() => { const t = setTimeout(() => { import('../panduan').then((m) => setPanduan(m.PANDUAN)).catch(() => {}); }, 2000); return () => clearTimeout(t); }, []);
  const halaman = useCallback((q: string): KelompokCari[] => {
    const t = q.toLowerCase(), kata = t.split(/\s+/);
    const menu = visibleMenu(auth);
    const cocok = (x: string) => kata.every((k) => x.toLowerCase().includes(k));
    return [{ label: 'Menu', items: menu.flatMap((s) => s.items.filter((i) => cocok(`${i.label} ${i.kata ?? ''}`)).map((i) => ({ id: `menu:${i.to}`, judul: i.label, sub: s.segment, ke: i.to }))).concat(cocok('Profil saya ganti ubah password kata sandi nama akun') ? [{ id: 'menu:/profile', judul: 'Profil saya', sub: 'Nama dan password', ke: '/profile' }] : []) },
    { label: 'User manual', items: menu.flatMap((s) => s.items.filter((i) => panduan[i.to] && `panduan cara manual ${i.label} ${panduan[i.to]!.bagian.filter((b) => !b.untuk || auth.hasRole(...b.untuk)).map((b) => b.judul).join(' ')}`.toLowerCase().includes(t))
      .slice(0, 4).map((i) => ({ id: `panduan:${i.to}`, judul: `Panduan ${i.label}`, sub: panduan[i.to]!.ringkas, ke: alamatPanduan(i.to) }))) }];
  }, [auth, panduan]);
  const cari = async (q: string): Promise<KelompokCari[]> =>
    (await api<Resp>(`/cari?q=${encodeURIComponent(q)}`)).kelompok.filter((k) => TUJUAN[k.jenis])
      .map((k) => ({ label: k.label, items: k.items.map((i) => ({ id: `${k.jenis}:${i.id}`, judul: i.judul, sub: i.sub, ke: TUJUAN[k.jenis]!(i.kunci) })) }));
  // `cari` di state memaksa halaman dimuat ulang walau tujuannya halaman yang sedang dibuka (lihat Layout)
  return <CariGlobal placeholder="Cari siswa, tagihan, jadwal, menu…" halaman={halaman} cari={cari} onPilih={(h) => nav(h.ke, { state: { cari: Date.now() } })} />;
}
