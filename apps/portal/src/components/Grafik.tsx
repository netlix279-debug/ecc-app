import { useState } from 'react';

export interface Seri { nama: string; warna: string }
export interface Titik { label: string; nilai: number[] }

/** Grafik batang per bulan. Angkanya muncul saat batang disorot atau dipilih dengan keyboard, dan lengkap di tabel di bawahnya. */
export default function Grafik({ judul, seri, data, tulis = String }: { judul: string; seri: Seri[]; data: Titik[]; tulis?: (n: number) => string }) {
  const [aktif, setAktif] = useState<number | null>(null);
  const max = Math.max(1, ...data.flatMap((d) => d.nilai));
  return (
    <>
      {seri.length > 1 && <p className="legend" style={{ margin: '0 0 8px' }}>{seri.map((s) => <span key={s.nama}><span className="dot" style={{ background: s.warna }} /> {s.nama}</span>)}</p>}
      <div className="chart" role="group" aria-label={judul}>
        {data.map((d, i) => (
          <div className="chart-col" key={d.label} tabIndex={0} aria-label={`${d.label}: ${seri.map((s, k) => `${s.nama} ${tulis(d.nilai[k]!)}`).join(', ')}`}
            onMouseEnter={() => setAktif(i)} onMouseLeave={() => setAktif(null)} onFocus={() => setAktif(i)} onBlur={() => setAktif(null)}>
            <div className="bars">{seri.map((s, k) => <span key={s.nama} className="bar" style={{ height: `${(d.nilai[k]! / max) * 100}%`, background: s.warna }} />)}</div>
            <small>{d.label}</small>
            {aktif === i && <div className={'chart-tip' + (i >= data.length / 2 ? ' kiri' : '')} aria-hidden><strong>{d.label}</strong>{seri.map((s, k) => <span key={s.nama}><i className="dot" style={{ background: s.warna }} />{s.nama} <b>{tulis(d.nilai[k]!)}</b></span>)}</div>}
          </div>
        ))}
      </div>
      <details className="chart-tabel"><summary>Lihat angkanya</summary>
        <table><thead><tr><th>Bulan</th>{seri.map((s) => <th key={s.nama}>{s.nama}</th>)}</tr></thead>
          <tbody>{data.map((d) => <tr key={d.label}><td>{d.label}</td>{d.nilai.map((n, k) => <td key={k} className="nw">{tulis(n)}</td>)}</tr>)}</tbody></table>
      </details>
    </>
  );
}

/** Daftar dengan batang mendatar, untuk membandingkan besar setiap baris. */
export function Peringkat({ data, tulis = String, kosong }: { data: { label: string; nilai: number; ket?: string }[]; tulis?: (n: number) => string; kosong: string }) {
  const max = Math.max(1, ...data.map((d) => d.nilai));
  if (!data.some((d) => d.nilai > 0)) return <p className="muted" style={{ margin: 0 }}>{kosong}</p>;
  return (
    <ul className="peringkat">{data.map((d) => (
      <li key={d.label}><div><span>{d.label}{d.ket && <small className="muted">, {d.ket}</small>}</span><b>{tulis(d.nilai)}</b></div>
        <i aria-hidden><span style={{ width: `${(d.nilai / max) * 100}%` }} /></i></li>
    ))}</ul>
  );
}

export const Stat = ({ label, value, hint }: { label: string; value: string | number; hint?: string }) => (
  <div className="stat"><span className="muted">{label}</span><strong>{value}</strong>{hint && <small className="muted">{hint}</small>}</div>
);
export const bulanPendek = (m: string) => new Date(m + '-01T00:00:00Z').toLocaleDateString('id-ID', { month: 'short', year: '2-digit', timeZone: 'UTC' });
export const persen = (n: number | null) => (n === null ? '-' : `${String(n).replace('.', ',')}%`);
