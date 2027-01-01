import { useEffect, useState } from 'react';
import { useRealtime } from '@ecc/ui';
import { api } from '../api';
import { BarisKosong } from '../components/Kosong';
import Loading from '../components/Loading';
import { Pager, SearchBox, usePaged } from '../paging';

interface Rekap {
  total: number;
  program: { program_id: number; program: string; siswa: number }[];
  level: { program_id: number; program: string; level_id: string; level: string; siswa: number }[];
  kelas: { program_id: number; program: string; level_id: string; level: string; kelas_id: string | null; guru: string | null; privat: boolean | null; waktu: string; siswa: number }[];
}
interface Baris { siswa_id: string; nama: string; no_induk: string; program: string; level: string; guru: string | null; waktu: string }

export default function JumlahSiswa() {
  const [rekap, setRekap] = useState<Rekap | null>(null);
  const [error, setError] = useState('');
  const [program, setProgram] = useState('');
  const [level, setLevel] = useState('');
  const [kelas, setKelas] = useState('');
  const muat = () => { api<Rekap>('/dashboard/jumlah-siswa').then(setRekap).catch((e) => setError(e.message)); };
  useEffect(muat, []);
  useRealtime(['siswa', 'master', 'registrasi'], muat);
  const daftar = usePaged<Baris>('/dashboard/jumlah-siswa/daftar', { ...(program && { program_id: program }), ...(level && { level_id: level }), ...(kelas && { kelas_id: kelas }) });

  if (error) return <p className="error" role="alert">{error}</p>;
  if (!rekap) return <Loading />;
  const levels = rekap.level.filter((l) => !program || String(l.program_id) === program);
  const kelasAda = rekap.kelas.filter((k) => (!program || String(k.program_id) === program) && (!level || k.level_id === level));
  const namaKelas = (k: Rekap['kelas'][number]) => (k.kelas_id === null ? 'Belum memilih jadwal' : `${k.waktu}, ${k.guru}${k.privat ? ' (privat)' : ''}`);
  return (
    <div className="stack">
      <h1>Jumlah siswa</h1>
      <p className="muted" style={{ margin: 0 }}>{rekap.total} siswa aktif. Siswa yang ikut dua program dihitung di keduanya.</p>
      <div className="stats rapat">{rekap.program.map((p) => <div key={p.program_id} className="panel"><span className="muted">{p.program}</span><div><strong>{p.siswa}</strong> siswa</div></div>)}</div>
      <div className="actions">
        <select aria-label="Program" value={program} onChange={(e) => { setProgram(e.target.value); setLevel(''); setKelas(''); }}><option value="">Semua program</option>{rekap.program.map((p) => <option key={p.program_id} value={p.program_id}>{p.program}</option>)}</select>
        <select aria-label="Level" value={level} onChange={(e) => { setLevel(e.target.value); setKelas(''); }}><option value="">Semua level</option>{levels.map((l) => <option key={l.level_id} value={l.level_id}>{l.program} {l.level} ({l.siswa})</option>)}</select>
        <select aria-label="Kelas" value={kelas} onChange={(e) => setKelas(e.target.value)} disabled={!level}><option value="">{level ? 'Semua kelas' : 'Pilih level dulu'}</option>{level && kelasAda.map((k) => <option key={k.kelas_id ?? '-'} value={k.kelas_id ?? '-'}>{namaKelas(k)} ({k.siswa})</option>)}</select>
      </div>
      <section className="panel stack">
        <h2 style={{ margin: 0 }}>Per level dan kelas</h2>
        <ul className="kelas-list">{kelasAda.map((k) => <li key={k.level_id + (k.kelas_id ?? '-')}><div><strong>{k.program} {k.level}</strong><span>{namaKelas(k)}</span></div><b className="nw">{k.siswa} siswa</b></li>)}</ul>
        {kelasAda.length === 0 && <p className="muted" style={{ margin: 0 }}>Belum ada siswa.</p>}
      </section>
      <section className="panel stack">
        <h2 style={{ margin: 0 }}>Daftar siswa</h2>
        <SearchBox value={daftar.q} onChange={daftar.setQ} placeholder="Cari nama atau nomor induk" />
        <div className="table-wrap">
          <table>
            <thead><tr><th>Nama</th><th>Nomor induk</th><th>Program</th><th>Level</th><th>Kelas</th></tr></thead>
            <tbody>
              {daftar.items.map((s, i) => <tr key={s.siswa_id + s.program + i}><td>{s.nama}</td><td className="nw">{s.no_induk}</td><td>{s.program}</td><td>{s.level}</td><td>{s.guru ? `${s.waktu}, ${s.guru}` : 'Belum memilih jadwal'}</td></tr>)}
              {daftar.data && daftar.items.length === 0 && <BarisKosong kolom={5} judul="Tidak ada siswa yang cocok" />}
            </tbody>
          </table>
        </div>
        <Pager data={daftar.data} onPage={daftar.setPage} />
      </section>
    </div>
  );
}
