import { tgl, useRealtime } from '@ecc/ui';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import Kosong from '../components/Kosong';
import Loading from '../components/Loading';
import SlipKertas, { type Slip } from '../components/SlipKertas';
import SlipThrKertas, { type SlipThr } from '../components/SlipThrKertas';

interface Saya { terkunci: boolean; ada: boolean; items: { id: string; jenis: 'gaji' | 'thr'; nama: string; baru: boolean }[]; belum_absensi: { jadwal_id: string; tanggal: string; kelas: string }[] }

/** Slip gaji dan THR milik sendiri. Tidak ada jalan ke slip orang lain dari sini. */
export default function SlipGaji() {
  const [d, setD] = useState<Saya | null>(null);
  const [pilih, setPilih] = useState('');
  const [slip, setSlip] = useState<{ jenis: 'gaji'; isi: Slip } | { jenis: 'thr'; isi: SlipThr } | null>(null);
  const [error, setError] = useState('');
  const muat = () => { api<Saya>('/payroll/saya').then((x) => { setD(x); setError(''); }).catch((e) => setError(e.message)); };
  useEffect(muat, []);
  useRealtime(['payroll', 'absensi', 'access'], muat);
  const id = pilih || d?.items[0]?.id || '', jenis = d?.items.find((x) => x.id === id)?.jenis;
  useEffect(() => {
    setSlip(null);
    if (!id || !jenis) return;
    let live = true;
    (jenis === 'thr' ? api<SlipThr>(`/payroll/saya/thr/${id}`).then((isi) => ({ jenis, isi })) : api<Slip>(`/payroll/saya/${id}`).then((isi) => ({ jenis, isi }))).then((x) => { if (live) { setSlip(x); setError(''); } }).catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [id, jenis]);
  if (!d) return error ? <p className="error" role="alert">{error}</p> : <Loading />;
  return (
    <section className="stack narrow">
      {error && <p className="error" role="alert">{error}</p>}
      {d.belum_absensi.length > 0 && <div className="peringatan stack"><span><strong>{d.belum_absensi.length} pertemuan Anda belum ada absensinya.</strong> Honornya baru bisa dihitung setelah absensinya diisi.</span>
        <ul style={{ margin: 0 }}>{d.belum_absensi.slice(0, 10).map((x) => <li key={x.jadwal_id + x.tanggal}><Link to={`/absensi?jadwal=${x.jadwal_id}&tanggal=${x.tanggal}`}>{x.kelas}, {tgl(x.tanggal)}</Link></li>)}</ul>
        {d.belum_absensi.length > 10 && <span>dan {d.belum_absensi.length - 10} lainnya.</span>}</div>}
      {d.terkunci && d.ada && <div className="panel"><Kosong judul="Slip gaji Anda masih terkunci">Temui HR & Keuangan secara langsung. Setelah memastikan akun ini milik Anda, mereka membuka kuncinya. Slip terkunci untuk akun yang baru, dan setiap kali passwordnya diatur lewat orang lain.</Kosong></div>}
      {!d.ada && <div className="panel"><Kosong judul="Belum ada slip gaji">Slip tampil di sini setelah gaji atau THR-nya disetujui.</Kosong></div>}
      {d.items.length > 0 && <>
        <label className="inline">Slip <select value={id} onChange={(e) => setPilih(e.target.value)}>{d.items.map((x) => <option key={x.id} value={x.id}>{x.nama}{x.baru && x.id !== id ? ' (belum dibaca)' : ''}</option>)}</select></label>
        {slip ? slip.jenis === 'thr' ? <SlipThrKertas s={slip.isi} /> : <SlipKertas s={slip.isi} /> : !error && <Loading />}
        <p className="muted" style={{ margin: 0 }}>Ada yang tidak sesuai? Tanyakan ke HR & Keuangan. Slip yang sudah terbit tidak berubah, jadi perbaikannya masuk di slip gaji bulan berikutnya.</p>
      </>}
    </section>
  );
}
