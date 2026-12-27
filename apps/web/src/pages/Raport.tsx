import { useEffect, useState } from 'react';
import { api } from '../api';
import { tgl, useRealtime } from '@ecc/ui';
import Hal, { type Halaman } from '../Hal';
import Kosong from '../Kosong';
import Loading from '../Loading';

interface Row { id: string; program: string; level: string; periode: string; rata_rata: number | null }
interface Det extends Row { catatan: string | null; snapshot: { komponen: { nama: string; bobot: number; nilai: number | null }[]; absensi: { hadir: number; izin: number; sakit: number; alpa: number; total: number; persen: number | null }; ujian: { nama: string; tanggal: string; nilai: number }[] } }

export default function Raport() {
  const [rows, setRows] = useState<Halaman<Row> | null>(null);
  const [page, setPage] = useState(1);
  const [d, setD] = useState<Det | null>(null);
  const [err, setErr] = useState('');
  const load = () => { api<Halaman<Row>>(`/raport?page=${page}`).then(setRows).catch((e) => setErr(e.message)); };
  useEffect(load, [page]);
  useRealtime(['raport'], load);
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!rows) return <Loading />;
  if (d) {
    const s = d.snapshot;
    return (
      <section>
        <button onClick={() => setD(null)}>Kembali</button>
        <h2 className="sub">Raport {d.program} - {d.level}</h2>
        <p className="muted">{d.periode}</p>
        <p>Rata-rata nilai: <strong>{d.rata_rata ?? '-'}</strong></p>
        <table className="nilai"><thead><tr><th>Komponen</th><th>Bobot</th><th>Nilai</th></tr></thead>
          <tbody>{s.komponen.map((k) => <tr key={k.nama}><td>{k.nama}</td><td>{k.bobot}%</td><td>{k.nilai ?? '-'}</td></tr>)}</tbody></table>
        <p>Kehadiran: <strong>{s.absensi.persen === null ? '-' : s.absensi.persen + '%'}</strong> <span className="muted">(hadir {s.absensi.hadir}, izin {s.absensi.izin}, sakit {s.absensi.sakit}, alpa {s.absensi.alpa})</span></p>
        {s.ujian.length > 0 && <><h3>Ujian / try out</h3><table className="nilai"><thead><tr><th>Nama</th><th>Tanggal</th><th>Hasil</th></tr></thead><tbody>{s.ujian.map((u) => <tr key={u.nama + u.tanggal}><td>{u.nama}</td><td>{tgl(u.tanggal)}</td><td>{u.nilai}</td></tr>)}</tbody></table></>}
        {d.catatan && <p><strong>Catatan guru:</strong> {d.catatan}</p>}
      </section>
    );
  }
  return (
    <section>
      <h1>Raport</h1>
      {rows.items.length === 0 && <Kosong judul="Belum ada raport" ke="/akun/kalender" tombol="Lihat kalender">Raport muncul di sini setelah diterbitkan di akhir periode belajar.</Kosong>}
      <ul className="bills">
        {rows.items.map((r) => (
          <li className="bill" key={r.id}>
            <div className="bill-head"><strong>{r.program} - {r.level}</strong><span>Rata-rata {r.rata_rata ?? '-'}</span></div>
            <div className="bill-meta"><span>{r.periode}</span><button onClick={() => api<Det>(`/raport/${r.id}`).then(setD).catch((e) => setErr(e.message))}>Lihat raport</button></div>
          </li>
        ))}
      </ul>
      <Hal d={rows} onPage={setPage} />
    </section>
  );
}
