import { METODE_LABEL, type MetodeBayar } from '@ecc/shared';
import { hariIniWib, rupiah as rp, tgl, useRealtime } from '@ecc/ui';
import { BookOpen, LockKeyhole, Search, UserPlus, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { namaUjian } from '../menu';
import { KelasGuru, Persiapan } from './BerandaPeran';
import { Stat } from './Grafik';
import PerluDikerjakan from './PerluDikerjakan';

interface Isi {
  siswa_bertagihan: { siswa_id: string; nama: string; no_induk: string; program: string; level: string; jam_mulai: string; tagihan: number; sisa: number | null }[] | null;
  uang_hari_ini: { total: number; jumlah: number; per_metode: { nama: string; total: number }[] } | null;
  ujian_dekat: { id: string; nama: string; program: string; level: string | null; tanggal: string; jam: string | null; ruang: string | null; peserta: number }[] | null;
  pendaftaran: { menunggu: number; revisi: number; /** null = rekap bulanan bukan untuk peran ini */ disetujui_bulan_ini: number | null } | null;
  kelas_hari_ini: { jadwal_id: string; jam_mulai: string; jam_selesai: string; program: string; level: string; guru: string; ruang: string; siswa: number; terisi: boolean }[] | null;
}
const BANYAK = 6;
/** Pekerjaan Front Office yang paling sering, langsung membuka formulirnya. */
const PINTASAN = [
  ['/registrasi?baru=1', 'Pendaftaran baru', UserPlus], ['/tagihan', 'Terima pembayaran', Wallet], ['/tagihan?buka=buku', 'Jual buku', BookOpen], ['/siswa', 'Cari siswa', Search], ['/tutup-buku', 'Tutup buku', LockKeyhole],
] as const;

/**
 * Tab pertama Beranda, urutannya sama untuk semua peran: yang perlu dikerjakan, kelas hari ini, lalu angka penting.
 * Isinya ditentukan hak akses di server, jadi tiap peran melihat bagian yang berbeda.
 */
export default function HariIni() {
  const auth = useAuth();
  const { allowed, hasRole } = auth;
  const [d, setD] = useState<Isi | null>(null);
  const [semua, setSemua] = useState(false);
  const [semuaTagih, setSemuaTagih] = useState(false);
  const muat = useCallback(() => { api<Isi>('/dashboard/ringkasan').then(setD).catch(() => {}); }, []);
  useEffect(muat, [muat]);
  useRealtime(['siswa', 'keuangan', 'tutup-buku', 'registrasi', 'absensi', 'pertemuan', 'master', 'ujian'], muat);
  const uang = d?.uang_hari_ini, daftar = d?.pendaftaran, kelas = d?.kelas_hari_ini, ujian = d?.ujian_dekat;
  const absensi = allowed('absensi', 'read'), mengisi = allowed('absensi', 'update');
  const guru = hasRole('Guru');
  const tagih = d?.siswa_bertagihan;
  const angka = [
    uang && <Stat key="u" label="Uang diterima hari ini" ke="/tagihan?tab=kwitansi" value={rp(uang.total)} hint={uang.per_metode.length ? uang.per_metode.map((m) => `${METODE_LABEL[m.nama as MetodeBayar] ?? m.nama} ${rp(m.total)}`).join(', ') : 'belum ada pembayaran'} />,
    !!kelas?.length && <Stat key="k" label="Kelas hari ini sudah diabsen" ke={absensi && '/absensi'} value={`${kelas.filter((k) => k.terisi).length} dari ${kelas.length}`} />,
    daftar && daftar.disetujui_bulan_ini !== null && <Stat key="p" label="Pendaftaran disetujui bulan ini" ke={allowed('registrasi', 'read') && '/registrasi?status=approved'} value={daftar.disetujui_bulan_ini} hint={daftar.revisi ? `${daftar.revisi} lain perlu revisi` : undefined} />,
  ].filter(Boolean);
  const tanggal = hariIniWib();
  return (
    <>
      {hasRole('SA', 'Admin') && <Persiapan />}
      {hasRole('FrontOffice') && <nav className="pintasan" aria-label="Pekerjaan yang sering">{PINTASAN.map(([ke, label, Ikon]) => <Link key={ke} to={ke}><Ikon size={20} aria-hidden />{label}</Link>)}</nav>}
      <div className="dua-kolom">
        <PerluDikerjakan />
        <div className="stack">
          {guru && <KelasGuru judul={kelas ? 'Kelas saya hari ini' : 'Kelas hari ini'} />}
          {kelas && (
            <section className="panel stack">
              <h2 style={{ margin: 0 }}>Kelas hari ini</h2>
              {kelas.length === 0 ? <p className="muted" style={{ margin: 0 }}>Tidak ada kelas hari ini. <Link to="/kalender">Lihat kalender</Link></p>
                : <ul className="kelas-list tautan">{(semua ? kelas : kelas.slice(0, BANYAK)).map((k) => {
                  const isi = <><div><strong>{k.jam_mulai}-{k.jam_selesai}</strong><span>{k.program} {k.level}, {k.guru}, ruang {k.ruang}, {k.siswa} siswa</span></div><span className={'status ' + (k.terisi ? 'approved' : 'pending')}>{k.terisi ? 'Sudah diabsen' : 'Belum diabsen'}</span></>;
                  return <li key={k.jadwal_id}>{absensi ? <Link to={mengisi ? `/absensi?jadwal=${k.jadwal_id}&tanggal=${tanggal}` : '/absensi'}>{isi}</Link> : isi}</li>;
                })}</ul>}
              {kelas.length > BANYAK && <div><button onClick={() => setSemua(!semua)}>{semua ? 'Tampilkan lebih sedikit' : `Tampilkan semua (${kelas.length})`}</button></div>}
            </section>
          )}
          {tagih && (
            <section className="panel stack">
              <h2 style={{ margin: 0 }}>Siswa hari ini yang punya tagihan</h2>
              {tagih.length === 0 ? <p className="muted" style={{ margin: 0 }}>Tidak ada siswa berkelas hari ini yang punya tagihan belum lunas.</p>
                : <ul className="kelas-list tautan">{(semuaTagih ? tagih : tagih.slice(0, BANYAK)).map((x) => (
                  <li key={x.siswa_id + x.program}><Link to={`/siswa?q=${encodeURIComponent(x.no_induk)}`}><div><strong>{x.nama}</strong><span>{x.jam_mulai}, {x.program} {x.level}, {x.tagihan} tagihan</span></div>{x.sisa !== null && <b className="nw">{rp(x.sisa)}</b>}</Link></li>
                ))}</ul>}
              {tagih.length > BANYAK && <div><button onClick={() => setSemuaTagih(!semuaTagih)}>{semuaTagih ? 'Tampilkan lebih sedikit' : `Tampilkan semua (${tagih.length})`}</button></div>}
            </section>
          )}
          {!!ujian?.length && auth.user?.jenis_ujian?.length !== 0 && (
            <section className="panel stack">
              <h2 style={{ margin: 0 }}>{namaUjian(auth)} 30 hari ke depan</h2>
              <ul className="kelas-list tautan">{ujian.map((u) => <li key={u.id}><Link to={`/ujian?q=${encodeURIComponent(u.nama)}`}><div><strong>{u.nama}</strong><span>{u.program}{u.level && ` ${u.level}`},{u.jam && ` ${u.jam.replace(/:/g, '.')},`}{u.ruang && ` ruang ${u.ruang},`} {u.peserta} peserta</span></div><b className="nw">{tgl(u.tanggal)}</b></Link></li>)}</ul>
            </section>
          )}
        </div>
      </div>
      {angka.length > 0 && <div className="stats rapat">{angka}</div>}
    </>
  );
}
