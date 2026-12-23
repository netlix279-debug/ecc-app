import { useEffect, useState } from 'react';
import { ArrowRight, MessageCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { JadwalLevel, rupiah, type JadwalPublik } from '@ecc/ui';
import { api } from '../api';
import { usePublicInfo, waLink } from '../contact';
import Loading from '../Loading';

interface Program { id: number; code: string; name: string; mulai: number | null; paket: boolean; jadwal: JadwalPublik[] }
const LANGKAH: [string, string][] = [
  ['Isi formulir', 'Pilih program dan level. Belum tahu level Bahasa Inggris Anda? Pilih Placement Test.'],
  ['Bayar', 'Pilih tunai, QRIS, atau transfer. Nomor rekening dan jumlahnya tampil di formulir.'],
  ['Masuk ke akun', 'Setelah admin menyetujui, masuk untuk melihat jadwal, tagihan, dan nilai.'],
];

/** Halaman depan untuk calon siswa: program, harga mulai, pilihan jadwal, dan cara mendaftar. */
export default function Depan() {
  const [d, setD] = useState<{ biaya_registrasi: number; programs: Program[] } | null>(null);
  const [err, setErr] = useState('');
  const info = usePublicInfo();
  const load = () => { setErr(''); api<{ biaya_registrasi: number; programs: Program[] }>('/public/program').then(setD).catch((e) => setErr(e.message)); };
  useEffect(load, []);
  return (
    <div className="depan">
      <section className="depan-hero">
        <h1>Kursus di ECC</h1>
        <p>Lihat program, harga, dan jadwalnya, lalu daftar dari HP Anda.</p>
        <div className="row-actions">
          <Link className="btn-link primary besar" to="/daftar">Daftar sekarang <ArrowRight size={18} aria-hidden /></Link>
          {info?.kontak_wa && <a className="btn-link besar" href={waLink(info.kontak_wa, 'Halo admin ECC, saya ingin bertanya tentang kursus.')} target="_blank" rel="noreferrer"><MessageCircle size={18} aria-hidden /> Tanya admin</a>}
        </div>
      </section>

      <section>
        <h2>Pilih program</h2>
        {err ? <div className="alert-load"><p className="error" role="alert">{err}</p><button className="primary" onClick={load}>Coba lagi</button></div> : !d ? <Loading /> : (
          <div className="depan-program">
            {d.programs.map((p) => {
              const level = [...new Set(p.jadwal.map((j) => j.level))];
              return (
                <article className="card" key={p.id}>
                  <h3>{p.name}</h3>
                  {p.mulai !== null
                    ? <p className="harga"><span className="muted">Mulai</span> <strong>{rupiah(p.mulai)}</strong> <span className="muted">per bulan</span>{p.paket && <small className="muted">Tersedia harga paket beberapa bulan</small>}</p>
                    : <p className="muted">Tanyakan harganya ke admin.</p>}
                  {level.length > 0 ? (
                    <details>
                      <summary>Lihat hari dan jam kelas</summary>
                      {level.map((l) => <div key={l}><strong>{l}</strong><JadwalLevel jadwal={p.jadwal.filter((j) => j.level === l)} /></div>)}
                    </details>
                  ) : <p className="muted">Jadwal kelas belum dibuka.</p>}
                  <Link className="btn-link" to={`/daftar?program=${p.id}`}>Daftar {p.name}</Link>
                </article>
              );
            })}
          </div>
        )}
        {d && d.biaya_registrasi > 0 && <p className="muted">Biaya registrasi {rupiah(d.biaya_registrasi)}, dibayar sekali saat mendaftar. Buku tidak termasuk dan boleh dipilih saat mendaftar.</p>}
      </section>

      <section>
        <h2>Cara mendaftar</h2>
        <ol className="depan-langkah">{LANGKAH.map(([j, i]) => <li key={j}><strong>{j}</strong><span>{i}</span></li>)}</ol>
        <p className="muted">Sudah mendaftar? <Link to="/status">Cek status pendaftaran</Link>. Butuh bantuan? <Link to="/bantuan">Buka halaman Bantuan</Link>.</p>
      </section>
    </div>
  );
}
