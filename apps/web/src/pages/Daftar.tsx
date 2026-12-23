import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RegistrasiForm, type RegInfo, type BiayaResp, type JadwalPublik } from '@ecc/ui';
import { api } from '../api';
import BayarPendaftaran from '../Bayar';
import Loading from '../Loading';

export const SAVED_KEY = 'ecc.pendaftaran';
export interface Saved { kode: string; email: string }
export const loadSaved = (): Saved | null => { try { return JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null'); } catch { return null; } };

export default function Daftar() {
  const [info, setInfo] = useState<RegInfo | null>(null);
  const [loadError, setLoadError] = useState('');
  const [done, setDone] = useState<{ kode: string; total: number; email: string; metode: string; bukti: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [jadwal, setJadwal] = useState<JadwalPublik[]>();
  const [sp] = useSearchParams();
  // tanpa jadwal pun formulir tetap bisa diisi, jadi kegagalannya diabaikan
  useEffect(() => { api<{ programs: { jadwal: JadwalPublik[] }[] }>('/public/program').then((r) => setJadwal(r.programs.flatMap((p) => p.jadwal))).catch(() => {}); }, []);
  const load = () => { setLoadError(''); api<RegInfo>('/public/info').then(setInfo).catch((e) => setLoadError(e.message)); };
  useEffect(load, []);

  if (done) {
    const status = `/status?kode=${encodeURIComponent(done.kode)}&email=${encodeURIComponent(done.email)}`;
    const copy = async () => { try { await navigator.clipboard.writeText(done.kode); setCopied(true); } catch { /* browser menolak: kode tetap terlihat */ } };
    const perluBayar = done.total > 0 && !done.bukti;
    return (
      <div className="card">
        <h2>Pendaftaran terkirim</h2>
        <p>Simpan kode pendaftaran Anda. Kode ini dibutuhkan untuk cek status.</p>
        <p><strong className="kode">{done.kode}</strong> <button type="button" onClick={copy}>{copied ? 'Tersalin ✓' : 'Salin kode'}</button></p>
        {perluBayar ? (
          <>
            <h3>Langkah berikutnya: pembayaran</h3>
            <BayarPendaftaran kode={done.kode} email={done.email} key={done.metode} total={done.total} metode={done.metode} onTerkirim={(metode, bukti) => { setDone({ ...done, metode, bukti }); if (bukti) window.scrollTo({ top: 0 }); }} />
            <p className="muted">Belum bisa bayar sekarang? Buka halaman Cek status kapan saja untuk melihat nomor rekening atau mengganti cara bayar.</p>
          </>
        ) : <p className="banner good">{done.total > 0 ? 'Bukti pembayaran sudah kami terima. Admin akan memeriksanya.' : 'Tidak ada yang perlu dibayar. Admin akan memeriksa pendaftaran Anda.'}</p>}
        <p className="muted">Setelah disetujui, masuk dengan email dan password yang Anda buat. Kami tidak mengirim email, jadi cek status secara berkala.</p>
        <Link className={'btn-link' + (perluBayar ? '' : ' primary')} to={status}>Cek status pendaftaran</Link>
      </div>
    );
  }
  if (!info) return <div className="card">{loadError ? <div className="alert-load"><p className="error" role="alert" style={{ margin: 0 }}>{loadError}</p><button className="primary" onClick={load}>Coba lagi</button></div> : <Loading />}</div>;
  return (
    <div className="card">
      <h2>Formulir pendaftaran siswa baru</h2>
      <RegistrasiForm mode="publik" info={info} jadwal={jadwal} programAwal={Number(sp.get('program')) || undefined} draf="ecc.pendaftaran.draf" loadBiaya={(p) => api<BiayaResp>(`/public/biaya?picks=${p.map((x) => `${x.program_id}:${x.level_id}`).join(',')}`)} onSubmit={async (body) => {
        const r = await api<{ kode: string; biaya: number; total?: number }>('/public/registrasi', { method: 'POST', body: JSON.stringify(body) });
        const email = String(body.email ?? '');
        try { localStorage.setItem(SAVED_KEY, JSON.stringify({ kode: r.kode, email })); } catch { /* penyimpanan tidak tersedia */ }
        setDone({ kode: r.kode, total: r.total ?? r.biaya, email, metode: String(body.metode ?? ''), bukti: !!body.bukti });
        window.scrollTo({ top: 0 });
      }} />
    </div>
  );
}
