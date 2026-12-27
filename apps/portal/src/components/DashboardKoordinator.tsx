import { useCallback, useEffect, useState } from 'react';
import { tgl, useRealtime } from '@ecc/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { persen, Stat } from './Grafik';
import { Potong } from '../paging';

interface Hitung { belum: number; dari: number }
interface Baris { program: string; level: string; course_fee: Hitung; buku: Hitung; ujian: Hitung }
interface Banding { program: string; level: string; nama: string; ini: number; siswa: number; banding: number; dasar: 'tahun_lalu' | 'sebelumnya'; selisih: number }
interface Isi {
  belum_bayar: Baris[];
  absen: { batas: number; items: { nama: string; no_induk: string; program: string; level: string; berturut: number; terakhir: string }[] };
  nilai: { batas: number; turun: Banding[]; dibandingkan: number; tanpa_pembanding: number };
}
const JENIS = [['course_fee', 'Biaya kursus'], ['buku', 'Buku'], ['ujian', 'Ujian']] as const;
const pct = (h: Hitung) => (h.dari ? Math.round((h.belum / h.dari) * 100) : null);
const KE = { course_fee: '/tagihan?status=belum_lunas', buku: '/tagihan?status=belum_lunas', ujian: '/ujian' };
const isi = (h: Hitung) => (h.dari ? `${h.belum} dari ${h.dari} (${pct(h)}%)` : '-');
const angka = (n: number) => String(n).replace('.', ',');
const BANYAK = 6;

/** Untuk Koordinator Program dan Koordinator Level: siapa yang perlu ditindaklanjuti di program atau levelnya. Tanpa nominal uang (keputusan pemilik). */
export default function DashboardKoordinator() {
  const { allowed } = useAuth();
  const [d, setD] = useState<Isi | null>(null);
  const [err, setErr] = useState('');
  const [semua, setSemua] = useState(false);
  const [semuaNilai, setSemuaNilai] = useState(false);
  const muat = useCallback(() => { api<Isi>('/dashboard/koordinator').then((x) => { setD(x); setErr(''); }).catch((e) => setErr(e.message)); }, []);
  useEffect(muat, [muat]);
  useRealtime(['keuangan', 'absensi', 'siswa', 'ujian', 'alert'], muat);
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!d) return null;
  const total = (k: (typeof JENIS)[number][0]) => d.belum_bayar.reduce((t, x) => ({ belum: t.belum + x[k].belum, dari: t.dari + x[k].dari }), { belum: 0, dari: 0 });
  const absen = d.absen.items;
  return (
    <section className="stack">
      <h2 style={{ margin: 0 }}>Tindak lanjut siswa</h2>
      <div className="stats">
        {JENIS.map(([k, l]) => { const t = total(k); return <Stat key={k} ke={allowed(k === 'ujian' ? 'ujian' : 'tagihan', 'read') && KE[k]} label={`${l} belum lunas`} value={t.dari ? `${t.belum} siswa` : '-'} hint={t.dari ? `${persen(pct(t))} dari ${t.dari} siswa yang ditagih` : 'belum ada tagihan'} />; })}
        <Stat label={`Tidak masuk ${d.absen.batas} kali berturut-turut`} value={`${absen.length} siswa`} hint="atau lebih" />
      </div>
      {d.belum_bayar.length > 1 && (
        <div className="panel scroll stack">
          <h3 style={{ margin: 0 }}>Belum lunas per level</h3>
          <Potong rows={d.belum_bayar}>{(tampil, pager) => <><table><thead><tr><th>Level</th>{JENIS.map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
            <tbody>{tampil.map((x) => <tr key={x.program + x.level}><td>{x.program} {x.level}</td>{JENIS.map(([k]) => <td key={k}>{isi(x[k])}</td>)}</tr>)}</tbody></table>{pager}</>}</Potong>
          <p className="muted" style={{ margin: 0 }}>Jumlah siswa yang belum lunas dari siswa yang punya tagihannya. Biaya kursus dihitung sampai bulan ini. Tagihan yang dibayar sebagian masih dihitung belum lunas.</p>
        </div>
      )}
      <div className="dua-kolom">
        <div className="panel stack">
          <h3 style={{ margin: 0 }}>Tidak masuk {d.absen.batas} kali atau lebih berturut-turut</h3>
          {absen.length === 0 ? <p className="muted" style={{ margin: 0 }}>Tidak ada.</p> : <ul className="baris">{(semua ? absen : absen.slice(0, BANYAK)).map((x) => <li key={x.no_induk + x.program}><span>{x.nama}<br /><small className="muted">{x.program} {x.level}, terakhir {tgl(x.terakhir)}</small></span><b>{x.berturut} kali</b></li>)}</ul>}
          {absen.length > BANYAK && !semua && <div><button onClick={() => setSemua(true)}>Tampilkan semua ({absen.length})</button></div>}
        </div>
        <div className="panel stack">
          <h3 style={{ margin: 0 }}>Rata-rata nilai yang turun</h3>
          {d.nilai.turun.length === 0
            ? <p className="muted" style={{ margin: 0 }}>{d.nilai.dibandingkan ? 'Tidak ada yang turun.' : 'Belum ada nilai lama untuk dibandingkan. Perbandingan muncul setelah nilai tercatat beberapa bulan.'}</p>
            : <ul className="baris">{(semuaNilai ? d.nilai.turun : d.nilai.turun.slice(0, BANYAK)).map((x) => <li key={x.program + x.level + x.nama}><span>{x.nama}, {x.program} {x.level}<br /><small className="muted">{angka(x.banding)} menjadi {angka(x.ini)}, dibanding {x.dasar === 'tahun_lalu' ? 'tahun lalu' : '3 bulan sebelumnya (nilai tahun lalu belum ada)'}</small></span><b>{angka(x.selisih)}</b></li>)}</ul>}
          {d.nilai.turun.length > BANYAK && !semuaNilai && <div><button onClick={() => setSemuaNilai(true)}>Tampilkan semua ({d.nilai.turun.length})</button></div>}
          <p className="muted" style={{ margin: 0 }}>Rata-rata 3 bulan terakhir dibandingkan dengan bulan yang sama tahun lalu, ditampilkan bila turun {d.nilai.batas} poin atau lebih. Tugas dan ulangan diambil dari menu Nilai, ujian dan try out dari hasilnya.{d.nilai.dibandingkan > 0 && d.nilai.tanpa_pembanding > 0 && ` ${d.nilai.tanpa_pembanding} nilai lain belum punya pembanding.`}</p>
        </div>
      </div>
    </section>
  );
}
