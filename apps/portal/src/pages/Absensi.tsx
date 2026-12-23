import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { HARI } from '../resources';
import { tgl } from '@ecc/ui';
import { BarisKosong } from '../components/Kosong';
import { bolehTinggal, useJagaIsian } from '../jaga';
import { dariUrl, Pager, SearchBox, usePaged } from '../paging';
import { useLookups } from './Lookups';

interface Jadwal { id: string; program_id: number; level_id: string; guru_id: string; hari: number; jam_mulai: string; jam_selesai: string; tanggal_mulai: string; tanggal_selesai: string }
interface R { siswa_id: string; nama: string; no_induk: string; status: string | null; catatan: string | null }
/** Pertemuan yang digantikan guru yang login. */
interface Ganti { jadwal_id: string; tanggal: string; jam_mulai: string; jam_selesai: string; program: string; level: string; guru: string }
const STATUSES = [['hadir', 'Hadir'], ['izin', 'Izin'], ['sakit', 'Sakit'], ['alpa', 'Alpa']] as const;

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Tanggal terakhir (<= hari ini) yang jatuh pada hari jadwal dan masih dalam periodenya. */
function lastMeeting(j: Jadwal): string {
  const d = new Date();
  for (let i = 0; i < 400; i++) {
    const day = d.getDay() === 0 ? 7 : d.getDay();
    const s = iso(d);
    if (day === j.hari && s >= j.tanggal_mulai && s <= j.tanggal_selesai) return s;
    d.setDate(d.getDate() - 1);
  }
  return iso(new Date());
}

function Roster({ jadwalId, tanggal }: { jadwalId: string; tanggal: string }) {
  const list = usePaged<R, { pertemuan?: { status: 'diganti' | 'ditiadakan' | null; pengganti: string | null; guru: string } | null }>('/akademik/absensi/roster', { jadwal_id: jadwalId, tanggal });
  const [pending, setPending] = useState<Record<string, { status: string; catatan: string | null }>>({});
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setPending({}); setMsg(''); }, [jadwalId, tanggal]);
  const value = (r: R) => pending[r.siswa_id]?.status ?? r.status ?? '';
  const set = (r: R, status: string) => setPending((p) => ({ ...p, [r.siswa_id]: { status, catatan: r.catatan } }));
  const n = Object.keys(pending).length;
  useJagaIsian(n ? `Absensi ${n} siswa` : '');
  const p = list.data?.pertemuan;
  if (p?.status === 'ditiadakan') return <p className="notice" role="status">Pertemuan ini ditiadakan, jadi tidak ada absensi.</p>;
  async function save() {
    setError(''); setMsg('');
    try {
      await api('/akademik/absensi', { method: 'PUT', body: JSON.stringify({ jadwal_id: jadwalId, tanggal, rows: Object.entries(pending).map(([siswa_id, v]) => ({ siswa_id, ...v })) }) });
      setPending({}); setMsg('Absensi tersimpan.'); list.reload();
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <div className="panel">
      {p?.status === 'diganti' && <p className="notice" role="status">Guru pengganti: {p.pengganti} (menggantikan {p.guru}).</p>}
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari siswa…" />
        <button onClick={() => list.items.forEach((r) => !value(r) && set(r, 'hadir'))}>Tandai hadir yang kosong (halaman ini)</button></div>
      {(error || list.error) && <p className="error" role="alert">{error || list.error}</p>}
      {msg && <p className="notice" role="status">{msg}</p>}
      <table>
        <thead><tr><th>No. induk</th><th>Nama</th><th>Kehadiran</th></tr></thead>
        <tbody>
          {list.items.length === 0 && <BarisKosong kolom={3} judul={list.q ? 'Tidak ada yang cocok' : 'Belum ada siswa di kelas ini'}>{!list.q && 'Siswa masuk ke kelas setelah jadwalnya dipilih di data siswa atau saat pendaftaran disetujui.'}</BarisKosong>}
          {list.items.map((r) => (
            <tr key={r.siswa_id}>
              <td>{r.no_induk}</td><td>{r.nama}</td>
              <td><div className="radios" role="radiogroup" aria-label={`Kehadiran ${r.nama}`}>
                {STATUSES.map(([k, label]) => <label key={k}><input type="radio" name={r.siswa_id} checked={value(r) === k} onChange={() => set(r, k)} /><span>{label}</span></label>)}
              </div></td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager data={list.data} onPage={list.setPage} />
      <div className="sticky-save"><button className="primary" disabled={!n} onClick={save}>Simpan absensi{n ? ` (${n} perubahan)` : ''}</button><span className="muted">Perubahan di halaman lain ikut tersimpan.</span></div>
    </div>
  );
}

function History() {
  const list = usePaged<{ id: string; tanggal: string; status: string; siswa: string; no_induk: string; guru: string; menggantikan: string | null; program: string; level: string }>('/akademik/absensi');
  return (
    <section className="stack">
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari siswa atau guru…" /></div>
      {list.error && <p className="error" role="alert">{list.error}</p>}
      <div className="panel scroll"><table data-kartu="Siswa,Tanggal,Status">
        <thead><tr><th>Tanggal</th><th>Siswa</th><th>Program</th><th>Guru</th><th>Status</th></tr></thead>
        <tbody>
          {list.data && list.items.length === 0 && <BarisKosong kolom={5} judul={list.q ? 'Tidak ada yang cocok' : 'Belum ada absensi'}>{!list.q && 'Kehadiran yang disimpan di tab Input absensi tercatat di sini.'}</BarisKosong>}
          {list.items.map((r) => <tr key={r.id}><td>{tgl(r.tanggal)}</td><td>{r.siswa}</td><td>{r.program} - {r.level}</td><td>{r.guru}{r.menggantikan && <><br /><small className="muted">menggantikan {r.menggantikan}</small></>}</td><td><span className={`status ${r.status === 'hadir' ? 'approved' : r.status === 'alpa' ? 'rejected' : 'pending'}`}>{STATUSES.find(([k]) => k === r.status)?.[1] ?? r.status}</span></td></tr>)}
        </tbody>
      </table><Pager data={list.data} onPage={list.setPage} /></div>
    </section>
  );
}

export default function Absensi() {
  const { hasRole } = useAuth();
  const canInput = hasRole('SA', 'Admin', 'Guru', 'Staff');
  const [tab, setTab] = useState<'input' | 'riwayat'>(canInput ? 'input' : 'riwayat');
  const lk = useLookups();
  const [jadwal, setJadwal] = useState<Jadwal[]>([]);
  const [ganti, setGanti] = useState<Ganti[]>([]);
  const [sel, setSel] = useState(dariUrl('jadwal')); // id jadwal, atau "id@tanggal" untuk kelas yang digantikan
  const [tanggal, setTanggal] = useState(dariUrl('tanggal'));
  useEffect(() => { if (canInput) api<{ items: Jadwal[] }>('/master/jadwal?pageSize=500').then((d) => setJadwal(d.items.filter((j) => (j as any).status === 'approved'))).catch(() => {}); }, [canInput]);
  useEffect(() => { if (hasRole('Guru')) api<{ items: Ganti[] }>('/pertemuan/saya').then((d) => setGanti(d.items)).catch(() => {}); }, []);
  const label = (j: Jadwal) => {
    const nm = (src: 'programs' | 'levels' | 'guru', v: string | number) => String(lk[src].find((o) => o.value === v)?.label ?? '?');
    return `${nm('programs', j.program_id)} ${nm('levels', j.level_id)} · ${HARI[j.hari]} ${j.jam_mulai}-${j.jam_selesai} · ${nm('guru', j.guru_id)}`;
  };
  const cur = useMemo(() => jadwal.find((j) => j.id === sel), [jadwal, sel]);
  const [selGanti, tglGanti] = sel.includes('@') ? sel.split('@') as [string, string] : [null, ''];
  return (
    <section className="stack">
      <div className="tabs" role="tablist">
        {canInput && <button role="tab" aria-selected={tab === 'input'} className={tab === 'input' ? 'active' : ''} onClick={() => setTab('input')}>Input absensi</button>}
        <button role="tab" aria-selected={tab === 'riwayat'} className={tab === 'riwayat' ? 'active' : ''} onClick={async () => { if (await bolehTinggal()) setTab('riwayat'); }}>Riwayat</button>
      </div>
      {tab === 'riwayat' ? <History /> : (
        <>
          <div className="panel grid2">
            <label>Jadwal<select value={sel} onChange={async (e) => { const v = e.target.value; if (!(await bolehTinggal())) return; setSel(v); const j = jadwal.find((x) => x.id === v); setTanggal(j ? lastMeeting(j) : v.split('@')[1] ?? ''); }}>
              <option value="">— pilih jadwal —</option>{jadwal.map((j) => <option key={j.id} value={j.id}>{label(j)}</option>)}
              {ganti.length > 0 && <optgroup label="Kelas yang Anda gantikan">{ganti.map((g) => <option key={g.jadwal_id + g.tanggal} value={`${g.jadwal_id}@${g.tanggal}`}>{`${g.program} ${g.level} · ${tgl(g.tanggal)} ${g.jam_mulai}-${g.jam_selesai} · menggantikan ${g.guru}`}</option>)}</optgroup>}</select></label>
            <label>Tanggal pertemuan<input type="date" value={tanggal} min={cur?.tanggal_mulai} max={iso(new Date())} onChange={async (e) => { const v = e.target.value; if (await bolehTinggal()) setTanggal(v); }} disabled={!cur} /></label>
          </div>
          {selGanti ? <Roster key={sel} jadwalId={selGanti} tanggal={tglGanti} /> : cur && tanggal && <Roster key={sel + tanggal} jadwalId={sel} tanggal={tanggal} />}
          {!cur && !selGanti && <p className="muted">Pilih jadwal untuk mengisi absensi. Tanggal harus jatuh pada hari jadwal.</p>}
        </>
      )}
    </section>
  );
}
