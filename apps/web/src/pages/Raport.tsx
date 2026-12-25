import { useEffect, useState } from 'react';
import { api } from '../api';
import { tgl, useRealtime } from '@ecc/ui';
import Kosong from '../Kosong';
import Loading from '../Loading';

interface Row { id: string; program: string; level: string; periode: string; rata_rata: number | null }
interface Det extends Row { catatan: string | null; snapshot: { komponen: { nama: string; bobot: number; nilai: number | null }[]; absensi: { hadir: number; izin: number; sakit: number; alpa: number; total: number; persen: number | null }; ujian: { nama: string; tanggal: string; nilai: number }[] } }

export default function Raport() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [d, setD] = useState<Det | null>(null);
  const [err, setErr] = useState('');
  const load = () => { api<{ items: Row[] }>('/raport?pageSize=50').then((r) => setRows(r.items)).catch((e) => setErr(e.message)); };
  useEffect(load, []);
  useRealtime(['raport'], load);
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!rows) return <Loading />;
  if (d) {
    const s = d.snapshot;
    return (
      <section>
        <button onClick={() => setD(null)}>Kembali</button>
        <h3>Raport {d.program} - {d.level}</h3>
        <p className="muted">{d.periode}</p>
        <p>Rata-rata nilai: <strong>{d.rata_rata ?? '-'}</strong></p>
        <ul className="bills">
          {s.komponen.map((k) => <li className="bill" key={k.nama}><div className="bill-head"><strong>{k.nama}</strong><span>{k.nilai ?? '-'}</span></div><div className="bill-meta"><span>Bobot {k.bobot}%</span></div></li>)}
        </ul>
        <p>Kehadiran: <strong>{s.absensi.persen === null ? '-' : s.absensi.persen + '%'}</strong> <span className="muted">(hadir {s.absensi.hadir}, izin {s.absensi.izin}, sakit {s.absensi.sakit}, alpa {s.absensi.alpa})</span></p>
        {s.ujian.length > 0 && <><h4>Ujian / try out</h4><ul className="bills">{s.ujian.map((u) => <li className="bill" key={u.nama + u.tanggal}><div className="bill-head"><strong>{u.nama}</strong><span>{u.nilai}</span></div><div className="bill-meta"><span>{tgl(u.tanggal)}</span></div></li>)}</ul></>}
        {d.catatan && <p><strong>Catatan guru:</strong> {d.catatan}</p>}
      </section>
    );
  }
  return (
    <section>
      <h2>Raport</h2>
      {rows.length === 0 && <Kosong judul="Belum ada raport" ke="/akun/kalender" tombol="Lihat kalender">Raport muncul di sini setelah diterbitkan di akhir periode belajar.</Kosong>}
      <ul className="bills">
        {rows.map((r) => (
          <li className="bill" key={r.id}>
            <div className="bill-head"><strong>{r.program} - {r.level}</strong><span>Rata-rata {r.rata_rata ?? '-'}</span></div>
            <div className="bill-meta"><span>{r.periode}</span><button onClick={() => api<Det>(`/raport/${r.id}`).then(setD).catch((e) => setErr(e.message))}>Lihat raport</button></div>
          </li>
        ))}
      </ul>
    </section>
  );
}
