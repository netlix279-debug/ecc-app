import { useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import Aksi from '../components/Aksi';
import Kosong, { BarisKosong } from '../components/Kosong';
import { bolehTinggal, useJagaIsian } from '../jaga';
import { Pager, SearchBox, usePaged } from '../paging';
import { useLookups } from './Lookups';

interface K { id: string; nama: string; bobot: number }
interface Item { siswa_id: string; nama: string; no_induk: string; nilai: Record<string, number>; rata: number | null }

function KomponenEditor({ levelId, onSaved }: { levelId: string; onSaved: () => void }) {
  const [rows, setRows] = useState<{ id?: string; nama: string; bobot: number }[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { api<{ items: K[] }>(`/akademik/komponen/${levelId}`).then((d) => setRows(d.items.length ? d.items : [{ nama: 'Tugas', bobot: 30 }, { nama: 'UTS', bobot: 30 }, { nama: 'UAS', bobot: 40 }])); }, [levelId]);
  const total = rows.reduce((s, r) => s + (Number(r.bobot) || 0), 0);
  const upd = (i: number, p: object) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...p } : r)));
  async function save() {
    setError(''); setMsg('');
    try { const d = await api<{ items: K[] }>(`/akademik/komponen/${levelId}`, { method: 'PUT', body: JSON.stringify({ items: rows.map((r) => ({ ...r, bobot: Number(r.bobot) })) }) }); setRows(d.items); setMsg('Komponen tersimpan.'); onSaved(); }
    catch (e) { setError((e as Error).message); }
  }
  return (
    <div className="panel narrow stack">
      <h3>Komponen & bobot nilai</h3>
      {error && <p className="error" role="alert">{error}</p>}{msg && <p className="notice">{msg}</p>}
      {rows.map((r, i) => (
        <div className="actions" key={r.id ?? i}>
          <input aria-label="Nama komponen" value={r.nama} onChange={(e) => upd(i, { nama: e.target.value })} />
          <input aria-label="Bobot (%)" className="num" type="number" min={1} max={100} value={r.bobot} onChange={(e) => upd(i, { bobot: e.target.value })} />%
          <Aksi ikon={Trash2} label="Hapus" bahaya disabled={rows.length <= 1} tanya={{ judul: `Hapus komponen ${r.nama || 'ini'}?`, isi: 'Baru berlaku setelah Anda klik Simpan komponen.' }} onClick={() => setRows(rows.filter((_, k) => k !== i))} />
        </div>
      ))}
      <div className="actions"><button type="button" onClick={() => setRows([...rows, { nama: '', bobot: 0 }])}>Tambah komponen</button>
        <span className={total === 100 ? 'muted' : 'error'}>Total {total}% (harus 100%)</span></div>
      <div><button className="primary" disabled={total !== 100 || rows.some((r) => !r.nama.trim())} onClick={save}>Simpan komponen</button></div>
    </div>
  );
}

function Roster({ levelId, version }: { levelId: string; version: number }) {
  const list = usePaged<Item, { komponen: K[] }>('/akademik/nilai/roster', { level_id: levelId, v: String(version) });
  const [pending, setPending] = useState<Record<string, number>>({});
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setPending({}); }, [levelId, version]);
  const komponen = list.data?.komponen ?? [];
  const get = (it: Item, k: string) => pending[`${it.siswa_id}:${k}`] ?? it.nilai[k];
  const rata = (it: Item) => (komponen.length && komponen.every((k) => get(it, k.id) !== undefined) ? Math.round(komponen.reduce((s, k) => s + get(it, k.id)! * k.bobot, 0)) / 100 : null);
  const n = Object.keys(pending).length;
  useJagaIsian(n ? `${n} nilai` : '');
  async function save() {
    setError(''); setMsg('');
    try {
      await api('/akademik/nilai', { method: 'PUT', body: JSON.stringify({ level_id: levelId, rows: Object.entries(pending).map(([key, nilai]) => { const [siswa_id, komponen_id] = key.split(':'); return { siswa_id, komponen_id, nilai }; }) }) });
      setPending({}); setMsg('Nilai tersimpan.'); list.reload();
    } catch (e) { setError((e as Error).message); }
  }
  if (list.data && komponen.length === 0) return <div className="panel"><Kosong judul="Komponen nilai belum diatur">Klik Atur komponen &amp; bobot di atas, atau minta Admin atau Staff mengaturnya. Nilai baru bisa diisi setelah itu.</Kosong></div>;
  return (
    <div className="panel">
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari siswa…" /></div>
      {(error || list.error) && <p className="error" role="alert">{error || list.error}</p>}{msg && <p className="notice" role="status">{msg}</p>}
      <div className="scroll"><table>
        <thead><tr><th>Nama</th>{komponen.map((k) => <th key={k.id}>{k.nama} ({k.bobot}%)</th>)}<th>Rata-rata</th></tr></thead>
        <tbody>
          {list.items.length === 0 && <BarisKosong kolom={komponen.length + 2} judul={list.q ? 'Tidak ada yang cocok' : 'Belum ada siswa di level ini'}>{!list.q && 'Siswa muncul setelah pendaftarannya di level ini disetujui.'}</BarisKosong>}
          {list.items.map((it) => (
            <tr key={it.siswa_id}>
              <td>{it.nama}<div className="muted">{it.no_induk}</div></td>
              {komponen.map((k) => (
                <td key={k.id}><input className="num" type="number" min={0} max={100} step="0.01" aria-label={`${k.nama} ${it.nama}`} value={get(it, k.id) ?? ''}
                  onChange={(e) => { const v = e.target.value; setPending((p) => { const c = { ...p }; if (v === '') delete c[`${it.siswa_id}:${k.id}`]; else c[`${it.siswa_id}:${k.id}`] = Number(v); return c; }); }} /></td>
              ))}
              <td><strong>{rata(it) ?? '-'}</strong></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <Pager data={list.data} onPage={list.setPage} />
      <div className="sticky-save"><button className="primary" disabled={!n} onClick={save}>Simpan nilai{n ? ` (${n} sel)` : ''}</button></div>
    </div>
  );
}

export default function Nilai() {
  const { hasRole } = useAuth();
  const lk = useLookups();
  const [guruLevels, setGuruLevels] = useState<Set<string> | null>(null);
  const [level, setLevel] = useState('');
  const [config, setConfig] = useState(false);
  const [version, setVersion] = useState(0);
  const limited = hasRole('Guru') && !hasRole('SA', 'Admin', 'Staff');
  const canConfig = hasRole('SA', 'Admin', 'Staff');
  useEffect(() => { if (limited) api<{ items: { level_id: string }[] }>('/master/jadwal?pageSize=500').then((d) => setGuruLevels(new Set(d.items.map((j) => j.level_id)))); }, [limited]);
  const options = useMemo(() => lk.levels.filter((l) => !limited || guruLevels?.has(String(l.value))), [lk.levels, limited, guruLevels]);
  const prog = (g: unknown) => String(lk.programs.find((p) => p.value === g)?.label ?? '');
  return (
    <section className="stack">
      <div className="panel toolbar">
        <label>Level<select value={level} onChange={async (e) => { const v = e.target.value; if (!(await bolehTinggal())) return; setLevel(v); setConfig(false); }}><option value="">— pilih level —</option>
          {options.map((l) => <option key={l.value} value={l.value}>{prog(l.group)} - {l.label}</option>)}</select></label>
        {level && canConfig && <button onClick={() => setConfig(!config)}>{config ? 'Tutup pengaturan' : 'Atur komponen & bobot'}</button>}
      </div>
      {level && config && <KomponenEditor levelId={level} onSaved={() => setVersion((v) => v + 1)} />}
      {level ? <Roster levelId={level} version={version} /> : <p className="muted">Pilih level untuk melihat dan mengisi nilai.</p>}
    </section>
  );
}
