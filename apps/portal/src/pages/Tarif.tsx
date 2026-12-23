import { Trash2 } from 'lucide-react';
import Aksi from '../components/Aksi';
import { ui } from '../components/Ui';
import { useState } from 'react';
import { api } from '../api';
import { InputRupiah } from '@ecc/ui';
import { BarisKosong } from '../components/Kosong';
import Field from '../components/Field';
import { useForm } from '../form';
import { useLookups } from './Lookups';
import { useEffect } from 'react';
import { rp } from './Tagihan';

interface Row { id: string; program_id: number; program: string; level_id: string | null; level: string | null; tipe: string; harga: number }
const TIPE: Record<string, string> = { bulanan: 'Bulanan (per bulan)', paket4: 'Paket 4 bulan (total)', paket6: 'Paket 6 bulan (total)' };

export default function Tarif() {
  const lk = useLookups();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [canWrite, setCanWrite] = useState(false);
  const [tick, setTick] = useState(0);
  const [msg, setMsg] = useState('');
  const [f, setF] = useState({ program_id: '', level_id: '', tipe: 'bulanan', harga: '' });
  const fm = useForm();
  useEffect(() => { api<{ items: Row[]; canWrite: boolean }>('/keuangan/tarif').then((d) => { setRows(d.items); setCanWrite(d.canWrite); }); }, [tick]);
  const levels = lk.levels.filter((l) => String(l.group) === f.program_id);
  return (
    <div className="stack">
      {msg && <p className="notice" role="status">{msg}</p>}
      <p className="muted" style={{ margin: 0 }}>Tarif level tertentu didahulukan; jika tidak ada dipakai tarif umum program. Paket 4/6 bulan adalah harga total paket.</p>
      {canWrite && (
        <form className="panel stack" noValidate onSubmit={fm.submit(async () => {
          await api('/keuangan/tarif', { method: 'PUT', body: JSON.stringify({ program_id: Number(f.program_id), level_id: f.level_id || null, tipe: f.tipe, harga: f.harga === '' ? undefined : Number(f.harga) }) });
          setMsg('Tarif disimpan.'); setTick((t) => t + 1);
        })}>
          <h3 style={{ margin: 0 }}>Atur tarif</h3>
          <div className="grid2 empat">
            <Field label="Program *" name="program_id" error={fm.errors.program_id}><select required value={f.program_id} onChange={(e) => setF({ ...f, program_id: e.target.value, level_id: '' })}><option value="">Pilih program</option>{lk.programs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></Field>
            <Field label="Level" name="level_id" hint="Kosongkan untuk semua level" error={fm.errors.level_id}><select value={f.level_id} onChange={(e) => setF({ ...f, level_id: e.target.value })}><option value="">Semua level</option>{levels.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></Field>
            <Field label="Jenis tarif *" name="tipe" error={fm.errors.tipe}><select value={f.tipe} onChange={(e) => setF({ ...f, tipe: e.target.value })}>{Object.entries(TIPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Harga (Rp) *" name="harga" error={fm.errors.harga}><InputRupiah required value={f.harga} onChange={(harga) => setF({ ...f, harga })} /></Field>
          </div>
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <div><button className="primary" disabled={fm.busy}>Simpan tarif</button></div>
        </form>
      )}
      <div className="panel">
        <table data-kartu="Program,Level,Jenis,Harga">
          <thead><tr><th>Program</th><th>Level</th><th>Jenis</th><th>Harga</th>{canWrite && <th className="kol-aksi">Aksi</th>}</tr></thead>
          <tbody>
            {rows && rows.length === 0 && <BarisKosong kolom={5} judul="Belum ada tarif">Tagihan biaya kursus baru bisa dibuat setelah tarifnya ada.{canWrite && ' Isi formulir Atur tarif di atas.'}</BarisKosong>}
            {!rows && <tr><td colSpan={5} className="muted">Memuat…</td></tr>}
            {rows?.map((r) => (
              <tr key={r.id}><td>{r.program}</td><td>{r.level ?? 'Semua level'}</td><td>{TIPE[r.tipe]}</td><td>{rp(r.harga)}</td>
                {canWrite && <td><div className="actions"><Aksi ikon={Trash2} label="Hapus" bahaya tanya={{ judul: 'Hapus tarif ini?', isi: <strong>{r.program}, {r.level ?? 'semua level'}, {TIPE[r.tipe]}: {rp(r.harga)}</strong>, tombol: 'Hapus tarif' }} onClick={async () => { try { await api(`/keuangan/tarif/${r.id}`, { method: 'DELETE' }); setTick((t) => t + 1); } catch (e) { ui.toast((e as Error).message, 'error'); } }} /></div></td>}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
