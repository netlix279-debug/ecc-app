import { useEffect, useState } from 'react';
import { Bell, CalendarDays, Receipt, UserRound } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { PRIVAT_PERTEMUAN, PRIVAT_SISA_INGAT, tandaPrivat } from '@ecc/shared';
import { hariIniWib, ketTempo, rupiah, selisihHari, tanggalPanjang, useRealtime, type EntriKalender } from '@ecc/ui';
import { api } from '../api';
import Loading from '../Loading';
import { InfoCuti } from './Cuti';
import type { T } from './Tagihan';

interface Privat { id: string; program: string; level: string; dibeli: number; terpakai: number; sisa: number; belum_lunas: number | null; harga: number | null; bisa_beli: boolean }
interface Isi { privat: Privat[]; kelas: EntriKalender | null; ujian: EntriKalender | null; tagihan: T[]; nTagihan: number; sisa: number; pesan: number }
const jamWib = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(11, 16);

async function muat(): Promise<Isi> {
  const hari = hariIniWib();
  const sampai = new Date(Date.parse(hari) + 30 * 864e5).toISOString().slice(0, 10);
  const [k, t, p, v] = await Promise.all([
    api<{ items: EntriKalender[] }>(`/kalender?dari=${hari}&sampai=${sampai}`),
    api<{ items: T[]; total: number; total_sisa: number }>('/keuangan/tagihan?status=belum_lunas&pageSize=3'),
    api<{ belum_dibaca: number }>('/pesan/inbox?page=1'),
    api<{ items: Privat[] }>('/keuangan/privat'),
  ]);
  const kini = jamWib();
  // kelas yang sudah selesai hari ini dan kelas yang libur dilewati
  const kelas = k.items.filter((x) => x.tipe === 'kelas' && !x.libur && (x.tanggal > hari || (x.jam?.slice(6) ?? '99') > kini))
    .sort((a, b) => (a.tanggal + a.jam).localeCompare(b.tanggal + b.jam))[0] ?? null;
  const ujian = k.items.find((x) => x.terdaftar && (x.tanggal > hari || (x.jam?.slice(6) ?? '99') > kini)) ?? null;
  return { kelas, ujian, tagihan: t.items, nTagihan: t.total, sisa: t.total_sisa, pesan: p.belum_dibaca, privat: v.items };
}

/** Sisa pertemuan kelas privat, dan pembelian paket berikutnya saat hampir habis. */
function KartuPrivat({ p }: { p: Privat }) {
  const nav = useNavigate();
  const [tanya, setTanya] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const beli = async () => {
    setBusy(true); setErr('');
    try { await api(`/keuangan/privat/${p.id}/beli`, { method: 'POST' }); nav('/akun/tagihan'); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const habis = p.sisa <= PRIVAT_SISA_INGAT;
  return (
    <article>
      <h2 className="sub"><UserRound size={18} aria-hidden />{tandaPrivat(true, p.level) && 'Kelas privat '}{p.program} {p.level}</h2>
      <p className="beranda-utama">{p.sisa > 0 ? `Sisa ${p.sisa} pertemuan` : 'Paket sudah habis'}</p>
      <p>Sudah hadir {p.terpakai} dari {p.dibeli} pertemuan. Pertemuan yang tidak dihadiri tidak hangus dan dijadwal ulang.</p>
      {p.belum_lunas !== null ? <><p>Paket terakhir belum lunas: <strong>{rupiah(p.belum_lunas)}</strong>.</p><Link to="/akun/tagihan">Bayar tagihan</Link></>
        : habis && !p.bisa_beli ? <p>Hubungi admin untuk membeli paket berikutnya.</p>
        : p.bisa_beli && (tanya ? <>
          <p>Beli {PRIVAT_PERTEMUAN} pertemuan berikutnya{p.harga ? <> seharga <strong>{rupiah(p.harga)}</strong></> : ' (gratis)'}? Tagihannya dibuat sekarang.</p>
          <div className="rf-actions"><button className="primary" disabled={busy} onClick={beli}>{busy ? 'Memproses…' : 'Ya, buat tagihan'}</button><button disabled={busy} onClick={() => setTanya(false)}>Batal</button></div>
        </> : <><p>Beli paket berikutnya supaya kelas tidak terputus.</p><button className="primary" onClick={() => setTanya(true)}>Beli paket berikutnya</button></>)}
      {err && <p className="error" role="alert">{err}</p>}
    </article>
  );
}

/** Beranda siswa: kelas berikutnya, yang perlu dibayar, dan pesan baru. */
export default function Beranda() {
  const [d, setD] = useState<Isi | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { muat().then(setD).catch((e) => setErr(e.message)); }, []);
  useRealtime(['keuangan', 'cuti', 'pesan', 'kalender', 'pertemuan', 'siswa', 'ujian'], () => { muat().then(setD).catch(() => {}); });
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!d) return <Loading />;
  const { kelas, ujian } = d;
  const lagi = kelas ? selisihHari(kelas.tanggal) : 0;
  return (
    <section className="beranda">
      <h1>Home</h1>
      <InfoCuti />
      {d.privat.map((p) => <KartuPrivat key={p.id} p={p} />)}
      <article>
        <h2 className="sub"><CalendarDays size={18} aria-hidden />Kelas berikutnya</h2>
        {kelas ? (
          <>
            <p className="beranda-utama">{lagi === 0 ? 'Hari ini' : lagi === 1 ? 'Besok' : tanggalPanjang(kelas.tanggal)}, {kelas.jam?.replace(/:/g, '.')}</p>
            <p>{kelas.judul}. {kelas.keterangan}.{kelas.catatan ? ` ${kelas.catatan}.` : ''}</p>
          </>
        ) : <p className="muted">Belum ada kelas dalam 30 hari ke depan. Jadwal muncul di sini setelah diatur admin.</p>}
        {ujian && <p><strong>{ujian.judul}</strong><br />{tanggalPanjang(ujian.tanggal)}{ujian.jam ? `, ${ujian.jam.replace(/:/g, '.')}` : ''}. {ujian.keterangan}.</p>}
        <Link to="/akun/kalender">Lihat kalender</Link>
      </article>
      <article>
        <h2 className="sub"><Receipt size={18} aria-hidden />Perlu dibayar</h2>
        {d.tagihan.length === 0 ? <p className="muted">Tidak ada tagihan yang perlu dibayar.</p> : (
          <>
            <p className="beranda-utama">{rupiah(d.sisa)}</p>
            <ul>{d.tagihan.map((t) => <li key={t.id}><span>{t.deskripsi}{selisihHari(t.jatuh_tempo) < 0 && <> <span className="pill terlambat">Terlambat</span></>}<small className="muted">{t.klaim_status === 'pending' ? 'Pembayaran sedang diperiksa admin' : `Jatuh tempo ${ketTempo(t.jatuh_tempo) || tanggalPanjang(t.jatuh_tempo)}`}</small></span><b>{rupiah(t.sisa)}</b></li>)}</ul>
          </>
        )}
        <Link className={d.tagihan.length ? 'btn-link primary' : ''} to="/akun/tagihan">{d.tagihan.length ? 'Bayar tagihan' : 'Lihat riwayat tagihan'}</Link>
      </article>
      <article>
        <h2 className="sub"><Bell size={18} aria-hidden />Pesan</h2>
        <p>{d.pesan > 0 ? <strong>{d.pesan} pesan baru</strong> : <span className="muted">Tidak ada pesan baru.</span>}</p>
        <Link to="/akun/pesan">Buka pesan</Link>
      </article>
    </section>
  );
}
