import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import Loading from '../components/Loading';
import { useSearchParams } from 'react-router-dom';
import { rupiah as rp, tgl } from '@ecc/ui';
import Grafik, { bulanPendek, Peringkat, persen, Stat } from '../components/Grafik';
import DashboardKoordinator from '../components/DashboardKoordinator';
import LaporanPrincipal from '../components/LaporanPrincipal';
import HariIni from '../components/HariIni';
import { labelKategori } from '../kas';
import { METODE_LABEL, type MetodeBayar } from '@ecc/shared';
import { Potong } from '../paging';

const KAT: [string, string][] = [['course_fee', 'Biaya kursus'], ['buku', 'Buku'], ['ujian', 'Ujian / try out'], ['registrasi', 'Registrasi'], ['lainnya', 'Lain-lain']];
type Agg = Record<string, number>;
interface Keu { bulan: string; bulan_ini: { akrual: Agg; kas: Agg }; seri: { bulan: string; akrual: number; kas: number; pengeluaran: number }[]; pengeluaran: { total: number; per_kategori: { kategori: string; total: number }[] }; piutang: { total: number; jumlah_tagihan: number; lewat_jatuh_tempo: { jumlah_tagihan: number; total: number } };
  per_metode: { metode: string; total: number; n: number }[]; per_program: { program: string | null; total: number }[]; umur_tunggakan: { label: string; total: number; tagihan: number }[]; tunggakan_teratas: { nama: string; no_induk: string; total: number; sejak: string }[] }
interface Sis { siswa_aktif: number; siswa_cuti: number; per_program: { program: string; siswa: number }[]; absensi: { hadir: number; izin: number; sakit: number; alpa: number; total: number; persen_hadir: number | null }; nilai_per_level: { program: string; level: string; rata_rata: number; siswa: number }[]; sering_alpa: { nama: string; no_induk: string; alpa: number }[] }
function Keuangan() {
  const { allowed } = useAuth();
  const tagihan = (saring: string) => allowed('tagihan', 'read') && `/tagihan?${saring}`;
  const [bulan, setBulan] = useState(new Date().toISOString().slice(0, 7));
  const [d, setD] = useState<Keu | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api<Keu>(`/dashboard/keuangan?bulan=${bulan}`).then(setD).catch((e) => setErr(e.message)); }, [bulan]);
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!d) return <Loading />;
  const { akrual, kas } = d.bulan_ini;
  return (
    <section className="stack">
      <div className="toolbar"><h2 style={{ margin: 0 }}>Keuangan</h2><label className="inline">Bulan <input type="month" value={bulan} onChange={(e) => e.target.value && setBulan(e.target.value)} /></label></div>
      <div className="stats">
        <Stat label="Pendapatan bulan ini" value={rp(akrual.total ?? 0)} hint="paket dibagi rata per bulan" />
        <Stat label="Uang diterima" ke={tagihan('tab=kwitansi')} value={rp(kas.total ?? 0)} hint="pembayaran yang tercatat bulan ini" />
        <Stat label="Uang keluar" ke={allowed('pengeluaran', 'read') && '/pengeluaran'} value={rp(d.pengeluaran.total)} hint={`sisa ${rp((kas.total ?? 0) - d.pengeluaran.total)} dari uang diterima`} />
        <Stat label="Belum dibayar siswa" ke={tagihan('status=belum_lunas')} value={rp(d.piutang.total)} hint={`${d.piutang.jumlah_tagihan} tagihan belum lunas`} />
        <Stat label="Terlambat dibayar" ke={tagihan('status=terlambat')} value={rp(d.piutang.lewat_jatuh_tempo.total)} hint={`${d.piutang.lewat_jatuh_tempo.jumlah_tagihan} tagihan`} />
      </div>
      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Enam bulan terakhir</h3>
        <Grafik judul="Pendapatan, uang diterima, dan uang keluar enam bulan terakhir" seri={[{ nama: 'Pendapatan', warna: '#2563eb' }, { nama: 'Uang diterima', warna: '#7fb0ff' }, { nama: 'Uang keluar', warna: '#eb6834' }]} tulis={rp} data={d.seri.map((x) => ({ label: bulanPendek(x.bulan), nilai: [x.akrual, x.kas, x.pengeluaran] }))} />
      </div>
      <div className="dua-kolom">
        <div className="panel stack"><h3 style={{ margin: 0 }}>Uang diterima menurut cara bayar</h3><Peringkat tulis={rp} kosong="Belum ada pembayaran bulan ini." data={d.per_metode.map((m) => ({ label: METODE_LABEL[m.metode as MetodeBayar] ?? m.metode, nilai: m.total, ket: `${m.n} pembayaran` }))} /></div>
        <div className="panel stack"><h3 style={{ margin: 0 }}>Uang diterima per program</h3><Peringkat tulis={rp} kosong="Belum ada pembayaran bulan ini." data={d.per_program.map((x) => ({ label: x.program ?? 'Registrasi dan umum', nilai: x.total }))} /></div>
        <div className="panel stack"><h3 style={{ margin: 0 }}>Uang keluar per jenis</h3><Peringkat tulis={rp} kosong="Belum ada pengeluaran bulan ini." data={d.pengeluaran.per_kategori.map((x) => ({ label: labelKategori(x.kategori), nilai: x.total }))} /></div>
        <div className="panel stack"><h3 style={{ margin: 0 }}>Lama tunggakan</h3><Peringkat tulis={rp} kosong="Tidak ada tagihan yang terlambat." data={d.umur_tunggakan.map((x) => ({ label: x.label, nilai: x.total, ket: `${x.tagihan} tagihan` }))} /></div>
        <div className="panel stack"><h3 style={{ margin: 0 }}>Tunggakan terbesar</h3>{d.tunggakan_teratas.length ? <ul className="baris">{d.tunggakan_teratas.map((t) => <li key={t.no_induk}><span>{t.nama}<br /><small className="muted">{t.no_induk}, sejak {tgl(t.sejak)}</small></span><b>{rp(t.total)}</b></li>)}</ul> : <p className="muted" style={{ margin: 0 }}>Tidak ada tagihan yang terlambat.</p>}</div>
      </div>
      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Rincian bulan ini</h3>
        <table>
          <thead><tr><th>Sumber</th><th>Pendapatan</th><th>Uang diterima</th></tr></thead>
          <tbody>
            {KAT.map(([k, l]) => <tr key={k}><td>{l}</td><td className="nw">{rp(akrual[k] ?? 0)}</td><td className="nw">{rp(kas[k] ?? 0)}</td></tr>)}
            <tr><td><strong>Total</strong></td><td className="nw"><strong>{rp(akrual.total ?? 0)}</strong></td><td className="nw"><strong>{rp(kas.total ?? 0)}</strong></td></tr>
          </tbody>
        </table>
        <p className="muted">Pendapatan dihitung pada bulan kursusnya: paket dibagi rata ke bulan-bulannya, buku saat dibeli, ujian pada bulan ujian. Tagihan batal dan diskon tidak dihitung. Uang diterima adalah pembayaran yang tercatat pada bulan itu, untuk tagihan bulan mana pun. Uang keluar adalah pengeluaran yang sudah dibayar. Uang yang dicatat setelah harinya ditutup masuk hari buku berikutnya.</p>
      </div>
    </section>
  );
}

function Siswa({ koordinator }: { koordinator: boolean }) {
  const { allowed } = useAuth();
  const [d, setD] = useState<Sis | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api<Sis>('/dashboard/siswa').then(setD).catch((e) => setErr(e.message)); }, []);
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!d) return <Loading />;
  return (
    <section className="stack">
      <h2 style={{ margin: 0 }}>{koordinator ? 'Kehadiran dan nilai' : 'Siswa'}</h2>
      <div className="stats">
        <Stat label="Siswa aktif" ke={allowed('siswa', 'read') && '/siswa'} value={d.siswa_aktif} hint={d.siswa_cuti > 0 ? `${d.siswa_cuti} sedang cuti` : undefined} />
        <Stat label="Kehadiran 30 hari" ke={allowed('absensi', 'read') && '/absensi'} value={persen(d.absensi.persen_hadir)} hint={`${d.absensi.total} catatan absensi`} />
        <Stat label="Alpa 30 hari" ke={allowed('absensi', 'read') && '/absensi'} value={d.absensi.alpa} />
      </div>
      <div className="dua-kolom">
        <div className="stack">
          {koordinator ? <PerLevel /> : <div className="panel stack"><h3 style={{ margin: 0 }}>Siswa per program</h3><Peringkat kosong="Belum ada data." data={d.per_program.map((p) => ({ label: p.program, nilai: p.siswa }))} /></div>}
          {/* koordinator sudah melihatnya di Tindak lanjut siswa */}
          {!koordinator && <div className="panel">
            <h3 style={{ marginTop: 0 }}>Paling sering alpa (30 hari)</h3>
            <table><thead><tr><th>Siswa</th><th>No. induk</th><th>Alpa</th></tr></thead>
              <tbody>{d.sering_alpa.length === 0 && <tr><td colSpan={3} className="muted">Tidak ada alpa.</td></tr>}{d.sering_alpa.map((a) => <tr key={a.no_induk}><td>{a.nama}</td><td>{a.no_induk}</td><td>{a.alpa}</td></tr>)}</tbody></table>
          </div>}
        </div>
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Rata-rata nilai per level</h3>
          <Potong rows={d.nilai_per_level}>{(isi, pager) => <><table><thead><tr><th>Level</th><th>Rata-rata</th><th>Siswa dinilai</th></tr></thead>
            <tbody>{d.nilai_per_level.length === 0 && <tr><td colSpan={3} className="muted">Belum ada nilai.</td></tr>}{isi.map((n) => <tr key={n.program + n.level}><td>{n.program} {n.level}</td><td>{String(n.rata_rata).replace('.', ',')}</td><td>{n.siswa}</td></tr>)}</tbody></table>{pager}</>}</Potong>
        </div>
      </div>
    </section>
  );
}

function PerLevel() {
  const [d, setD] = useState<{ program: string; level: string; siswa: number }[]>([]);
  useEffect(() => { api<{ siswa_per_level: typeof d | null }>('/dashboard/ringkasan').then((x) => setD(x.siswa_per_level ?? [])).catch(() => {}); }, []);
  return <div className="panel stack"><h3 style={{ margin: 0 }}>Siswa per level</h3><Peringkat data={d.map((s) => ({ label: `${s.program} ${s.level}`, nilai: s.siswa }))} kosong="Belum ada siswa." /></div>;
}

type Tab = 'hari' | 'siswa' | 'keuangan' | 'laporan';
/** Beranda memuat pekerjaan hari ini, urutannya sama untuk semua peran. Grafik dan tabel panjang ada di tab laporannya, sesuai hak akses. */
export default function Dashboard() {
  const { user, allowed } = useAuth();
  const [sp, setSp] = useSearchParams();
  const koordinator = allowed('dashboard_koordinator', 'read');
  const tabs: [Tab, string][] = [
    ['hari', 'Hari ini'],
    ...(allowed('dashboard_siswa', 'read') || koordinator ? [['siswa', 'Siswa'] as [Tab, string]] : []),
    ...(allowed('dashboard_keuangan', 'read') ? [['keuangan', 'Keuangan'] as [Tab, string]] : []),
    ...(allowed('dashboard_principal', 'read') ? [['laporan', 'Laporan Principal'] as [Tab, string]] : []),
  ];
  const tab = tabs.find(([k]) => k === sp.get('tab'))?.[0] ?? 'hari';
  return (
    <div className="stack">
      <h2 className="tanpa-cetak" style={{ margin: 0 }}>Halo, {user?.name}</h2>
      {tabs.length > 1 && <div className="tabs tanpa-cetak" role="tablist" aria-label="Isi beranda">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setSp(k === 'hari' ? {} : { tab: k })}>{l}</button>)}
      </div>}
      {tab === 'laporan' ? <LaporanPrincipal /> : tab === 'keuangan' ? <Keuangan /> : tab === 'siswa' ? <>
        {koordinator && <DashboardKoordinator />}
        {allowed('dashboard_siswa', 'read') && <Siswa koordinator={koordinator} />}
      </> : <HariIni />}
    </div>
  );
}
