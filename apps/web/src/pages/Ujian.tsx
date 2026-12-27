import { useEffect, useState } from 'react';
import { api } from '../api';
import { hariIniWib, tgl } from '@ecc/ui';
import Hal, { BARIS } from '../Hal';
import Kosong from '../Kosong';
import Loading from '../Loading';

interface Waktu { jam_mulai: string | null; jam_selesai: string | null; ruang: string | null }
type U = { id: string; nama: string; jenis: string; program: string; level: string | null; tanggal: string; biaya: number } & Waktu;
type Mine = { ujian_id: string; nama: string; tanggal: string; nilai: number | null } & Waktu;
const kapan = (m: Waktu & { tanggal: string }) => `${tgl(m.tanggal)}${m.jam_mulai ? `, ${m.jam_mulai.replace(':', '.')}-${m.jam_selesai!.replace(':', '.')}` : ''}${m.ruang ? `, ruang ${m.ruang}` : ''}`;
const rp = (n: number) => (n ? 'Rp ' + n.toLocaleString('id-ID') : 'Gratis');

export default function Ujian({ nama }: { nama: string }) {
  const [list, setList] = useState<U[] | null>(null);
  const [mine, setMine] = useState<Mine[]>([]);
  const [hal, setHal] = useState(1);
  const [halSaya, setHalSaya] = useState(1);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const load = () => {
    api<{ items: U[] }>('/akademik/ujian?pageSize=50').then((d) => setList(d.items)).catch((e) => setErr(e.message));
    api<{ items: Mine[] }>('/akademik/ujian/saya').then((d) => setMine(d.items)).catch(() => {});
  };
  useEffect(load, []);
  const joined = new Set(mine.map((m) => m.ujian_id));
  async function daftar(u: U) {
    setErr(''); setMsg('');
    try { await api(`/akademik/ujian/${u.id}/peserta`, { method: 'POST', body: '{}' }); setMsg(`Terdaftar di ${u.nama}.${u.biaya ? ' Tagihannya ada di menu Tagihan.' : ''}`); load(); } catch (e) { setErr((e as Error).message); }
  }
  if (!list) return err ? <p className="error" role="alert">{err}</p> : <Loading />;
  const terbuka = list.filter((u) => u.tanggal >= hariIniWib()), buka = terbuka.filter((u) => !joined.has(u.id));
  const kini = Math.min(hal, Math.max(1, Math.ceil(buka.length / BARIS)));
  return (
    <section>
      <h1>{nama}</h1>
      {msg && <p className="ok" role="status">{msg}</p>}{err && <p className="error" role="alert">{err}</p>}
      <h2 className="sub">Yang saya ikuti</h2>
      {mine.length === 0 && <p className="muted">Belum ada yang Anda ikuti. Hasilnya muncul di sini setelah dinilai.</p>}
      <ul className="bills">{mine.slice((halSaya - 1) * BARIS, halSaya * BARIS).map((m) => <li className="bill" key={m.ujian_id}><div className="bill-head"><strong>{m.nama}</strong><span>{m.nilai ?? 'Belum ada hasil'}</span></div><div className="bill-meta"><span>{kapan(m)}</span></div></li>)}</ul>
      <Hal d={{ items: mine, total: mine.length, page: halSaya, pageSize: BARIS }} onPage={setHalSaya} />
      <h2 className="sub">Yang bisa diikuti</h2>
      {terbuka.length > 0 && buka.length === 0 && <p className="muted">Semua yang dibuka sudah Anda ikuti.</p>}
      {terbuka.length === 0 && <Kosong judul={`Belum ada ${nama.toLowerCase()} yang dibuka`} ke="/akun/kalender" tombol="Lihat kalender">Jadwalnya muncul di sini setelah dibuka.</Kosong>}
      <ul className="bills">
        {buka.slice((kini - 1) * BARIS, kini * BARIS).map((u) => (
          <li className="bill" key={u.id}>
            <div className="bill-head"><strong>{u.nama}</strong><span className="pill netral">{u.jenis === 'tryout' ? 'Try out' : 'Ujian'}</span></div>
            <div className="bill-meta"><span>{u.program}{u.level ? ` - ${u.level}` : ''} · {kapan(u)}</span><span>{rp(u.biaya)}</span></div>
            <button className="primary" onClick={() => daftar(u)}>Daftar</button>
          </li>
        ))}
      </ul>
      <Hal d={{ items: buka, total: buka.length, page: kini, pageSize: BARIS }} onPage={setHal} />
    </section>
  );
}
