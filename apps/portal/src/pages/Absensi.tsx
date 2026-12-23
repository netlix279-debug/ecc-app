import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { tanggalPanjang, tgl } from '@ecc/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { BarisKelas, type Kelas } from '../components/BerandaPeran';
import Kosong, { BarisKosong } from '../components/Kosong';
import Loading from '../components/Loading';
import { ui } from '../components/Ui';
import { bolehTinggal, useJagaIsian } from '../jaga';
import { Pager, SearchBox, usePaged } from '../paging';
import { HARI } from '../resources';
import { useLookups } from './Lookups';

interface Jadwal { id: string; program_id: number; level_id: string; guru_id: string; hari: number; jam_mulai: string; jam_selesai: string; tanggal_mulai: string; tanggal_selesai: string; status: string }
/** `baru` = terdaftar setelah tanggal pertemuan. */
interface R { siswa_id: string; nama: string; no_induk: string; status: string | null; catatan: string | null; baru: boolean }
interface Daftar {
  items: R[];
  kelas: { program: string; level: string; ruang: string; jam_mulai: string; jam_selesai: string };
  /** null = tanggalnya bukan pertemuan kelas ini */
  pertemuan: { status: 'diganti' | 'ditiadakan' | null; pengganti: string | null; guru: string; libur: boolean } | null;
}
/** Pertemuan yang digantikan guru yang login. */
interface Ganti { jadwal_id: string; tanggal: string; jam_mulai: string; jam_selesai: string; program: string; level: string; guru: string }
const STATUSES = [['hadir', 'Hadir'], ['izin', 'Izin'], ['sakit', 'Sakit'], ['alpa', 'Alpa']] as const;
const BANYAK = 8;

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

/** Satu pertemuan. Bila belum pernah diisi, semua siswa langsung "hadir", jadi pengisi cukup mengubah yang tidak hadir. */
function Roster({ jadwalId, tanggal, bolehBaru }: { jadwalId: string; tanggal: string; bolehBaru: boolean }) {
  const pindah = useNavigate();
  const [d, setD] = useState<Daftar | null>(null);
  const [isi, setIsi] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selesai, setSelesai] = useState(false);
  useEffect(() => {
    let batal = false;
    api<Daftar>(`/akademik/absensi/roster?${new URLSearchParams({ jadwal_id: jadwalId, tanggal, pageSize: '500' })}`)
      .then((x) => { if (!batal) setD(x); }).catch((e) => { if (!batal) setError(e.message); });
    return () => { batal = true; };
  }, [jadwalId, tanggal]);

  const items = d?.items ?? [];
  const m = d?.pertemuan;
  const baruDiisi = items.every((r) => !r.status);
  const otomatis = bolehBaru && baruDiisi && !!m && !m.libur;
  const awal = (r: R) => r.status ?? (otomatis && !r.baru ? 'hadir' : '');
  const nilai = (r: R) => isi[r.siswa_id] ?? awal(r);
  const diubah = items.filter((r) => nilai(r) !== awal(r));
  const simpanan = items.filter((r) => nilai(r) && nilai(r) !== r.status);
  const kosong = items.filter((r) => !nilai(r));
  const rekap = STATUSES.map(([k, label]) => [items.filter((r) => nilai(r) === k).length, label.toLowerCase()] as const).filter(([n]) => n).map(([n, l]) => `${n} ${l}`).join(', ');
  useJagaIsian(!selesai && diubah.length ? `Absensi ${diubah.length} siswa` : '');
  useEffect(() => { if (selesai) pindah('/absensi', { replace: true }); }, [selesai]);

  async function save() {
    setError(''); setBusy(true);
    try {
      await api('/akademik/absensi', { method: 'PUT', body: JSON.stringify({ jadwal_id: jadwalId, tanggal,
        rows: simpanan.map((r) => ({ siswa_id: r.siswa_id, status: nilai(r), catatan: r.catatan, ...(isi[r.siswa_id] ? {} : { bawaan: true }) })) }) });
      ui.toast(`Absensi ${d!.kelas.level} ${tgl(tanggal)} tersimpan: ${rekap}.`);
      setSelesai(true);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  const kembali = <button type="button" onClick={() => pindah('/absensi')}><ArrowLeft size={16} aria-hidden /> Daftar kelas</button>;
  if (!d) return <div className="panel stack"><div>{kembali}</div>{error ? <p className="error" role="alert">{error}</p> : <Loading />}</div>;
  const halangan = !m ? 'Tidak ada pertemuan kelas ini pada tanggal tersebut. Pilih tanggal lain yang sesuai hari jadwalnya.'
    : m.status === 'ditiadakan' ? 'Pertemuan ini ditiadakan, jadi tidak ada absensi.'
    : tanggal > iso(new Date()) ? 'Pertemuan ini belum berlangsung, jadi absensinya belum bisa diisi.'
    : !bolehBaru && baruDiisi && items.length ? 'Absensi pertemuan ini belum diisi. Admin hanya bisa mengubah absensi yang sudah diisi guru atau staff.' : '';
  const tampil = q.trim() ? items.filter((r) => `${r.nama} ${r.no_induk}`.toLowerCase().includes(q.trim().toLowerCase())) : items;
  return (
    <div className="panel stack absen-panel">
      <div className="toolbar">
        <div><h2 style={{ margin: 0 }}>{d.kelas.program} {d.kelas.level}</h2>
          <span className="muted">{tanggalPanjang(tanggal)}, {d.kelas.jam_mulai}-{d.kelas.jam_selesai}, ruang {d.kelas.ruang}{m && `, ${m.pengganti ?? m.guru}`}</span></div>
        {kembali}
      </div>
      {m?.status === 'diganti' && <p className="notice" role="status">Guru pengganti: {m.pengganti} (menggantikan {m.guru}).</p>}
      {halangan ? <p className="notice" role="status">{halangan}</p> : items.length === 0
        ? <Kosong judul="Belum ada siswa di kelas ini">Siswa masuk ke kelas setelah jadwalnya dipilih di data siswa atau saat pendaftaran disetujui.</Kosong> : (
        <>
          {m?.libur && <p className="peringatan" style={{ margin: 0 }}>Tanggal ini libur di kalender. Isi hanya bila kelasnya tetap berjalan.</p>}
          {otomatis && <p className="notice">Semua siswa sudah ditandai hadir. Ubah yang tidak hadir saja, lalu simpan.</p>}
          {(items.length > 12 || kosong.length > 0) && (
            <div className="toolbar">
              {items.length > 12 && <SearchBox value={q} onChange={setQ} placeholder="Cari siswa…" />}
              {bolehBaru && kosong.length > 0 && <button type="button" onClick={() => setIsi((x) => ({ ...x, ...Object.fromEntries(kosong.map((r) => [r.siswa_id, 'hadir'])) }))}>Tandai hadir {kosong.length} siswa yang kosong</button>}
            </div>
          )}
          <ul className="absen">
            {tampil.map((r) => (
              <li key={r.siswa_id}>
                <div><strong>{r.nama}</strong><small className="muted">{r.no_induk}{r.baru && ', terdaftar setelah tanggal ini'}</small></div>
                <div className="radios" role="radiogroup" aria-label={`Kehadiran ${r.nama}`}>
                  {STATUSES.map(([k, label]) => <label key={k}><input type="radio" name={r.siswa_id} value={k} disabled={!bolehBaru && !r.status} checked={nilai(r) === k} onChange={() => setIsi((x) => ({ ...x, [r.siswa_id]: k }))} /><span>{label}</span></label>)}
                </div>
              </li>
            ))}
            {tampil.length === 0 && <li className="muted">Tidak ada siswa yang cocok.</li>}
          </ul>
          <div className="sticky-save">
            <button className="primary" disabled={busy || !simpanan.length} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan absensi'}</button>
            <span>{rekap || 'Belum ada yang ditandai'}{kosong.length > 0 && rekap && <span className="muted">, {kosong.length} belum ditandai</span>}</span>
          </div>
        </>
      )}
      {error && <p className="error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </div>
  );
}

/** Pertemuan yang tidak ada di daftar: lebih lama dari 14 hari, atau yang sudah diisi dan perlu diperbaiki. */
function PilihLain({ onBuka }: { onBuka: (jadwal: string, tanggal: string) => void }) {
  const { hasRole } = useAuth();
  const lk = useLookups();
  const [jadwal, setJadwal] = useState<Jadwal[]>([]);
  const [ganti, setGanti] = useState<Ganti[]>([]);
  const [sel, setSel] = useState(''); // id jadwal, atau "id@tanggal" untuk kelas yang digantikan
  const [tanggal, setTanggal] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { api<{ items: Jadwal[] }>('/master/jadwal?pageSize=500').then((d) => setJadwal(d.items.filter((j) => j.status === 'approved'))).catch((e) => setError(e.message)); }, []);
  useEffect(() => { if (hasRole('Guru')) api<{ items: Ganti[] }>('/pertemuan/saya').then((d) => setGanti(d.items)).catch(() => {}); }, []);
  const nm = (src: 'programs' | 'levels' | 'guru', v: string | number) => String(lk[src].find((o) => o.value === v)?.label ?? '…');
  const cur = useMemo(() => jadwal.find((j) => j.id === sel), [jadwal, sel]);
  return (
    <form className="panel stack" onSubmit={(e) => { e.preventDefault(); onBuka(sel.split('@')[0]!, tanggal); }}>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="grid2">
        <label>Jadwal<select required value={sel} onChange={(e) => { const v = e.target.value; setSel(v); const j = jadwal.find((x) => x.id === v); setTanggal(j ? lastMeeting(j) : v.split('@')[1] ?? ''); }}>
          <option value="">Pilih jadwal</option>
          {lk.programs.map((p) => { const js = jadwal.filter((j) => j.program_id === p.value); return js.length > 0 && <optgroup key={p.value} label={p.label}>{js.map((j) => <option key={j.id} value={j.id}>{`${nm('levels', j.level_id)}, ${HARI[j.hari]} ${j.jam_mulai}-${j.jam_selesai}, ${nm('guru', j.guru_id)}`}</option>)}</optgroup>; })}
          {ganti.length > 0 && <optgroup label="Kelas yang Anda gantikan">{ganti.map((g) => <option key={g.jadwal_id + g.tanggal} value={`${g.jadwal_id}@${g.tanggal}`}>{`${g.program} ${g.level}, ${tgl(g.tanggal)} ${g.jam_mulai}-${g.jam_selesai}, menggantikan ${g.guru}`}</option>)}</optgroup>}</select></label>
        <label>Tanggal pertemuan<input type="date" required value={tanggal} min={cur?.tanggal_mulai} max={iso(new Date())} onChange={(e) => setTanggal(e.target.value)} disabled={!cur} /></label>
      </div>
      <div className="actions"><button className="primary" disabled={!sel || !tanggal}>Buka absensi</button>{cur && <span className="hint">Kelas ini setiap hari {HARI[cur.hari]}.</span>}</div>
    </form>
  );
}

/** Daftar kerja: kelas hari ini dan yang belum diisi. Satu klik membuka absensinya. */
function DaftarKelas({ bolehBaru, onBuka }: { bolehBaru: boolean; onBuka: (jadwal: string, tanggal: string) => void }) {
  const { hasRole } = useAuth();
  const [d, setD] = useState<{ hari_ini: Kelas[]; belum: Kelas[] } | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [semua, setSemua] = useState(false);
  const [lain, setLain] = useState(false);
  useEffect(() => { api<{ hari_ini: Kelas[]; belum: Kelas[] }>('/akademik/absensi/pertemuan').then(setD).catch((e) => setError(e.message)); }, []);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!d) return <Loading />;
  const staf = hasRole('SA', 'Admin', 'Staff');
  const cocok = (k: Kelas) => `${k.program} ${k.level} ${k.guru} ${k.ruang}`.toLowerCase().includes(q.trim().toLowerCase());
  const hariIni = d.hari_ini.filter(cocok), belum = d.belum.filter(cocok);
  const cari = d.hari_ini.length + d.belum.length > BANYAK;
  const kosong = q.trim() ? 'Tidak ada kelas yang cocok.' : null;
  return (
    <>
      {cari && <div className="toolbar"><SearchBox value={q} onChange={setQ} placeholder="Cari program, level, atau guru…" /></div>}
      <section className="panel stack">
        <h2 style={{ margin: 0 }}>Kelas hari ini</h2>
        {hariIni.length === 0 ? <p className="muted" style={{ margin: 0 }}>{kosong ?? 'Tidak ada kelas hari ini.'}</p>
          : <ul className="kelas-list">{hariIni.map((k) => <BarisKelas key={k.jadwal_id} k={k} guru={staf} bolehIsi={bolehBaru} />)}</ul>}
      </section>
      <section className="panel stack">
        <h2 style={{ margin: 0 }}>Belum diisi{belum.length > 0 && ` (${belum.length})`}</h2>
        {belum.length === 0 ? <p className="muted" style={{ margin: 0 }}>{kosong ?? 'Semua absensi 14 hari terakhir sudah diisi.'}</p>
          : <ul className="kelas-list">{(semua ? belum : belum.slice(0, BANYAK)).map((k) => <BarisKelas key={k.jadwal_id + k.tanggal} k={k} denganTanggal guru={staf} bolehIsi={bolehBaru} />)}</ul>}
        {belum.length > BANYAK && !semua && <div><button onClick={() => setSemua(true)}>Tampilkan semua ({belum.length})</button></div>}
        {belum.length > 0 && <small className="muted">Pertemuan 14 hari terakhir.</small>}
      </section>
      {lain ? <PilihLain onBuka={onBuka} /> : <div><button onClick={() => setLain(true)}>Kelas atau tanggal lain</button></div>}
    </>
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
          {list.data && list.items.length === 0 && <BarisKosong kolom={5} judul={list.q ? 'Tidak ada yang cocok' : 'Belum ada absensi'}>{!list.q && 'Kehadiran yang disimpan di tab Isi absensi tercatat di sini.'}</BarisKosong>}
          {list.items.map((r) => <tr key={r.id}><td>{tgl(r.tanggal)}</td><td>{r.siswa}</td><td>{r.program} - {r.level}</td><td>{r.guru}{r.menggantikan && <><br /><small className="muted">menggantikan {r.menggantikan}</small></>}</td><td><span className={`status ${r.status === 'hadir' ? 'approved' : r.status === 'alpa' ? 'rejected' : 'pending'}`}>{STATUSES.find(([k]) => k === r.status)?.[1] ?? r.status}</span></td></tr>)}
        </tbody>
      </table><Pager data={list.data} onPage={list.setPage} /></div>
    </section>
  );
}

export default function Absensi() {
  const { hasRole, allowed } = useAuth();
  const canInput = hasRole('SA', 'Admin', 'Guru', 'Staff');
  const bolehBaru = allowed('absensi', 'create'); // Admin hanya mengubah yang sudah diisi
  const [tab, setTab] = useState<'input' | 'riwayat'>(canInput ? 'input' : 'riwayat');
  // pertemuan yang dibuka tersimpan di alamat halaman, jadi tombol kembali browser menuju daftar kelas
  const [sp, setSp] = useSearchParams();
  const jadwal = sp.get('jadwal') ?? '', tanggal = sp.get('tanggal') ?? '';
  return (
    <section className="stack">
      <div className="tabs" role="tablist">
        {canInput && <button role="tab" aria-selected={tab === 'input'} className={tab === 'input' ? 'active' : ''} onClick={() => setTab('input')}>Isi absensi</button>}
        <button role="tab" aria-selected={tab === 'riwayat'} className={tab === 'riwayat' ? 'active' : ''} onClick={async () => { if (await bolehTinggal()) setTab('riwayat'); }}>Riwayat</button>
      </div>
      {tab === 'riwayat' ? <History /> : jadwal && tanggal ? <Roster key={jadwal + tanggal} jadwalId={jadwal} tanggal={tanggal} bolehBaru={bolehBaru} />
        : <DaftarKelas bolehBaru={bolehBaru} onBuka={(j, t) => setSp({ jadwal: j, tanggal: t })} />}
    </section>
  );
}
