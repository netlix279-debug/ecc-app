import { useEffect, useState } from 'react';
import { ArrowRight, MessageCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { rupiah } from '@ecc/ui';
import { api } from '../api';
import { usePublicInfo, waLink } from '../contact';
import Loading from '../Loading';

interface Program { id: number; name: string }
const LANGKAH: [string, string][] = [
  ['Isi formulir', 'Pilih program dan level. Belum tahu level Bahasa Inggris Anda? Pilih Placement Test.'],
  ['Bayar', 'Pilih tunai, QRIS, atau transfer. Nomor rekening dan jumlahnya tampil di formulir.'],
  ['Masuk ke akun', 'Setelah admin menyetujui, masuk untuk melihat jadwal, tagihan, dan nilai.'],
];

/** Halaman depan untuk calon siswa: program dan cara mendaftar. Harga dan jadwal tampil di formulir setelah levelnya dipilih (keputusan pemilik). */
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
        <p>Pilih program dan daftar dari HP Anda. Biaya dan jadwalnya tampil saat Anda memilih level.</p>
        <div className="row-actions">
          <Link className="btn-link primary besar" to="/daftar">Daftar sekarang <ArrowRight size={18} aria-hidden /></Link>
          {info?.kontak_wa && <a className="btn-link besar" href={waLink(info.kontak_wa, 'Halo admin ECC, saya ingin bertanya tentang kursus.')} target="_blank" rel="noreferrer"><MessageCircle size={18} aria-hidden /> Tanya admin</a>}
        </div>
      </section>

      <section>
        <h2>Pilih program</h2>
        {err ? <div className="alert-load"><p className="error" role="alert">{err}</p><button className="primary" onClick={load}>Coba lagi</button></div> : !d ? <Loading /> : (
          <div className="depan-program">
            {d.programs.map((p) => (
              <article className="card" key={p.id}>
                <h3>{p.name}</h3>
                <Link className="btn-link" to={`/daftar?program=${p.id}`}>Daftar {p.name}</Link>
              </article>
            ))}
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
