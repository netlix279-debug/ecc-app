import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import Field from '../components/Field';
import { useForm } from '../form';
import { Pager, SearchBox, usePaged } from '../paging';

interface Row { id: string; kode: string; nama: string | null; kapasitas: number | null; aktif: boolean }

export default function Ruang() {
  const { allowed } = useAuth();
  const [error, setError] = useState('');
  const [form, setForm] = useState({ kode: '', nama: '', kapasitas: '' });
  const list = usePaged<Row>('/master/ruang');
  const rows = list.items;
  const load = async () => list.reload();
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); await load(); } catch (e) { setError((e as Error).message); } };
  const fm = useForm();
  const add = fm.submit(async () => {
    await api('/master/ruang', { method: 'POST', body: JSON.stringify({ kode: form.kode, nama: form.nama || null, kapasitas: form.kapasitas ? Number(form.kapasitas) : null }) });
    setForm({ kode: '', nama: '', kapasitas: '' });
    list.reload();
  });
  return (
    <section className="stack">
      {(error || list.error) && <p className="error" role="alert">{error || list.error}</p>}
      {allowed('jadwal', 'create') && (
        <form className="panel narrow" onSubmit={add} noValidate>
          <h2>Tambah ruang</h2>
          <Field label="Nomor / kode ruang *" name="kode" error={fm.errors.kode}><input value={form.kode} onChange={(e) => setForm({ ...form, kode: e.target.value })} required maxLength={30} /></Field>
          <Field label="Nama (opsional)" name="nama" error={fm.errors.nama}><input value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} /></Field>
          <Field label="Kapasitas" name="kapasitas" error={fm.errors.kapasitas}><input type="number" min={1} max={500} value={form.kapasitas} onChange={(e) => setForm({ ...form, kapasitas: e.target.value })} /></Field>
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <button className="primary" disabled={fm.busy}>Simpan</button>
        </form>
      )}
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari ruang…" /></div>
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
      </table><Pager data={list.data} onPage={list.setPage} /></div>
    </section>
  );
}
