import { ChevronRight, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { hariIniWib } from '@ecc/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAlert } from './alert';
import { ANTREAN_ITEMS, useAntrean } from './antrean';
import { menonjol, type Laporan, type Menonjol } from './LaporanPrincipal';

const BANYAK = 8;
interface Baris { kunci: string; teks: string; ke: string | false; jumlah?: number; penting?: boolean }

/** Satu daftar untuk semua yang menunggu: pekerjaan dengan jumlahnya, lalu alert, lalu yang menonjol di Laporan Principal bulan ini. */
export default function PerluDikerjakan() {
  const { allowed } = useAuth();
  const antrean = useAntrean();
  const alert = useAlert();
  const [laporan, setLaporan] = useState<Menonjol[]>([]);
  const [semua, setSemua] = useState(false);
  const lihatLaporan = allowed('dashboard_principal', 'read');
  useEffect(() => { if (lihatLaporan) api<Laporan>(`/dashboard/principal?bulan=${hariIniWib().slice(0, 7)}`, { diam: true }).then((d) => setLaporan(menonjol(d, true))).catch(() => {}); }, [lihatLaporan]);
  if (!antrean) return null;
  const baris: Baris[] = [
    ...ANTREAN_ITEMS.filter(([k]) => antrean[k] > 0).map(([k, teks, ke]) => ({ kunci: k, teks, ke, jumlah: antrean[k] })),
    ...alert.map((x) => ({ kunci: x.kunci, teks: x.teks, ke: x.ke, penting: x.penting })),
    // absensi yang belum diisi sudah ada di atas bagi yang mengisinya
    ...laporan.filter((x) => !(x.modul === 'absensi' && x.teks.includes('belum diisi') && antrean.absensi > 0)).map((x) => ({ kunci: x.teks, teks: x.teks, ke: allowed(x.modul, 'read') && x.ke })),
  ];
  const isi = (b: Baris) => <>{b.jumlah ? <b className="jumlah">{b.jumlah > 99 ? '99+' : b.jumlah}</b> : <TriangleAlert size={18} aria-hidden />}<span>{b.teks}</span></>;
  return (
    <section className="panel stack">
      <h2 style={{ margin: 0 }}>Perlu dikerjakan</h2>
      {baris.length === 0 ? <p className="muted" style={{ margin: 0 }}>Semua beres. Tidak ada yang menunggu.</p>
        : <ul className="alert-daftar">{(semua ? baris : baris.slice(0, BANYAK)).map((b) => <li key={b.kunci}>{b.ke ? <Link to={b.ke} className={b.penting ? 'penting' : ''}>{isi(b)}<ChevronRight size={18} className="panah" aria-hidden /></Link> : <div>{isi(b)}</div>}</li>)}</ul>}
      {baris.length > BANYAK && <div><button onClick={() => setSemua(!semua)}>{semua ? 'Tampilkan lebih sedikit' : `Tampilkan semua (${baris.length})`}</button></div>}
    </section>
  );
}
