import { useEffect, useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { tanggalPanjang } from '@ecc/ui';
import { api } from '../api';

export interface Kelas { jadwal_id: string; tanggal: string; jam_mulai: string; jam_selesai: string; program: string; level: string; ruang: string; guru: string; menggantikan: string | null; terisi: boolean; siswa: number; peserta: number; libur: boolean; ditiadakan: boolean; hadir: number; izin: number; sakit: number; alpa: number }
const keAbsensi = (k: Kelas) => `/absensi?jadwal=${k.jadwal_id}&tanggal=${k.tanggal}`;

/** Rekap singkat, misalnya "18 hadir, 2 tidak". */
const rekap = (k: Kelas) => { const tidak = k.izin + k.sakit + k.alpa; return `${k.hadir} hadir${tidak ? `, ${tidak} tidak` : ''}`; };

/** Satu pertemuan dengan tombol ke absensinya. `guru` = tampilkan nama gurunya (untuk staf). `bolehIsi` = false bila perannya hanya boleh mengubah yang sudah diisi. `dari` = tanggal di daftar kelas, supaya kembali ke sana. */
export function BarisKelas({ k, denganTanggal, guru, bolehIsi = true, dari }: { k: Kelas; denganTanggal?: boolean; guru?: boolean; bolehIsi?: boolean; dari?: string }) {
  return (
    <li>
      <div><strong>{denganTanggal ? tanggalPanjang(k.tanggal) : `${k.jam_mulai}-${k.jam_selesai}`}</strong>
        <span>{k.program} {k.level}, {denganTanggal ? `${k.jam_mulai}-${k.jam_selesai}` : `ruang ${k.ruang}${k.terisi ? '' : `, ${k.siswa || k.peserta} siswa`}`}{guru && `, ${k.guru}`}{k.menggantikan && `, menggantikan ${k.menggantikan}`}</span></div>
      {k.terisi ? <><span className="status approved">Terisi: {rekap(k)}</span><Link className="btn-buka" to={keAbsensi(k)} state={{ dari }}>Lihat</Link></>
        : k.ditiadakan ? <span className="status">Ditiadakan</span>
        : k.peserta === 0 ? <span className="muted">Belum ada siswa</span>
        : !bolehIsi ? <span className="status pending">Belum diisi</span> : <Link className={'btn-buka' + (denganTanggal || k.libur ? '' : ' utama')} to={keAbsensi(k)} state={{ dari }}>Isi absensi</Link>}
    </li>
  );
}

/** Beranda guru: kelas hari ini dan absensi yang tertinggal. */
export function KelasGuru() {
  const [d, setD] = useState<{ hari_ini: Kelas[]; belum: Kelas[] } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api<{ hari_ini: Kelas[]; belum: Kelas[] }>('/dashboard/guru').then(setD).catch((e) => setErr(e.message)); }, []);
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!d) return null;
  return (
    <>
      <section className="panel stack">
        <h2 style={{ margin: 0 }}>Kelas hari ini</h2>
        {d.hari_ini.length === 0 ? <p className="muted" style={{ margin: 0 }}>Tidak ada kelas hari ini. <Link to="/kalender">Lihat kalender</Link></p> : <ul className="kelas-list">{d.hari_ini.map((k) => <BarisKelas key={k.jadwal_id} k={k} />)}</ul>}
      </section>
      {d.belum.length > 0 && (
        <section className="panel stack">
          <h2 style={{ margin: 0 }}>Absensi belum diisi ({d.belum.length})</h2>
          <ul className="kelas-list">{d.belum.map((k) => <BarisKelas key={k.jadwal_id + k.tanggal} k={k} denganTanggal />)}</ul>
          <small className="muted">Pertemuan 14 hari terakhir.</small>
        </section>
      )}
    </>
  );
}

const LANGKAH: [string, string, string, string][] = [
  ['pembayaran', 'Isi nomor rekening atau QRIS', 'Pendaftar melihatnya saat membayar.', '/pengaturan'],
  ['whatsapp', 'Isi nomor WhatsApp admin', 'Dipakai siswa untuk bertanya dan saat lupa password.', '/pengaturan'],
  ['level', 'Buat level', 'Tingkatan belajar di setiap program.', '/level'],
  ['ruang', 'Tambah ruang', 'Kapasitasnya membatasi jumlah siswa per kelas.', '/ruang'],
  ['guru', 'Tambah guru', 'Akun untuk masuk dibuat sekaligus.', '/guru'],
  ['jadwal', 'Buat jadwal', 'Perlu level, ruang, dan guru.', '/jadwal'],
  ['tarif', 'Atur tarif', 'Tagihan biaya kursus memakai tarif ini.', '/tarif'],
  ['buku', 'Tambah buku', 'Bisa dipilih saat siswa mendaftar.', '/buku'],
];

/** Langkah menyiapkan portal. Tercentang sendiri dari datanya dan hilang setelah semuanya selesai. */
export function Persiapan() {
  const [d, setD] = useState<Record<string, boolean> | null>(null);
  useEffect(() => { api<Record<string, boolean>>('/dashboard/persiapan').then(setD).catch(() => {}); }, []);
  if (!d || LANGKAH.every(([k]) => d[k])) return null;
  const beres = LANGKAH.filter(([k]) => d[k]).length;
  return (
    <section className="panel stack">
      <div><h2 style={{ margin: 0 }}>Siapkan portal</h2><p className="muted" style={{ margin: 0 }}>{beres} dari {LANGKAH.length} langkah selesai. Daftar ini hilang setelah semuanya terisi.</p></div>
      <ol className="siap">
        {LANGKAH.map(([k, judul, isi, ke]) => <li key={k} className={d[k] ? 'beres' : ''}>{d[k]
          ? <div><i><Check size={14} aria-label="Selesai" /></i><span>{judul}</span></div>
          : <Link to={ke}><i /><span>{judul}<small>{isi}</small></span><ChevronRight size={18} aria-hidden /></Link>}</li>)}
      </ol>
    </section>
  );
}
