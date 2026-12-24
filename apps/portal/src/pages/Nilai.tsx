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
  const list = usePaged<Item, { komponen: K[]; canWrite: boolean; canKomponen: boolean }>('/akademik/nilai/roster', { level_id: levelId, v: String(version) });
  const [pending, setPending] = useState<Record<string, string>>({}); // teks apa adanya, supaya angka lama bisa dihapus lalu diketik ulang
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setPending({}); }, [levelId, version]);
  const komponen = list.data?.komponen ?? [], canWrite = list.data?.canWrite ?? false;
  const teks = (it: Item, k: string) => pending[`${it.siswa_id}:${k}`] ?? String(it.nilai[k] ?? '');
  const salah = (v: string) => v !== '' && !(Number(v) >= 0 && Number(v) <= 100);
  const get = (it: Item, k: string) => { const v = teks(it, k); return v === '' || salah(v) ? undefined : Number(v); };
  const rata = (it: Item) => (komponen.length && komponen.every((k) => get(it, k.id) !== undefined) ? Math.round(komponen.reduce((s, k) => s + get(it, k.id)! * k.bobot, 0)) / 100 : null);
  const isi = Object.entries(pending).filter(([, v]) => v !== '');
  const n = isi.length;
  const adaSalah = isi.some(([, v]) => salah(v));
  useJagaIsian(n ? `${n} nilai` : '');
  async function save() {
    setError(''); setMsg('');
    try {
      await api('/akademik/nilai', { method: 'PUT', body: JSON.stringify({ level_id: levelId, rows: isi.map(([key, nilai]) => { const [siswa_id, komponen_id] = key.split(':'); return { siswa_id, komponen_id, nilai: Number(nilai) }; }) }) });
      setPending({}); setMsg('Nilai tersimpan.'); list.reload();
    } catch (e) { setError((e as Error).message); }
  }
  if (list.data && komponen.length === 0) return <div className="panel"><Kosong judul="Komponen nilai belum diatur">{list.data.canKomponen ? 'Klik Atur komponen & bobot di atas.' : 'Minta Koordinator Program atau Admin mengaturnya.'} Nilai baru bisa diisi setelah itu.</Kosong></div>;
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
                <td key={k.id}>{!canWrite ? (it.nilai[k.id] ?? '-') : <input className="num" type="number" min={0} max={100} step="0.01" aria-label={`${k.nama} ${it.nama}`} value={teks(it, k.id)} aria-invalid={salah(teks(it, k.id))}
                  onChange={(e) => { const v = e.target.value; setPending((p) => ({ ...p, [`${it.siswa_id}:${k.id}`]: v })); }}
                  onBlur={() => setPending((p) => { const c = { ...p }, key = `${it.siswa_id}:${k.id}`; if (c[key] === '' || c[key] === String(it.nilai[k.id])) delete c[key]; return c; })} />}</td>
              ))}
              <td><strong>{rata(it) ?? '-'}</strong></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <Pager data={list.data} onPage={list.setPage} />
      {canWrite && <div className="sticky-save"><button className="primary" disabled={!n || adaSalah} onClick={save}>Simpan nilai{n ? ` (${n} sel)` : ''}</button>{adaSalah && <span className="error" role="alert" style={{ margin: 0 }}>Nilai harus 0 sampai 100.</span>}</div>}
    </div>
  );
}

export default function Nilai() {
  const { allowed, cakupan } = useAuth();
  const lk = useLookups();
  const [guruLevels, setGuruLevels] = useState<Set<string> | null>(null);
  const [program, setProgram] = useState('');
  const [level, setLevel] = useState('');
  const [config, setConfig] = useState(false);
  const [version, setVersion] = useState(0);
  const limited = cakupan('nilai', 'read') === 'kelas';
  const canConfig = allowed('komponen_nilai', 'update');
  useEffect(() => { if (limited) api<{ items: { level_id: string }[] }>('/master/jadwal?pageSize=500').then((d) => setGuruLevels(new Set(d.items.map((j) => j.level_id)))); }, [limited]);
  const levels = useMemo(() => lk.levels.filter((l) => !limited || guruLevels?.has(String(l.value))), [lk.levels, limited, guruLevels]);
  const programs = lk.programs.filter((p) => levels.some((l) => l.group === p.value));
  // satu-satunya pilihan langsung terpilih, mis. guru yang hanya mengajar satu level
  const satuLevel = (prog: string) => { const ls = levels.filter((l) => String(l.group) === prog); return ls.length === 1 ? String(ls[0]!.value) : ''; };
  const ganti = (prog: string, lv: string) => { setProgram(prog); setLevel(lv); setConfig(false); };
  const satuProgram = programs.length === 1 ? String(programs[0]!.value) : '';
  useEffect(() => { if (satuProgram && !program) ganti(satuProgram, satuLevel(satuProgram)); }, [satuProgram]);
  return (
    <section className="stack">
      <div className="panel toolbar">
        <div className="actions pilih-nilai">
          <label>Program<select value={program} onChange={async (e) => { const v = e.target.value; if (await bolehTinggal()) ganti(v, satuLevel(v)); }}><option value="">Pilih program</option>
            {programs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
          <label>Level<select value={level} disabled={!program} onChange={async (e) => { const v = e.target.value; if (await bolehTinggal()) ganti(program, v); }}><option value="">{program ? 'Pilih level' : 'Pilih program dulu'}</option>
            {levels.filter((l) => String(l.group) === program).map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></label>
        </div>
        {level && canConfig && <button onClick={() => setConfig(!config)}>{config ? 'Tutup pengaturan' : 'Atur komponen & bobot'}</button>}
      </div>
      {level && config && <KomponenEditor levelId={level} onSaved={() => setVersion((v) => v + 1)} />}
      {level ? <Roster key={level} levelId={level} version={version} /> : <p className="muted">{limited && guruLevels && lk.levels.length > 0 && levels.length === 0 ? 'Anda belum punya kelas, jadi belum ada nilai untuk diisi.' : program ? 'Pilih level untuk melihat nilai.' : 'Pilih program, lalu level, untuk melihat nilai.'}</p>}
    </section>
  );
}
