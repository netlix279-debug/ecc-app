import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RegistrasiForm, useDataPendaftaran } from '@ecc/ui';
import { api } from '../api';
import BayarPendaftaran from '../Bayar';
import Loading from '../Loading';

export const SAVED_KEY = 'ecc.pendaftaran';
export interface Saved { kode: string; email: string }
export const loadSaved = (): Saved | null => { try { return JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null'); } catch { return null; } };

export default function Daftar() {
  const { info, jadwal, sekolah, loadBiaya, error: loadError, muat } = useDataPendaftaran(api);
  const [done, setDone] = useState<{ kode: string; total: number; email: string; metode: string; bukti: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [sp] = useSearchParams();

  if (done) {
    const status = `/status?kode=${encodeURIComponent(done.kode)}&email=${encodeURIComponent(done.email)}`;
    const copy = async () => { try { await navigator.clipboard.writeText(done.kode); setCopied(true); } catch { /* browser menolak: kode tetap terlihat */ } };
    const perluBayar = done.total > 0 && !done.bukti;
    return (
      <div className="card">
        <h1>Pendaftaran terkirim</h1>
        <p>Simpan kode pendaftaran Anda. Kode ini dibutuhkan untuk cek status.</p>
        <p><strong className="kode">{done.kode}</strong> <button type="button" onClick={copy}>{copied ? 'Tersalin ✓' : 'Salin kode'}</button></p>
        {perluBayar ? (
          <>
            <h2 className="sub">Langkah berikutnya: pembayaran</h2>
            <BayarPendaftaran kode={done.kode} email={done.email} key={done.metode} total={done.total} metode={done.metode} onTerkirim={(metode, bukti) => { setDone({ ...done, metode, bukti }); if (bukti) window.scrollTo({ top: 0 }); }} />
            <p className="muted">Belum bisa bayar sekarang? Buka halaman Cek status kapan saja untuk melihat nomor rekening atau mengganti cara bayar.</p>
          </>
        ) : <p className="banner good">{done.total > 0 ? 'Bukti pembayaran sudah kami terima. Admin akan memeriksanya.' : 'Tidak ada yang perlu dibayar. Admin akan memeriksa pendaftaran Anda.'}</p>}
        <p className="muted">Setelah disetujui, masuk dengan password yang Anda buat dan email yang tampil di Cek status. Kami tidak mengirim email, jadi cek status secara berkala.</p>
        <Link className={'btn-link' + (perluBayar ? '' : ' primary')} to={status}>Cek status pendaftaran</Link>
      </div>
    );
  }
  if (!info) return <div className="card">{loadError ? <div className="alert-load"><p className="error" role="alert" style={{ margin: 0 }}>{loadError}</p><button className="primary" onClick={muat}>Coba lagi</button></div> : <Loading />}</div>;
  return (
    <div className="card">
      <h1>Formulir pendaftaran siswa baru</h1>
      <RegistrasiForm mode="publik" info={info} jadwal={jadwal} sekolah={sekolah} programAwal={Number(sp.get('program')) || undefined} draf="ecc.pendaftaran.draf" loadBiaya={loadBiaya} onSubmit={async (body) => {
        const r = await api<{ kode: string; biaya: number; total?: number }>('/public/registrasi', { method: 'POST', body: JSON.stringify(body) });
        const email = String(body.email ?? '');
        try { localStorage.setItem(SAVED_KEY, JSON.stringify({ kode: r.kode, email })); } catch { /* penyimpanan tidak tersedia */ }
        setDone({ kode: r.kode, total: r.total ?? r.biaya, email, metode: String(body.metode ?? ''), bukti: !!body.bukti });
        window.scrollTo({ top: 0 });
      }} />
    </div>
  );
}
