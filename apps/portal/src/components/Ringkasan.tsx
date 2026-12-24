import { METODE_LABEL, type MetodeBayar } from '@ecc/shared';
import { rupiah as rp, tgl, useRealtime } from '@ecc/ui';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { namaUjian } from '../menu';
import { Peringkat, Stat } from './Grafik';

interface Isi {
  uang_hari_ini: { total: number; jumlah: number; per_metode: { nama: string; total: number }[] } | null;
  tunggakan: { total: number; siswa: number; teratas: { nama: string; no_induk: string; total: number; sejak: string }[] } | null;
  stok_menipis: { judul: string; program: string | null; stok: number }[] | null;
  ujian_dekat: { id: string; nama: string; program: string; level: string | null; tanggal: string; jam: string | null; ruang: string | null; peserta: number }[] | null;
  siswa_per_level: { program: string; level: string; siswa: number }[] | null;
  pendaftaran: { menunggu: number; revisi: number; disetujui_bulan_ini: number } | null;
  kelas_hari_ini: { jadwal_id: string; jam_mulai: string; jam_selesai: string; program: string; level: string; guru: string; ruang: string; siswa: number; terisi: boolean }[] | null;
}
const BANYAK = 6;

/** Keadaan hari ini sesuai tugas pengguna. Isinya ditentukan hak aksesnya di server, jadi tiap peran melihat bagian yang berbeda. */
export default function Ringkasan() {
  const auth = useAuth();
  const [d, setD] = useState<Isi | null>(null);
  const [semua, setSemua] = useState(false);
  const muat = useCallback(() => { api<Isi>('/dashboard/ringkasan').then(setD).catch(() => {}); }, []);
  useEffect(muat, [muat]);
  useRealtime(['keuangan', 'registrasi', 'absensi', 'pertemuan', 'master', 'ujian'], muat);
  if (!d) return null;
  const { uang_hari_ini: uang, tunggakan, pendaftaran, kelas_hari_ini: kelas, stok_menipis: stok, ujian_dekat: ujian } = d;
  // yang punya bagian Keuangan sudah melihat tunggakan lebih lengkap di sana
  const adaKeuangan = auth.allowed('dashboard_keuangan', 'read');
  const koordinator = auth.hasRole('KoorProgram', 'KoorLevel');
  const angka = [
    uang && <Stat key="u" label="Uang diterima hari ini" value={rp(uang.total)} hint={uang.per_metode.length ? uang.per_metode.map((m) => `${METODE_LABEL[m.nama as MetodeBayar] ?? m.nama} ${rp(m.total)}`).join(', ') : 'belum ada pembayaran'} />,
    tunggakan && !adaKeuangan && <Stat key="t" label="Terlambat dibayar" value={rp(tunggakan.total)} hint={`${tunggakan.siswa} siswa`} />,
    pendaftaran && <Stat key="p" label="Pendaftaran menunggu" value={pendaftaran.menunggu} hint={`${pendaftaran.revisi} perlu revisi, ${pendaftaran.disetujui_bulan_ini} disetujui bulan ini`} />,
    kelas && <Stat key="k" label="Kelas hari ini" value={kelas.length} hint={kelas.length ? `${kelas.filter((k) => k.terisi).length} sudah diabsen` : undefined} />,
  ].filter(Boolean);
  return (
    <>
      {angka.length > 0 && <div className="stats">{angka}</div>}
      {!!kelas?.length && (
        <section className="panel stack">
          <h2 style={{ margin: 0 }}>Kelas hari ini</h2>
          <ul className="kelas-list">{(semua ? kelas : kelas.slice(0, BANYAK)).map((k) => <li key={k.jadwal_id}><div><strong>{k.jam_mulai}-{k.jam_selesai}</strong><span>{k.program} {k.level}, {k.guru}, ruang {k.ruang}, {k.siswa} siswa</span></div><span className={'status ' + (k.terisi ? 'approved' : 'pending')}>{k.terisi ? 'Sudah diabsen' : 'Belum diabsen'}</span></li>)}</ul>
          {kelas.length > BANYAK && !semua && <div><button onClick={() => setSemua(true)}>Tampilkan semua ({kelas.length})</button></div>}
        </section>
      )}
      <div className="dua-kolom">
        {tunggakan && !adaKeuangan && tunggakan.teratas.length > 0 && (
          <section className="panel stack">
            <h3 style={{ margin: 0 }}>Tunggakan terbesar</h3>
            <ul className="baris">{tunggakan.teratas.map((t) => <li key={t.no_induk}><span>{t.nama}<br /><small className="muted">{t.no_induk}, sejak {tgl(t.sejak)}</small></span><b>{rp(t.total)}</b></li>)}</ul>
            <div><Link className="btn-buka" to="/tagihan?status=terlambat">Buka tagihan terlambat</Link></div>
          </section>
        )}
        {koordinator && !!d.siswa_per_level?.length && <section className="panel stack"><h3 style={{ margin: 0 }}>Siswa per level</h3><Peringkat data={d.siswa_per_level.map((s) => ({ label: `${s.program} ${s.level}`, nilai: s.siswa }))} kosong="Belum ada siswa." /></section>}
        {!!ujian?.length && auth.user?.jenis_ujian?.length !== 0 && (
          <section className="panel stack">
            <h3 style={{ margin: 0 }}>{namaUjian(auth)} 30 hari ke depan</h3>
            <ul className="baris">{ujian.map((u) => <li key={u.id}><span>{u.nama}<br /><small className="muted">{u.program}{u.level && ` ${u.level}`},{u.jam && ` ${u.jam.replace(/:/g, '.')},`}{u.ruang && ` ruang ${u.ruang},`} {u.peserta} peserta</small></span><b>{tgl(u.tanggal)}</b></li>)}</ul>
          </section>
        )}
        {!!stok?.length && (
          <section className="panel stack">
            <h3 style={{ margin: 0 }}>Stok buku hampir habis</h3>
            <ul className="baris">{stok.map((b) => <li key={b.judul + b.program}><span>{b.judul}<br /><small className="muted">{b.program ?? 'Tanpa program'}</small></span><b>{b.stok > 0 ? `sisa ${b.stok}` : 'habis'}</b></li>)}</ul>
            <div><Link className="btn-buka" to="/buku">Buka daftar buku</Link></div>
          </section>
        )}
      </div>
    </>
  );
}
