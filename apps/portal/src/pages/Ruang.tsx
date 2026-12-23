import { useState } from 'react';
import { Power, PowerOff } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import Aksi from '../components/Aksi';
import { Drawer } from '../components/Ui';
import { BarisKosong } from '../components/Kosong';
import Field from '../components/Field';
import { useForm } from '../form';
import { Pager, SearchBox, usePaged } from '../paging';

interface Row { id: string; kode: string; nama: string | null; kapasitas: number | null; aktif: boolean }

export default function Ruang() {
  const { allowed } = useAuth();
  const [error, setError] = useState('');
  const [form, setForm] = useState({ kode: '', nama: '', kapasitas: '' });
  const [creating, setCreating] = useState(false);
  const list = usePaged<Row>('/master/ruang');
  const rows = list.items;
  const load = async () => list.reload();
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); await load(); } catch (e) { setError((e as Error).message); } };
  const fm = useForm();
  const add = fm.submit(async () => {
    await api('/master/ruang', { method: 'POST', body: JSON.stringify({ kode: form.kode, nama: form.nama || null, kapasitas: form.kapasitas ? Number(form.kapasitas) : null }) });
    setForm({ kode: '', nama: '', kapasitas: '' });
    setCreating(false);
    list.reload();
  });
  return (
    <section className="stack">
      {(error || list.error) && <p className="error" role="alert">{error || list.error}</p>}
      {creating && (
        <Drawer isian onClose={() => setCreating(false)}><form className="panel" onSubmit={add} noValidate>
          <h2>Tambah ruang</h2>
          <Field label="Nomor / kode ruang *" name="kode" error={fm.errors.kode}><input value={form.kode} onChange={(e) => setForm({ ...form, kode: e.target.value })} required maxLength={30} /></Field>
          <Field label="Nama (opsional)" name="nama" error={fm.errors.nama}><input value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} /></Field>
          <Field label="Kapasitas" name="kapasitas" error={fm.errors.kapasitas}><input type="number" min={1} max={500} value={form.kapasitas} onChange={(e) => setForm({ ...form, kapasitas: e.target.value })} /></Field>
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <div className="actions"><button className="primary" disabled={fm.busy}>Simpan</button><button type="button" onClick={() => { fm.clear(); setCreating(false); }}>Batal</button></div>
        </form></Drawer>
      )}
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari ruang…" />{allowed('jadwal', 'create') && <button className="primary" onClick={() => setCreating(true)}>Tambah ruang</button>}</div>
      <div className="panel"><table data-kartu="Ruang,Nama,Status">
        <thead><tr><th>Ruang</th><th>Nama</th><th>Kapasitas</th><th>Status</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>
          {list.data && rows.length === 0 && (list.q
            ? <BarisKosong kolom={5} judul="Tidak ada yang cocok" tombol="Hapus pencarian" onClick={() => list.setQ('')} />
            : <BarisKosong kolom={5} judul="Belum ada ruang" {...(allowed('jadwal', 'create') ? { tombol: 'Tambah ruang', onClick: () => setCreating(true) } : {})}>Setiap jadwal memerlukan ruang. Kapasitasnya membatasi jumlah siswa per kelas.</BarisKosong>)}
          {rows.map((r) => (
            <tr key={r.id} className={r.aktif ? '' : 'dim'}>
              <td>{r.kode}</td><td>{r.nama ?? '-'}</td><td>{r.kapasitas ?? '-'}</td><td><span className={`status ${r.aktif ? 'approved' : 'inactive'}`}>{r.aktif ? 'Aktif' : 'Nonaktif'}</span></td>
              <td>{allowed('jadwal', 'update') && <div className="actions"><Aksi ikon={r.aktif ? PowerOff : Power} label={r.aktif ? 'Nonaktifkan' : 'Aktifkan'} bahaya={r.aktif} tanya={{ judul: `${r.aktif ? 'Nonaktifkan' : 'Aktifkan kembali'} ruang ${r.kode}?`, isi: r.aktif ? 'Ruang ini tidak bisa dipilih lagi untuk jadwal baru.' : 'Ruang ini bisa dipilih lagi untuk jadwal.' }} onClick={() => run(() => api(`/master/ruang/${r.id}`, { method: 'PATCH', body: JSON.stringify({ aktif: !r.aktif }) }))} /></div>}</td>
            </tr>
          ))}
        </tbody>
      </table><Pager data={list.data} onPage={list.setPage} /></div>
    </section>
  );
}
