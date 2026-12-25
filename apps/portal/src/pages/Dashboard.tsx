import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import Loading from '../components/Loading';
import { Link } from 'react-router-dom';
import { rupiah as rp, tgl } from '@ecc/ui';
import { KelasGuru, Persiapan } from '../components/BerandaPeran';
import Grafik, { bulanPendek, Peringkat, persen, Stat } from '../components/Grafik';
import DashboardKoordinator from '../components/DashboardKoordinator';
import LaporanPrincipal from '../components/LaporanPrincipal';
import Ringkasan from '../components/Ringkasan';
import { METODE_LABEL, type MetodeBayar } from '@ecc/shared';
import { DaftarAlert } from '../components/alert';
import { ANTREAN_ITEMS, useAntrean } from '../components/antrean';

const KAT: [string, string][] = [['course_fee', 'Biaya kursus'], ['buku', 'Buku'], ['ujian', 'Ujian / try out'], ['registrasi', 'Registrasi'], ['lainnya', 'Lain-lain']];
type Agg = Record<string, number>;
interface Keu { bulan: string; bulan_ini: { akrual: Agg; kas: Agg }; seri: { bulan: string; akrual: number; kas: number }[]; piutang: { total: number; jumlah_tagihan: number; lewat_jatuh_tempo: { jumlah_tagihan: number; total: number } };
  per_metode: { metode: string; total: number; n: number }[]; per_program: { program: string | null; total: number }[]; umur_tunggakan: { label: string; total: number; tagihan: number }[]; tunggakan_teratas: { nama: string; no_induk: string; total: number; sejak: string }[] }
interface Sis { siswa_aktif: number; siswa_cuti: number; per_program: { program: string; siswa: number }[]; registrasi_menunggu: number | null; absensi: { hadir: number; izin: number; sakit: number; alpa: number; total: number; persen_hadir: number | null }; nilai_per_level: { program: string; level: string; rata_rata: number; siswa: number }[]; sering_alpa: { nama: string; no_induk: string; alpa: number }[] }
function Keuangan() {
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
        <Stat label="Uang diterima" value={rp(kas.total ?? 0)} hint="pembayaran yang tercatat bulan ini" />
        <Stat label="Belum dibayar siswa" value={rp(d.piutang.total)} hint={`${d.piutang.jumlah_tagihan} tagihan belum lunas`} />
        <Stat label="Terlambat dibayar" value={rp(d.piutang.lewat_jatuh_tempo.total)} hint={`${d.piutang.lewat_jatuh_tempo.jumlah_tagihan} tagihan`} />
      </div>
      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Enam bulan terakhir</h3>
        <Grafik judul="Pendapatan dan uang diterima enam bulan terakhir" seri={[{ nama: 'Pendapatan', warna: '#2563eb' }, { nama: 'Uang diterima', warna: '#7fb0ff' }]} tulis={rp} data={d.seri.map((x) => ({ label: bulanPendek(x.bulan), nilai: [x.akrual, x.kas] }))} />
      </div>
      <div className="dua-kolom">
        <div className="panel stack"><h3 style={{ margin: 0 }}>Uang diterima menurut cara bayar</h3><Peringkat tulis={rp} kosong="Belum ada pembayaran bulan ini." data={d.per_metode.map((m) => ({ label: METODE_LABEL[m.metode as MetodeBayar] ?? m.metode, nilai: m.total, ket: `${m.n} pembayaran` }))} /></div>
        <div className="panel stack"><h3 style={{ margin: 0 }}>Uang diterima per program</h3><Peringkat tulis={rp} kosong="Belum ada pembayaran bulan ini." data={d.per_program.map((x) => ({ label: x.program ?? 'Registrasi dan umum', nilai: x.total }))} /></div>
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
        <p className="muted">Pendapatan dihitung pada bulan kursusnya: paket 4 atau 6 bulan dibagi rata, buku saat dibeli, ujian pada bulan ujian. Tagihan batal dan diskon tidak dihitung. Uang diterima adalah pembayaran yang tercatat pada bulan itu, untuk tagihan bulan mana pun.</p>
      </div>
    </section>
  );
}

function Siswa() {
  const [d, setD] = useState<Sis | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api<Sis>('/dashboard/siswa').then(setD).catch((e) => setErr(e.message)); }, []);
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!d) return <Loading />;
  return (
    <section className="stack">
      <h2 style={{ margin: 0 }}>Siswa</h2>
      <div className="stats">
        <Stat label="Siswa aktif" value={d.siswa_aktif} hint={d.siswa_cuti > 0 ? `${d.siswa_cuti} sedang cuti` : undefined} />
        <Stat label="Kehadiran 30 hari" value={persen(d.absensi.persen_hadir)} hint={`${d.absensi.total} catatan absensi`} />
        {d.registrasi_menunggu !== null && <Stat label="Registrasi menunggu" value={d.registrasi_menunggu} />}
        <Stat label="Alpa 30 hari" value={d.absensi.alpa} />
      </div>
      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Siswa per program</h3>
        <table><thead><tr><th>Program</th><th>Siswa aktif</th></tr></thead>
          <tbody>{d.per_program.length === 0 && <tr><td colSpan={2} className="muted">Belum ada data.</td></tr>}{d.per_program.map((p) => <tr key={p.program}><td>{p.program}</td><td>{p.siswa}</td></tr>)}</tbody></table>
      </div>
      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Rata-rata nilai per level</h3>
        <table><thead><tr><th>Program</th><th>Level</th><th>Rata-rata</th><th>Siswa dinilai</th></tr></thead>
          <tbody>{d.nilai_per_level.length === 0 && <tr><td colSpan={4} className="muted">Belum ada nilai.</td></tr>}{d.nilai_per_level.map((n) => <tr key={n.program + n.level}><td>{n.program}</td><td>{n.level}</td><td>{String(n.rata_rata).replace('.', ',')}</td><td>{n.siswa}</td></tr>)}</tbody></table>
      </div>
      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Paling sering alpa (30 hari)</h3>
        <table><thead><tr><th>Siswa</th><th>No. induk</th><th>Alpa</th></tr></thead>
          <tbody>{d.sering_alpa.length === 0 && <tr><td colSpan={3} className="muted">Tidak ada alpa.</td></tr>}{d.sering_alpa.map((a) => <tr key={a.no_induk}><td>{a.nama}</td><td>{a.no_induk}</td><td>{a.alpa}</td></tr>)}</tbody></table>
      </div>
    </section>
  );
}

function Todo() {
  const a = useAntrean();
  if (!a) return null;
  const rows = ANTREAN_ITEMS.filter(([k]) => a[k] > 0);
  return (
    <section className="stack">
      <h2 style={{ margin: 0 }}>Perlu dikerjakan</h2>
      {rows.length === 0
        ? <p className="todo-empty panel">Semua beres. Tidak ada yang menunggu.</p>
        : <div className="todo">{rows.map(([k, l, to]) => <Link key={k} to={to}><span>{l}</span><strong>{a[k]}</strong></Link>)}</div>}
    </section>
  );
}

/** Isi beranda mengikuti hak akses. Principal, SA, dan Admin punya tab laporan sendiri; Principal langsung membukanya. */
export default function Dashboard() {
  const { user, allowed, hasRole } = useAuth();
  const laporan = allowed('dashboard_principal', 'read');
  const [tab, setTab] = useState<'laporan' | 'harian'>(laporan && !hasRole('SA', 'Admin') ? 'laporan' : 'harian');
  return (
    <div className="stack">
      <h2 className="tanpa-cetak" style={{ margin: 0 }}>Halo, {user?.name}</h2>
      {laporan && <div className="tabs tanpa-cetak" role="tablist" aria-label="Isi beranda">
        {([['harian', 'Hari ini'], ['laporan', 'Laporan Principal']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>}
      {tab === 'laporan' ? <LaporanPrincipal /> : <>
        {hasRole('SA', 'Admin') && <Persiapan />}
        {hasRole('Guru') && <KelasGuru />}
        <Todo />
        <DaftarAlert />
        <Ringkasan />
        {allowed('dashboard_koordinator', 'read') && <DashboardKoordinator />}
        {allowed('dashboard_keuangan', 'read') && <Keuangan />}
        {allowed('dashboard_siswa', 'read') && <Siswa />}
      </>}
    </div>
  );
}
