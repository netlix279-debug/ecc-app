import { Eye } from 'lucide-react';
import Aksi from '../components/Aksi';
import { Drawer, ui } from '../components/Ui';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { tgl } from '@ecc/ui';
import { BarisKosong } from '../components/Kosong';
import Field from '../components/Field';
import { useForm } from '../form';
import { Pager, SearchBox, usePaged } from '../paging';
import { useLookups } from './Lookups';

export interface Snap { komponen: { nama: string; bobot: number; nilai: number | null }[]; lengkap: boolean; absensi: { hadir: number; izin: number; sakit: number; alpa: number; total: number; persen: number | null }; ujian: { nama: string; jenis: string; tanggal: string; nilai: number }[] }
interface Row { id: string; siswa_nama: string; no_induk: string; program: string; level: string; periode: string; status: 'draft' | 'terbit'; rata_rata: number | null }
interface Extra { canGenerate: boolean; canPublish: boolean; canEdit: boolean }
interface Det extends Row { snapshot: Snap; catatan: string | null }

export function RaportView({ d }: { d: Det }) {
  const s = d.snapshot;
  return (
    <div className="stack">
      <dl className="kv">
        <div><dt>Siswa</dt><dd>{d.siswa_nama} <span className="muted">{d.no_induk}</span></dd></div>
        <div><dt>Program / level</dt><dd>{d.program} - {d.level}</dd></div>
        <div><dt>Periode</dt><dd>{d.periode}</dd></div>
        <div><dt>Rata-rata nilai</dt><dd><strong>{d.rata_rata ?? 'Belum lengkap'}</strong></dd></div>
      </dl>
      <table className="ringkas">
        <thead><tr><th>Komponen</th><th>Bobot</th><th>Nilai</th></tr></thead>
        <tbody>
          {s.komponen.length === 0 && <tr><td colSpan={3} className="muted">Komponen nilai level ini belum diatur.</td></tr>}
          {s.komponen.map((k) => <tr key={k.nama}><td>{k.nama}</td><td>{k.bobot}%</td><td>{k.nilai ?? <span className="muted">belum diisi</span>}</td></tr>)}
        </tbody>
      </table>
      <p style={{ margin: 0 }}>Kehadiran: <strong>{s.absensi.persen === null ? '-' : s.absensi.persen + '%'}</strong> <span className="muted">(hadir {s.absensi.hadir}, izin {s.absensi.izin}, sakit {s.absensi.sakit}, alpa {s.absensi.alpa}; {s.absensi.total} pertemuan)</span></p>
      {s.ujian.length > 0 && (
        <table className="ringkas">
          <thead><tr><th>Ujian / try out</th><th>Tanggal</th><th>Hasil</th></tr></thead>
          <tbody>{s.ujian.map((u) => <tr key={u.nama + u.tanggal}><td>{u.nama}</td><td>{tgl(u.tanggal)}</td><td>{u.nilai}</td></tr>)}</tbody>
        </table>
      )}
      {d.catatan && <p><strong>Catatan guru:</strong> {d.catatan}</p>}
    </div>
  );
}

function DetailPanel({ id, x, onChanged, onDeleted }: { id: string; x: Extra; onChanged: () => void; onDeleted: () => void }) {
  const { allowed } = useAuth();
  const [d, setD] = useState<Det | null>(null);
  const [tick, setTick] = useState(0);
  const [catatan, setCatatan] = useState('');
  const [msg, setMsg] = useState('');
  const fm = useForm();
  const load = () => api<Det>(`/raport/${id}`).then((r) => { setD(r); setCatatan(r.catatan ?? ''); });
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);
  const act = (path: string, method: string, body?: object, ok = '', tanya?: Parameters<typeof ui.confirm>[0]) => fm.submit(async () => {
    if (tanya && !(await ui.confirm(tanya))) return;
    await api(`/raport/${id}${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
    setMsg(ok); setTick(tick + 1); await load(); onChanged();
  });
  const hapus = fm.submit(async () => {
    if (!(await ui.confirm({ title: `Hapus draft raport ${d?.siswa_nama}?`, message: 'Catatan guru di draft ini ikut terhapus dan tidak bisa dikembalikan.', confirmLabel: 'Hapus draft', danger: true }))) return;
    await api(`/raport/${id}`, { method: 'DELETE' });
    ui.toast('Draft raport dihapus.'); onDeleted();
  });
  if (!d) return <div className="panel"><p className="muted">Memuat…</p></div>;
  const draft = d.status === 'draft';
  return (
    <div className="panel stack">
      <div className="toolbar"><h3 style={{ margin: 0 }}>Raport <span className={'status ' + (draft ? 'pending' : 'approved')}>{draft ? 'Draft' : 'Terbit'}</span></h3></div>
      {msg && <p className="notice" role="status">{msg}</p>}
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <RaportView d={d} />
      {draft && x.canEdit && (
        <form className="stack" noValidate onSubmit={act('', 'PATCH', { catatan }, 'Catatan disimpan.')}>
          <Field label="Catatan guru" name="catatan" error={fm.errors.catatan}><textarea rows={3} maxLength={1000} value={catatan} onChange={(e) => setCatatan(e.target.value)} /></Field>
          <div><button disabled={fm.busy}>Simpan catatan</button></div>
        </form>
      )}
      {draft && (
        <div className="actions">
          {x.canGenerate && <form onSubmit={act('/refresh', 'POST', undefined, 'Nilai dan absensi diperbarui.', { title: 'Hitung ulang nilai & absensi?', message: 'Isi draft diganti dengan nilai dan absensi terbaru. Catatan guru tidak berubah.', confirmLabel: 'Hitung ulang' })}><button disabled={fm.busy}>Hitung ulang nilai &amp; absensi</button></form>}
          {x.canPublish && <form onSubmit={act('/terbit', 'POST', undefined, 'Raport diterbitkan dan kini terlihat oleh siswa.', { title: `Terbitkan raport ${d.siswa_nama}?`, message: 'Siswa langsung bisa melihatnya, dan raport tidak bisa diubah lagi.', confirmLabel: 'Terbitkan' })}><button className="primary" disabled={fm.busy}>Terbitkan</button></form>}
          {allowed('raport', 'delete') && <form onSubmit={hapus}><button className="danger" disabled={fm.busy}>Hapus draft</button></form>}
        </div>
      )}
    </div>
  );
}

export default function Raport() {
  const lk = useLookups();
  const [status, setStatus] = useState('');
  const list = usePaged<Row, Extra>('/raport', status ? { status } : {});
  const [sel, setSel] = useState<string | null>(null);
  const [gen, setGen] = useState(false);
  const [f, setF] = useState({ program_id: '', level_id: '', periode: '' });
  const [msg, setMsg] = useState('');
  const fm = useForm();
  const x = list.data ?? { canGenerate: false, canPublish: false, canEdit: false, items: [], total: 0, page: 1, pageSize: 8 };
  return (
    <div className="stack">
      {msg && <p className="notice" role="status">{msg}</p>}
      {list.error && <p className="error" role="alert">{list.error}</p>}
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari siswa / periode…" />
        <div className="actions">
          <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Semua status</option><option value="draft">Draft</option><option value="terbit">Terbit</option></select>
          {x.canGenerate && <button className="primary" onClick={() => setGen(!gen)}>Buat raport</button>}
        </div>
      </div>
      {gen && (
        <form className="panel stack" noValidate onSubmit={fm.submit(async () => {
          const r = await api<{ dibuat: number; dilewati: number }>('/raport/generate', { method: 'POST', body: JSON.stringify({ program_id: Number(f.program_id), level_id: f.level_id, periode: f.periode }) });
          setMsg(`${r.dibuat} draft raport dibuat, ${r.dilewati} sudah ada.`); setGen(false); list.reload();
        })}>
          <h3 style={{ margin: 0 }}>Buat draft raport satu level</h3>
          <p className="muted" style={{ margin: 0 }}>Draft dibuat untuk semua siswa aktif di level ini dengan nilai dan absensi saat ini. Guru melengkapi catatan, lalu Koordinator Program, Admin, atau SA menerbitkan.</p>
          <div className="grid2">
            <Field label="Program *" name="program_id" error={fm.errors.program_id}><select required value={f.program_id} onChange={(e) => setF({ ...f, program_id: e.target.value, level_id: '' })}><option value="">Pilih program</option>{lk.programs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></Field>
            <Field label="Level *" name="level_id" error={fm.errors.level_id}><select required value={f.level_id} onChange={(e) => setF({ ...f, level_id: e.target.value })}><option value="">Pilih level</option>{lk.levels.filter((l) => String(l.group) === f.program_id).map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></Field>
            <Field label="Periode *" name="periode" hint="mis. Semester Ganjil 2026" error={fm.errors.periode}><input required maxLength={80} value={f.periode} onChange={(e) => setF({ ...f, periode: e.target.value })} /></Field>
          </div>
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <div><button className="primary" disabled={fm.busy}>Buat draft</button></div>
        </form>
      )}
      {sel && <Drawer onClose={() => setSel(null)}><DetailPanel key={sel} id={sel} x={x} onChanged={list.reload} onDeleted={() => { setSel(null); list.reload(); }} /></Drawer>}
      <div className="panel">
        <table data-kartu="Siswa,Periode,Status">
          <thead><tr><th>Siswa</th><th>Program</th><th>Level</th><th>Periode</th><th>Rata-rata</th><th>Status</th><th className="kol-aksi">Aksi</th></tr></thead>
          <tbody>
            {list.items.length === 0 && (list.data ? <BarisKosong kolom={7} judul={list.q || status ? 'Tidak ada yang cocok' : 'Belum ada raport'} {...(x.canGenerate && !list.q && !status ? { tombol: 'Buat raport', onClick: () => setGen(true) } : {})}>{!list.q && !status && 'Raport dibuat per level di akhir periode, lalu diterbitkan supaya terlihat oleh siswa.'}</BarisKosong> : <tr><td colSpan={7} className="muted">Memuat…</td></tr>)}
            {list.items.map((r) => (
              <tr key={r.id}><td>{r.siswa_nama}</td><td>{r.program}</td><td>{r.level}</td><td>{r.periode}</td><td className="nw">{r.rata_rata ?? '-'}</td>
                <td><span className={'status ' + (r.status === 'terbit' ? 'approved' : 'pending')}>{r.status === 'terbit' ? 'Terbit' : 'Draft'}</span></td>
                <td><div className="actions"><Aksi ikon={Eye} label="Lihat" onClick={() => setSel(r.id)} /></div></td></tr>
            ))}
          </tbody>
        </table>
        <Pager data={list.data} onPage={list.setPage} />
      </div>
    </div>
  );
}
