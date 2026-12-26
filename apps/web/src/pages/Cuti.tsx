import { bulanBebasCuti } from '@ecc/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { bulanLabel, hariIniWib, tgl, useRealtime } from '@ecc/ui';
import { api } from '../api';
import Field from '../Field';
import { useForm } from '../form';
import Loading from '../Loading';

interface C {
  id: string; bulan_mulai: string; lama: number; status: 'pending' | 'approved' | 'rejected' | 'cancelled'; tanggal_mulai: string; tanggal_kembali: string | null;
  nonaktif: boolean; daftar_ulang: boolean; batas: string; pilihan_kembali: string[]; bisa_batal: boolean; alasan: string; reason: string | null;
}
interface Isi { items: C[]; mulai_min: string; mulai_maks: string; maks_bulan: number }

const tambahBulan = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const sehariSebelum = (iso: string) => new Date(Date.parse(iso) - 864e5).toISOString().slice(0, 10);
const bulanCuti = (c: { bulan_mulai: string; lama: number }) => (c.lama === 0 ? 'tidak ada' : c.lama === 1 ? bulanLabel(c.bulan_mulai) : `${bulanLabel(c.bulan_mulai)} s.d. ${bulanLabel(tambahBulan(c.bulan_mulai, c.lama - 1))}`);
const baris = { display: 'flex', flexWrap: 'wrap', gap: 10 } as const;
const muat = () => api<Isi>('/cuti/siswa/saya');
/** Cuti yang disetujui dan belum ada tanggal masuk laginya. */
const terbuka = (d: Isi) => d.items.find((c) => c.status === 'approved' && !c.nonaktif && (!c.tanggal_kembali || c.tanggal_kembali > hariIniWib()));

function useCuti() {
  const [d, setD] = useState<Isi | null>(null);
  const [err, setErr] = useState('');
  const segarkan = () => muat().then((x) => { setD(x); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { segarkan(); }, []);
  useRealtime(['cuti', 'siswa'], segarkan);
  return { d, err, segarkan };
}

const teks = (c: C) => (c.tanggal_kembali ? `Anda masuk lagi mulai ${tgl(c.tanggal_kembali)}.`
  : hariIniWib() < c.tanggal_mulai ? `Cuti Anda mulai ${tgl(c.tanggal_mulai)}.`
  : `Anda sedang cuti. Tekan Masuk lagi paling lambat ${tgl(sehariSebelum(c.batas))}. Lewat tanggal itu akun menjadi nonaktif.`);

/** Pengingat di Beranda selama cuti. Gagal memuat tidak mengganggu Beranda. */
export function InfoCuti() {
  const { d } = useCuti();
  const c = d && terbuka(d);
  return c ? <p className="banner warn" role="status">{teks(c)} <Link to="/akun/cuti">Buka halaman Cuti</Link></p> : null;
}

const STATUS = { pending: ['Menunggu', ''], approved: ['Disetujui', 'lunas'], rejected: ['Ditolak', 'terlambat'], cancelled: ['Dibatalkan', 'netral'] } as const;

export default function Cuti() {
  const { d, err, segarkan } = useCuti();
  const fm = useForm();
  const [f, setF] = useState({ tanggal_mulai: '', lama: 1, alasan: '' });
  const [msg, setMsg] = useState('');
  const [masuk, setMasuk] = useState('');
  const [yakinBatal, setYakinBatal] = useState(false);
  const [galat, setGalat] = useState('');
  const [busy, setBusy] = useState(false);
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!d) return <Loading />;
  const c = d.items.find((x) => x.status === 'pending') ?? terbuka(d);
  const kirim = async (url: string, body: object | undefined, ok: string) => {
    setBusy(true); setGalat(''); setMsg('');
    try { await api(url, { method: 'POST', body: body && JSON.stringify(body) }); setMsg(ok); setMasuk(''); setYakinBatal(false); } catch (e) { setGalat((e as Error).message); } finally { setBusy(false); segarkan(); }
  };
  const ajukan = fm.submit(async () => {
    await api('/cuti/siswa', { method: 'POST', body: JSON.stringify(f) });
    setMsg(''); setF({ tanggal_mulai: '', lama: 1, alasan: '' }); segarkan();
  });
  const riwayat = d.items.filter((x) => x !== c);
  return (
    <section className="stack-web">
      <h1 style={{ margin: 0 }}>Cuti</h1>
      {msg && <p className="banner good" role="status">{msg}</p>}
      {galat && <p className="error" role="alert">{galat}</p>}
      {c && (
        <div className="card">
          <h2 className="sub" style={{ marginTop: 0 }}>Cuti mulai {tgl(c.tanggal_mulai)} <span className={`pill ${STATUS[c.status][1]}`}>{STATUS[c.status][0]}</span></h2>
          <p className="muted" style={{ margin: 0 }}>Bebas biaya kursus: {bulanCuti(c)}</p>
          <p>{c.status === 'pending' ? 'Pengajuan terkirim dan menunggu persetujuan admin. Hasilnya muncul di halaman ini. Selama belum disetujui, kelas dan tagihan berjalan seperti biasa.' : teks(c)}</p>
          {c.pilihan_kembali.length > 0 && !masuk && <div className="actions" style={baris}>{c.pilihan_kembali.map((t) => <button key={t} className="primary" onClick={() => setMasuk(t)}>Masuk lagi {t === hariIniWib() ? 'hari ini' : tgl(t)}</button>)}</div>}
          {masuk && <div className="result">
            <p>Masuk lagi mulai {tgl(masuk)}? Biaya kursus {bulanLabel(masuk)} ditagihkan penuh, kecuali sudah Anda bayar sebelumnya.</p>
            <div className="actions" style={baris}><button className="primary" disabled={busy} onClick={() => kirim(`/cuti/siswa/${c.id}/kembali`, { tanggal: masuk }, 'Selamat belajar lagi. Jadwal Anda ada di Kalender.')}>Ya, masuk lagi</button><button onClick={() => setMasuk('')}>Batal</button></div>
          </div>}
          {c.bisa_batal && (yakinBatal
            ? <div className="result"><p>Batalkan cuti ini? Kelas dan tagihan berjalan seperti biasa.</p><div className="actions" style={baris}><button className="primary" disabled={busy} onClick={() => kirim(`/cuti/siswa/${c.id}/batal`, undefined, 'Cuti dibatalkan.')}>Ya, batalkan cuti</button><button onClick={() => setYakinBatal(false)}>Tidak jadi</button></div></div>
            : <button onClick={() => setYakinBatal(true)}>Batalkan cuti</button>)}
        </div>
      )}
      {!c && (
        <form className="card" onSubmit={ajukan} noValidate>
          <h2 className="sub" style={{ marginTop: 0 }}>Ajukan cuti</h2>
          <ul className="muted" style={{ paddingLeft: 20 }}>
            <li>Cuti boleh mulai tanggal berapa pun. Bila mulai di tengah bulan, bulan itu tetap ditagih penuh.</li>
            <li>Bebas biaya kursus mulai tanggal 1 berikutnya, paling lama {d.maks_bulan} bulan.</li>
            <li>Paket atau bulan yang sudah dibayar tidak hangus. Masa berlakunya mundur sebanyak bulan bebas biaya.</li>
            <li>Tekan Masuk lagi di halaman ini saat siap belajar. Bila belum masuk lagi setelah {d.maks_bulan} bulan bebas biaya habis, akun menjadi nonaktif dan biaya pendaftaran harus dibayar lagi.</li>
          </ul>
          <div className="grid">
            <Field label="Mulai cuti" name="tanggal_mulai" error={fm.errors.tanggal_mulai}><input type="date" required min={d.mulai_min} max={d.mulai_maks} value={f.tanggal_mulai} onChange={(e) => setF({ ...f, tanggal_mulai: e.target.value })} /></Field>
            <Field label="Lama bebas biaya" name="lama" error={fm.errors.lama}><select value={f.lama} onChange={(e) => setF({ ...f, lama: Number(e.target.value) })}>{Array.from({ length: d.maks_bulan }, (_, i) => <option key={i} value={i + 1}>{i + 1} bulan</option>)}</select></Field>
          </div>
          {f.tanggal_mulai && <p className="banner warn" role="status">{!f.tanggal_mulai.endsWith('-01') && `${bulanLabel(f.tanggal_mulai)} tetap ditagih penuh. `}Bebas biaya {bulanCuti({ bulan_mulai: bulanBebasCuti(f.tanggal_mulai), lama: f.lama })}. Masuk lagi paling lambat {tgl(sehariSebelum(tambahBulan(bulanBebasCuti(f.tanggal_mulai), d.maks_bulan)))}.</p>}
          <Field label="Alasan" name="alasan" error={fm.errors.alasan}><textarea rows={2} required minLength={3} maxLength={300} value={f.alasan} onChange={(e) => setF({ ...f, alasan: e.target.value })} /></Field>
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <button className="primary" disabled={fm.busy}>Ajukan cuti</button>
        </form>
      )}
      {riwayat.length > 0 && <div className="card"><h2 className="sub" style={{ marginTop: 0 }}>Riwayat</h2>
        <ul className="kw-daftar">{riwayat.map((x) => <li key={x.id}><span><strong>Mulai {tgl(x.tanggal_mulai)}</strong>{x.reason ? `Alasan penolakan: ${x.reason}` : x.tanggal_kembali ? `Masuk lagi ${tgl(x.tanggal_kembali)}` : x.alasan}</span><span className={`pill ${STATUS[x.status][1]}`}>{STATUS[x.status][0]}</span></li>)}</ul></div>}
    </section>
  );
}
