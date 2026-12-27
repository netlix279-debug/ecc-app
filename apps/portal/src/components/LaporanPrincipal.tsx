import { downloadCsv, hariIniWib, rupiah as rp, toCsv } from '@ecc/ui';
import { Download, Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Module } from '@ecc/shared';
import { api } from '../api';
import { labelKategori } from '../kas';
import { useAuth } from '../auth';
import { HARI } from '../resources';
import Grafik, { bulanPendek, Peringkat, persen, Stat } from './Grafik';
import Loading from './Loading';
import { Potong } from '../paging';

interface KelasIsi { jadwal_id: string; program: string; level: string; guru: string; hari: number; jam: string; kapasitas: number; siswa: number; persen: number }
export interface Laporan {
  bulan: string;
  batas: { hadir_min: number; tagih_min: number; pendapatan_turun: number; kelas_sepi: number; kelas_penuh: number };
  siswa: { aktif: number; cuti: number; baru: number; baru_lalu: number; berhenti: number; berhenti_lalu: number; seri: { bulan: string; baru: number; berhenti: number }[] };
  program: { program: string | null; siswa: number | null; baru: number | null; pendapatan: number; pendapatan_lalu: number; kas: number; tunggakan: number; persen_hadir: number | null; rata_nilai: number | null }[];
  penagihan: { ditagih: number; dibayar: number; persen: number | null };
  pendaftaran: { masuk: number; disetujui: number; ditolak: number; menunggu: number; masuk_lalu: number };
  kelas: { jumlah: number; tempat: number; terisi: number; persen: number | null; sepi: KelasIsi[]; penuh: KelasIsi[] };
  keringanan: { total: number; tagihan: number };
  pengeluaran: { total: number; total_lalu: number; per_kategori: { kategori: string; total: number }[] };
  pertemuan: { terjadwal: number; ditiadakan: number; diganti: number };
  guru: { guru: string; kelas: number; jam: number; siswa: number; pertemuan: number; digantikan: number; belum_absen: number }[];
}
const SERI = [{ nama: 'Siswa baru', warna: '#2563eb' }, { nama: 'Siswa berhenti', warna: '#eb6834' }];
const beda = (kini: number, lalu: number, tulis: (n: number) => string = String) => (kini === lalu ? 'sama dengan bulan sebelumnya' : `${kini > lalu ? 'naik' : 'turun'} ${tulis(Math.abs(kini - lalu))} dari bulan sebelumnya`);
const namaKelas = (k: KelasIsi) => `${k.program} ${k.level}, ${HARI[k.hari]} ${k.jam}`;

export interface Menonjol { teks: string; /** halaman yang merincinya, dan modul yang harus boleh dibaca untuk membukanya */ ke: string; modul: Module }
/** Yang menonjol di sebuah bulan, dibaca dari angkanya. Batasnya diatur di Pengaturan, tab Alert dan batas angka. */
export function menonjol(d: Laporan, berjalan: boolean): Menonjol[] {
  const x: Menonjol[] = [], b = d.batas;
  if (d.siswa.berhenti > d.siswa.baru) x.push({ teks: `Siswa berhenti (${d.siswa.berhenti}) lebih banyak daripada siswa baru (${d.siswa.baru}).`, ke: '/siswa', modul: 'siswa' });
  if (d.penagihan.persen !== null && d.penagihan.persen < b.tagih_min) x.push({ teks: `Baru ${persen(d.penagihan.persen)} dari tagihan yang jatuh tempo bulan ini sudah dibayar. Sisanya ${rp(d.penagihan.ditagih - d.penagihan.dibayar)}.`, ke: '/tagihan?status=belum_lunas', modul: 'tagihan' });
  for (const p of d.program) {
    if (p.persen_hadir !== null && p.persen_hadir < b.hadir_min) x.push({ teks: `Kehadiran ${p.program} ${persen(p.persen_hadir)}, di bawah ${b.hadir_min}%.`, ke: '/absensi', modul: 'absensi' });
    // bulan yang masih berjalan belum pantas dibandingkan dengan bulan penuh
    if (!berjalan && p.program && p.pendapatan < p.pendapatan_lalu * (1 - b.pendapatan_turun / 100)) x.push({ teks: `Pendapatan ${p.program} ${beda(p.pendapatan, p.pendapatan_lalu, rp)}.`, ke: '/?tab=keuangan', modul: 'dashboard_keuangan' });
  }
  if (d.kelas.sepi.length) x.push({ teks: `${d.kelas.sepi.length === 5 ? 'Lima kelas atau lebih' : `${d.kelas.sepi.length} kelas`} terisi kurang dari ${b.kelas_sepi}%. Pertimbangkan digabung atau dipromosikan.`, ke: '/jadwal', modul: 'jadwal' });
  if (d.kelas.penuh.length) x.push({ teks: `${d.kelas.penuh.length === 5 ? 'Lima kelas atau lebih' : `${d.kelas.penuh.length} kelas`} terisi ${b.kelas_penuh}% atau lebih. Pertimbangkan membuka kelas baru.`, ke: '/jadwal', modul: 'jadwal' });
  const belum = d.guru.reduce((n, g) => n + g.belum_absen, 0);
  if (belum) x.push({ teks: `${belum} pertemuan bulan ini belum diisi absensinya.`, ke: '/absensi', modul: 'absensi' });
  return x;
}

function unduh(d: Laporan) {
  const b: [string, string, string, unknown][] = [
    ['Siswa', 'Semua', 'Siswa aktif sekarang', d.siswa.aktif], ['Siswa', 'Semua', 'Sedang cuti', d.siswa.cuti], ['Siswa', 'Semua', 'Siswa baru', d.siswa.baru], ['Siswa', 'Semua', 'Siswa berhenti', d.siswa.berhenti],
    ['Pendaftaran', 'Semua', 'Masuk', d.pendaftaran.masuk], ['Pendaftaran', 'Semua', 'Disetujui', d.pendaftaran.disetujui], ['Pendaftaran', 'Semua', 'Ditolak atau batal', d.pendaftaran.ditolak],
    ['Penagihan', 'Semua', 'Tagihan jatuh tempo', d.penagihan.ditagih], ['Penagihan', 'Semua', 'Sudah dibayar', d.penagihan.dibayar], ['Penagihan', 'Semua', 'Diskon diberikan', d.keringanan.total],
    ['Pengeluaran', 'Semua', 'Uang keluar', d.pengeluaran.total], ['Pengeluaran', 'Semua', 'Uang keluar bulan sebelumnya', d.pengeluaran.total_lalu], ...d.pengeluaran.per_kategori.map((x): [string, string, string, unknown] => ['Pengeluaran', labelKategori(x.kategori), 'Uang keluar', x.total]),
    ['Kelas', 'Semua', 'Kelas aktif', d.kelas.jumlah], ['Kelas', 'Semua', 'Tempat', d.kelas.tempat], ['Kelas', 'Semua', 'Terisi', d.kelas.terisi],
    ...d.program.flatMap((p): [string, string, string, unknown][] => { const n = p.program ?? 'Registrasi dan umum'; return [['Program', n, 'Siswa aktif', p.siswa], ['Program', n, 'Siswa baru', p.baru], ['Program', n, 'Pendapatan', p.pendapatan], ['Program', n, 'Pendapatan bulan sebelumnya', p.pendapatan_lalu], ['Program', n, 'Uang diterima', p.kas], ['Program', n, 'Terlambat dibayar', p.tunggakan], ['Program', n, 'Kehadiran (%)', p.persen_hadir], ['Program', n, 'Rata-rata nilai', p.rata_nilai]]; }),
    ...d.guru.flatMap((g): [string, string, string, unknown][] => [['Guru', g.guru, 'Kelas', g.kelas], ['Guru', g.guru, 'Jam per minggu', g.jam], ['Guru', g.guru, 'Siswa', g.siswa], ['Guru', g.guru, 'Pertemuan bulan ini', g.pertemuan], ['Guru', g.guru, 'Digantikan', g.digantikan], ['Guru', g.guru, 'Absensi belum diisi', g.belum_absen]]),
  ];
  downloadCsv(`laporan-principal-${d.bulan}.csv`, toCsv(b, [['Bagian', (r) => r[0]], ['Nama', (r) => r[1]], ['Ukuran', (r) => r[2]], ['Nilai', (r) => r[3] ?? '']]));
}

/** Laporan bulanan dan bahan keputusan, untuk Principal, SA, dan Admin. */
export default function LaporanPrincipal() {
  const { allowed } = useAuth();
  const kini = hariIniWib().slice(0, 7);
  const [bulan, setBulan] = useState(kini);
  const [d, setD] = useState<Laporan | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { let live = true; setErr(''); api<Laporan>(`/dashboard/principal?bulan=${bulan}`).then((x) => { if (live) setD(x); }).catch((e) => { if (live) setErr(e.message); }); return () => { live = false; }; }, [bulan]);
  const catat = (cara: 'csv' | 'cetak') => { api('/dashboard/principal/unduh', { method: 'POST', body: JSON.stringify({ bulan, cara }) }).catch(() => {}); };
  const atas = (
    <div className="toolbar"><h2 style={{ margin: 0 }}>Laporan {new Date(`${bulan}-01T00:00:00Z`).toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h2>
      <div className="actions tanpa-cetak"><label className="inline">Bulan <input type="month" max={kini} value={bulan} onChange={(e) => e.target.value && setBulan(e.target.value)} /></label>
        <button disabled={!d} onClick={() => { catat('cetak'); window.print(); }}><Printer size={16} aria-hidden /> Cetak / simpan PDF</button><button disabled={!d} onClick={() => { if (d) { catat('csv'); unduh(d); } }}><Download size={16} aria-hidden /> Unduh CSV</button></div></div>
  );
  if (err) return <section className="stack">{atas}<p className="error" role="alert">{err}</p></section>;
  if (!d || d.bulan !== bulan) return <section className="stack">{atas}<Loading /></section>;
  const berjalan = bulan === kini, perlu = menonjol(d, berjalan);
  const jumlah = (f: (p: Laporan['program'][number]) => number) => d.program.reduce((n, p) => n + f(p), 0);
  const pendapatan = jumlah((p) => p.pendapatan), lalu = jumlah((p) => p.pendapatan_lalu), kas = jumlah((p) => p.kas);
  return (
    <section className="stack laporan">
      {atas}
      {berjalan && <p className="muted" style={{ margin: 0 }}>Bulan ini masih berjalan, jadi angkanya belum penuh.</p>}
      <div className="stats">
        <Stat label="Siswa aktif sekarang" ke="/siswa" value={d.siswa.aktif} hint={d.siswa.cuti ? `${d.siswa.cuti} sedang cuti` : undefined} />
        <Stat label="Siswa baru" value={d.siswa.baru} hint={beda(d.siswa.baru, d.siswa.baru_lalu)} />
        <Stat label="Siswa berhenti" value={d.siswa.berhenti} hint={beda(d.siswa.berhenti, d.siswa.berhenti_lalu)} />
        <Stat label="Pendapatan" value={rp(pendapatan)} hint={beda(pendapatan, lalu, rp)} />
        <Stat label="Tagihan jatuh tempo terbayar" value={persen(d.penagihan.persen)} hint={`${rp(d.penagihan.dibayar)} dari ${rp(d.penagihan.ditagih)}`} />
        <Stat label="Kursi kelas terisi" value={persen(d.kelas.persen)} hint={`${d.kelas.terisi} dari ${d.kelas.tempat} kursi, ${d.kelas.jumlah} kelas`} />
      </div>
      <section className="panel stack">
        <h3 style={{ margin: 0 }}>Yang menonjol bulan ini</h3>
        {perlu.length ? <ul className="perhatian">{perlu.map((x) => <li key={x.teks}>{allowed(x.modul, 'read') ? <Link to={x.ke}>{x.teks}</Link> : x.teks}</li>)}</ul> : <p className="muted" style={{ margin: 0 }}>Tidak ada angka yang menonjol bulan ini.</p>}
      </section>
      <section className="panel scroll">
        <h3 style={{ marginTop: 0 }}>Perbandingan program</h3>
        <table data-kartu="Program,Pendapatan,Siswa">
          <thead><tr><th>Program</th><th>Siswa</th><th>Baru</th><th>Pendapatan</th><th>Uang diterima</th><th>Terlambat dibayar</th><th>Kehadiran</th><th>Rata-rata nilai</th></tr></thead>
          <tbody>
            {d.program.map((p) => <tr key={p.program ?? '-'}><td>{p.program ?? 'Registrasi dan umum'}</td><td>{p.siswa ?? '-'}</td><td>{p.baru ?? '-'}</td>
              <td>{rp(p.pendapatan)}{!berjalan && p.pendapatan !== p.pendapatan_lalu && <><br /><small className="muted">{p.pendapatan > p.pendapatan_lalu ? 'naik' : 'turun'} {rp(Math.abs(p.pendapatan - p.pendapatan_lalu))}</small></>}</td><td>{rp(p.kas)}</td><td>{rp(p.tunggakan)}</td><td>{persen(p.persen_hadir)}</td><td>{p.rata_nilai === null ? '-' : String(p.rata_nilai).replace('.', ',')}</td></tr>)}
          </tbody>
        </table>
        <p className="muted">Siswa yang mengikuti dua program dihitung di keduanya. Rata-rata nilai mencakup semua nilai yang sudah tercatat.</p>
      </section>
      <div className="dua-kolom">
        <section className="panel"><h3 style={{ marginTop: 0 }}>Siswa baru dan berhenti, enam bulan</h3>
          <Grafik judul="Siswa baru dan berhenti enam bulan terakhir" seri={SERI} data={d.siswa.seri.map((s) => ({ label: bulanPendek(s.bulan), nilai: [s.baru, s.berhenti] }))} /></section>
        <section className="panel stack">
          <h3 style={{ margin: 0 }}>Pendaftaran dan operasional</h3>
          <ul className="baris">
            <li><span>Pendaftaran masuk<br /><small className="muted">{beda(d.pendaftaran.masuk, d.pendaftaran.masuk_lalu)}</small></span><b>{d.pendaftaran.masuk}</b></li>
            <li><span>Disetujui</span><b>{d.pendaftaran.disetujui}</b></li>
            <li><span>Ditolak atau batal</span><b>{d.pendaftaran.ditolak}</b></li>
            <li><span>Pertemuan ditiadakan<br /><small className="muted">dari {d.pertemuan.terjadwal} pertemuan terjadwal</small></span><b>{d.pertemuan.ditiadakan}</b></li>
            <li><span>Pertemuan diajar guru pengganti</span><b>{d.pertemuan.diganti}</b></li>
            <li><span>Diskon diberikan<br /><small className="muted">{d.keringanan.tagihan} tagihan</small></span><b>{rp(d.keringanan.total)}</b></li>
          </ul>
        </section>
        <section className="panel stack">
          <h3 style={{ margin: 0 }}>Uang masuk dan keluar</h3>
          <ul className="baris">
            <li><span>Uang diterima</span><b>{rp(kas)}</b></li>
            <li><span>Uang keluar<br /><small className="muted">{beda(d.pengeluaran.total, d.pengeluaran.total_lalu, rp)}</small></span><b>{rp(d.pengeluaran.total)}</b></li>
            <li><span><strong>Selisih</strong></span><b>{rp(kas - d.pengeluaran.total)}</b></li>
          </ul>
          <small className="muted">Hanya pengeluaran yang dicatat di menu Pengeluaran. Gaji ikut terhitung setelah dicatat di sana.</small>
        </section>
        <section className="panel stack"><h3 style={{ margin: 0 }}>Uang keluar per jenis</h3><Peringkat tulis={rp} kosong="Belum ada pengeluaran bulan ini." data={d.pengeluaran.per_kategori.map((x) => ({ label: labelKategori(x.kategori), nilai: x.total }))} /></section>
        {([['Kelas paling sepi', `Terisi kurang dari ${d.batas.kelas_sepi}%`, d.kelas.sepi, `Tidak ada kelas yang terisi kurang dari ${d.batas.kelas_sepi}%.`], ['Kelas hampir penuh', `Terisi ${d.batas.kelas_penuh}% atau lebih`, d.kelas.penuh, `Tidak ada kelas yang terisi ${d.batas.kelas_penuh}% atau lebih.`]] as const).map(([judul, ket, isi, kosong]) => (
          <section className="panel stack" key={judul}><div><h3 style={{ margin: 0 }}>{judul}</h3><small className="muted">{ket}, keadaan sekarang</small></div>
            {isi.length ? <ul className="baris">{isi.map((k) => <li key={k.jadwal_id}><span>{namaKelas(k)}<br /><small className="muted">{k.guru}</small></span><b>{k.siswa} dari {k.kapasitas}</b></li>)}</ul> : <p className="muted" style={{ margin: 0 }}>{kosong}</p>}</section>
        ))}
      </div>
      <section className="panel scroll">
        <h3 style={{ marginTop: 0 }}>Beban dan ketertiban guru</h3>
        <Potong rows={d.guru}>{(isi, pager) => <><table data-kartu="Guru,Jam per minggu,Absensi belum diisi">
          <thead><tr><th>Guru</th><th>Kelas</th><th>Jam per minggu</th><th>Siswa</th><th>Pertemuan bulan ini</th><th>Digantikan</th><th>Absensi belum diisi</th></tr></thead>
          <tbody>{d.guru.length === 0 && <tr><td colSpan={7} className="muted">Belum ada kelas aktif.</td></tr>}{d.guru.map((g) => <tr key={g.guru} className={isi.includes(g) ? '' : 'luar-halaman'}><td>{g.guru}</td><td>{g.kelas}</td><td>{String(g.jam).replace('.', ',')}</td><td>{g.siswa}</td><td>{g.pertemuan}</td><td>{g.digantikan}</td><td>{g.belum_absen}</td></tr>)}</tbody>
        </table>{pager}</>}</Potong>
      </section>
    </section>
  );
}
