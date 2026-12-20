import { useEffect, useState } from 'react';
import { api } from '../api';
import Loading from '../Loading';

interface U { id: string; nama: string; jenis: string; program: string; level: string | null; tanggal: string; biaya: number }
interface Mine { ujian_id: string; nama: string; tanggal: string; nilai: number | null }
const rp = (n: number) => (n ? 'Rp ' + n.toLocaleString('id-ID') : 'Gratis');

export default function Ujian() {
  const [list, setList] = useState<U[] | null>(null);
  const [mine, setMine] = useState<Mine[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const load = () => {
    api<{ items: U[] }>('/akademik/ujian?pageSize=50').then((d) => setList(d.items)).catch((e) => setErr(e.message));
    api<{ items: Mine[] }>('/akademik/ujian/saya').then((d) => setMine(d.items)).catch(() => {});
  };
  useEffect(load, []);
  const joined = new Set(mine.map((m) => m.ujian_id));
  const today = new Date().toISOString().slice(0, 10);
  async function daftar(u: U) {
    setErr(''); setMsg('');
    try { await api(`/akademik/ujian/${u.id}/peserta`, { method: 'POST', body: '{}' }); setMsg(`Terdaftar di ${u.nama}.${u.biaya ? ' Tagihan sudah dibuat di menu Course fee.' : ''}`); load(); } catch (e) { setErr((e as Error).message); }
  }
  if (!list) return err ? <p className="error" role="alert">{err}</p> : <Loading />;
  return (
    <section>
      <h3>Ujian &amp; try out</h3>
      {msg && <p className="ok" role="status">{msg}</p>}{err && <p className="error" role="alert">{err}</p>}
      <h4>Hasil saya</h4>
      {mine.length === 0 && <p className="muted">Belum mengikuti ujian.</p>}
      <ul className="bills">{mine.map((m) => <li className="bill" key={m.ujian_id}><div className="bill-head"><strong>{m.nama}</strong><span>{m.nilai ?? 'Belum ada hasil'}</span></div><div className="bill-meta"><span>{m.tanggal}</span></div></li>)}</ul>
      <h4>Daftar ujian</h4>
      {list.length === 0 && <p className="muted">Belum ada ujian yang dibuka.</p>}
      <ul className="bills">
        {list.filter((u) => u.tanggal >= today).map((u) => (
          <li className="bill" key={u.id}>
            <div className="bill-head"><strong>{u.nama}</strong><span className="pill lunas">{u.jenis === 'tryout' ? 'Try out' : 'Ujian'}</span></div>
            <div className="bill-meta"><span>{u.program}{u.level ? ` - ${u.level}` : ''} · {u.tanggal}</span><span>{rp(u.biaya)}</span></div>
            {joined.has(u.id) ? <span className="muted">Sudah terdaftar</span> : <button className="primary" onClick={() => daftar(u)}>Daftar</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
