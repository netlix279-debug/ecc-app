import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';

interface Row { id: string; kode: string; nama: string | null; kapasitas: number | null; aktif: boolean }

export default function Ruang() {
  const { allowed } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ kode: '', nama: '', kapasitas: '' });
  const load = () => api<{ items: Row[] }>('/master/ruang').then((d) => setRows(d.items)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); await load(); } catch (e) { setError((e as Error).message); } };
  const add = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api('/master/ruang', { method: 'POST', body: JSON.stringify({ kode: form.kode, nama: form.nama || null, kapasitas: form.kapasitas ? Number(form.kapasitas) : null }) });
      setForm({ kode: '', nama: '', kapasitas: '' });
    });
  };
  return (
    <section className="stack">
      {error && <p className="error" role="alert">{error}</p>}
      {allowed('jadwal', 'create') && (
        <form className="panel narrow" onSubmit={add}>
          <h2>Tambah ruang</h2>
          <label>Nomor / kode ruang *<input value={form.kode} onChange={(e) => setForm({ ...form, kode: e.target.value })} required /></label>
          <label>Nama (opsional)<input value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} /></label>
          <label>Kapasitas<input type="number" min={1} value={form.kapasitas} onChange={(e) => setForm({ ...form, kapasitas: e.target.value })} /></label>
          <button className="primary">Simpan</button>
        </form>
      )}
      <div className="panel"><table>
        <thead><tr><th>Ruang</th><th>Nama</th><th>Kapasitas</th><th>Status</th><th /></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={5} className="muted">Belum ada ruang.</td></tr>}
          {rows.map((r) => (
            <tr key={r.id} className={r.aktif ? '' : 'dim'}>
              <td>{r.kode}</td><td>{r.nama ?? '-'}</td><td>{r.kapasitas ?? '-'}</td><td>{r.aktif ? 'Aktif' : 'Nonaktif'}</td>
              <td>{allowed('jadwal', 'update') && <div className="actions"><button onClick={() => run(() => api(`/master/ruang/${r.id}`, { method: 'PATCH', body: JSON.stringify({ aktif: !r.aktif }) }))}>{r.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button></div>}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}
