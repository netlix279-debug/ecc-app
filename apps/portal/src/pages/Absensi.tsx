import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { tanggalPanjang, tgl, tglJam, useRealtime } from '@ecc/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { BarisKelas, type Kelas } from '../components/BerandaPeran';
import Kosong, { BarisKosong } from '../components/Kosong';
import LaporanAbsensi from '../components/LaporanAbsensi';
import Loading from '../components/Loading';
import PilihTanggal, { hariIni } from '../components/PilihTanggal';
import { ui } from '../components/Ui';
import { bolehTinggal, useJagaIsian } from '../jaga';
import { Pager, SearchBox, usePaged } from '../paging';

/** `baru` = terdaftar setelah tanggal pertemuan. `kelas_lain` = jam kelas lain di level ini tempat ia sudah diabsen pada tanggal yang sama. */
interface R { siswa_id: string; nama: string; no_induk: string; status: string | null; catatan: string | null; baru: boolean; kelas_lain: string | null; /** sisa pertemuan paketnya, khusus kelas privat */ sisa_privat: number | null }
interface Daftar {
  items: R[];
  /** pengisi terakhir */
  diisi: { oleh: string; pada: string } | null;
  kelas: { program: string; level: string; ruang: string; jam_mulai: string; jam_selesai: string };
  /** null = tanggalnya bukan pertemuan kelas ini */
  pertemuan: { status: 'diganti' | 'ditiadakan' | null; pengganti: string | null; guru: string; libur: boolean } | null;
}
const STATUSES = [['hadir', 'Hadir'], ['izin', 'Izin'], ['sakit', 'Sakit'], ['alpa', 'Alpa']] as const;
const BANYAK = 8;

/** Satu pertemuan. Bila belum pernah diisi, semua siswa langsung "hadir", jadi pengisi cukup mengubah yang tidak hadir. */
function Roster({ jadwalId, tanggal, bolehBaru }: { jadwalId: string; tanggal: string; bolehBaru: boolean }) {
  const pindah = useNavigate();
  const { state } = useLocation();
  const dari = (state as { dari?: string } | null)?.dari ?? tanggal; // tanggal di daftar kelas sebelum absensi ini dibuka
  const daftar = dari === hariIni() ? '/absensi' : `/absensi?tanggal=${dari}`;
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

  const semua = d?.items ?? [];
  const items = semua.filter((r) => !r.kelas_lain), lain = semua.filter((r) => r.kelas_lain);
  const m = d?.pertemuan;
  const baruDiisi = items.every((r) => !r.status);
  const otomatis = bolehBaru && baruDiisi && !!m;
  const semuaBaru = items.every((r) => r.baru); // data siswa baru dimasukkan setelah kelasnya berjalan
  const awal = (r: R) => r.status ?? (otomatis && (!r.baru || semuaBaru) ? 'hadir' : '');
  const nilai = (r: R) => isi[r.siswa_id] ?? awal(r);
  const diubah = items.filter((r) => nilai(r) !== awal(r));
  const simpanan = items.filter((r) => nilai(r) && nilai(r) !== r.status);
  const kosong = items.filter((r) => !nilai(r));
  const rekap = STATUSES.map(([k, label]) => [items.filter((r) => nilai(r) === k).length, label.toLowerCase()] as const).filter(([n]) => n).map(([n, l]) => `${n} ${l}`).join(', ');
  useJagaIsian(!selesai && diubah.length ? `Absensi ${diubah.length} siswa` : '');
  useEffect(() => { if (selesai) pindah(daftar, { replace: true }); }, [selesai]);

  async function save() {
    setError(''); setBusy(true);
    try {
      await api('/akademik/absensi', { method: 'PUT', body: JSON.stringify({ jadwal_id: jadwalId, tanggal,
        rows: simpanan.map((r) => ({ siswa_id: r.siswa_id, status: nilai(r), catatan: r.catatan, ...(isi[r.siswa_id] ? {} : { bawaan: true }) })) }) });
      ui.toast(`Absensi ${d!.kelas.level} ${tgl(tanggal)} tersimpan: ${rekap}.`);
      setSelesai(true);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  const kembali = <button type="button" onClick={() => pindah(daftar)}><ArrowLeft size={16} aria-hidden /> Daftar kelas</button>;
  if (!d) return <div className="panel stack"><div>{kembali}</div>{error ? <p className="error" role="alert">{error}</p> : <Loading />}</div>;
  const halangan = !m ? 'Tidak ada pertemuan kelas ini pada tanggal tersebut. Pilih tanggal lain yang sesuai hari jadwalnya.'
    : m.status === 'ditiadakan' ? 'Pertemuan ini ditiadakan, jadi tidak ada absensi.'
    : tanggal > hariIni() ? 'Pertemuan ini belum berlangsung, jadi absensinya belum bisa diisi.'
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
        ? <Kosong judul={lain.length ? 'Semua siswa sudah diabsen di kelas lain pada tanggal ini' : 'Belum ada siswa di kelas ini'}>Siswa masuk ke kelas setelah jadwalnya dipilih di data siswa atau saat pendaftaran disetujui.</Kosong> : (
        <>
          {m?.libur && <p className="peringatan" style={{ margin: 0 }}>Tanggal ini libur di kalender. Isi hanya bila kelasnya tetap berjalan.</p>}
          {otomatis && <p className="notice">{kosong.length ? 'Siswa' : 'Semua siswa'} sudah ditandai hadir. Ubah yang tidak hadir saja, lalu simpan.</p>}
          {d.diisi && <p className="muted" style={{ margin: 0 }}>Terakhir disimpan oleh {d.diisi.oleh}, {tglJam(d.diisi.pada)}. Menyimpan lagi mengubah absensi yang sama, tidak menambah yang baru.</p>}
          {(items.length > 12 || kosong.length > 0) && (
            <div className="toolbar">
              {items.length > 12 && <SearchBox value={q} onChange={setQ} placeholder="Cari siswa…" />}
              {bolehBaru && kosong.length > 0 && <button type="button" onClick={() => setIsi((x) => ({ ...x, ...Object.fromEntries(kosong.map((r) => [r.siswa_id, 'hadir'])) }))}>Tandai hadir {kosong.length} siswa yang kosong</button>}
            </div>
          )}
          <ul className="absen">
            {tampil.map((r) => (
              <li key={r.siswa_id}>
                <div><strong>{r.nama}</strong><small className="muted">{r.no_induk}{r.baru && ', terdaftar setelah tanggal ini'}{typeof r.sisa_privat === 'number' && `, sisa ${r.sisa_privat} pertemuan`}</small></div>
                <div className="radios" role="radiogroup" aria-label={`Kehadiran ${r.nama}`}>
                  {STATUSES.map(([k, label]) => <label key={k}><input type="radio" name={r.siswa_id} value={k} disabled={!bolehBaru && !r.status} checked={nilai(r) === k} onChange={() => setIsi((x) => ({ ...x, [r.siswa_id]: k }))} /><span>{label}</span></label>)}
                </div>
              </li>
            ))}
            {tampil.length === 0 && <li className="muted">Tidak ada siswa yang cocok.</li>}
          </ul>
          {lain.length > 0 && <p className="muted" style={{ margin: 0 }}>Sudah diabsen di kelas lain pada tanggal ini: {lain.map((r) => `${r.nama} (jam ${r.kelas_lain})`).join(', ')}.</p>}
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

/** Pilih tanggal, lalu kelas pada hari itu. Di bawahnya pertemuan 14 hari terakhir yang belum diisi. */
function DaftarKelas({ tanggal, onTanggal, bolehBaru }: { tanggal: string; onTanggal: (v: string) => void; bolehBaru: boolean }) {
  const { cakupan } = useAuth();
  const [d, setD] = useState<{ kelas: Kelas[]; belum: Kelas[]; libur: string | null } | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [semua, setSemua] = useState(false);
  const [tick, setTick] = useState(0);
  useRealtime(['absensi', 'pertemuan', 'kalender', 'cuti'], () => setTick((t) => t + 1));
  useEffect(() => {
    let batal = false;
    setError('');
    api<{ kelas: Kelas[]; belum: Kelas[]; libur: string | null }>(`/akademik/absensi/pertemuan?tanggal=${tanggal}`).then((x) => { if (!batal) setD(x); }).catch((e) => { if (!batal) setError(e.message); });
    return () => { batal = true; };
  }, [tanggal, tick]);
  const staf = cakupan('absensi', 'read') !== 'kelas';
  const cocok = (k: Kelas) => `${k.program} ${k.level} ${k.guru} ${k.ruang}`.toLowerCase().includes(q.trim().toLowerCase());
  const kelas = d?.kelas.filter(cocok) ?? [], belum = d?.belum.filter(cocok) ?? [];
  const kosong = q.trim() ? 'Tidak ada kelas yang cocok.' : null;
  return (
    <>
      <PilihTanggal value={tanggal} onChange={onTanggal} />
      {error ? <p className="error" role="alert">{error}</p> : !d ? <Loading /> : (
        <>
          {d.kelas.length + d.belum.length > BANYAK && <div className="toolbar"><SearchBox value={q} onChange={setQ} placeholder="Cari program, level, atau guru…" /></div>}
          <section className="panel stack">
            <h2 style={{ margin: 0 }}>{tanggal === hariIni() ? 'Kelas hari ini' : `Kelas ${tanggalPanjang(tanggal)}`}</h2>
            {d.libur && <p className="peringatan" style={{ margin: 0 }}>Tanggal ini libur: {d.libur}. Isi absensi hanya bila kelasnya tetap berjalan.</p>}
            {kelas.length === 0 ? <p className="muted" style={{ margin: 0 }}>{kosong ?? 'Tidak ada kelas pada tanggal ini.'}</p>
              : <ul className="kelas-list">{kelas.map((k) => <BarisKelas key={k.jadwal_id} k={k} guru={staf} bolehIsi={bolehBaru} dari={tanggal} />)}</ul>}
          </section>
          <section className="panel stack">
            <h2 style={{ margin: 0 }}>Belum diisi{belum.length > 0 && ` (${belum.length})`}</h2>
            {belum.length === 0 ? <p className="muted" style={{ margin: 0 }}>{kosong ?? 'Semua absensi 14 hari terakhir sudah diisi.'}</p>
              : <ul className="kelas-list">{(semua ? belum : belum.slice(0, BANYAK)).map((k) => <BarisKelas key={k.jadwal_id + k.tanggal} k={k} denganTanggal guru={staf} bolehIsi={bolehBaru} dari={tanggal} />)}</ul>}
            {belum.length > BANYAK && !semua && <div><button onClick={() => setSemua(true)}>Tampilkan semua ({belum.length})</button></div>}
            {belum.length > 0 && <small className="muted">Pertemuan 14 hari terakhir.</small>}
          </section>
        </>
      )}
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
  const { allowed } = useAuth();
  const canInput = allowed('absensi', 'update');
  const bolehBaru = allowed('absensi', 'create');
  const [tab, setTab] = useState<'input' | 'laporan' | 'riwayat'>(canInput ? 'input' : 'laporan');
  // pertemuan yang dibuka tersimpan di alamat halaman, jadi tombol kembali browser menuju daftar kelas
  const [sp, setSp] = useSearchParams();
  const jadwal = sp.get('jadwal') ?? '', tanggal = sp.get('tanggal') ?? '';
  return (
    <section className="stack">
      <div className="tabs" role="tablist">
        {canInput && <button role="tab" aria-selected={tab === 'input'} className={tab === 'input' ? 'active' : ''} onClick={() => setTab('input')}>Isi absensi</button>}
        <button role="tab" aria-selected={tab === 'laporan'} className={tab === 'laporan' ? 'active' : ''} onClick={async () => { if (await bolehTinggal()) setTab('laporan'); }}>Laporan harian</button>
        <button role="tab" aria-selected={tab === 'riwayat'} className={tab === 'riwayat' ? 'active' : ''} onClick={async () => { if (await bolehTinggal()) setTab('riwayat'); }}>Riwayat</button>
      </div>
      {tab === 'riwayat' ? <History /> : tab === 'laporan' ? <LaporanAbsensi /> : jadwal && tanggal ? <Roster key={jadwal + tanggal} jadwalId={jadwal} tanggal={tanggal} bolehBaru={bolehBaru} />
        : <DaftarKelas tanggal={tanggal || hariIni()} onTanggal={(t) => setSp(t === hariIni() ? {} : { tanggal: t }, { replace: true })} bolehBaru={bolehBaru} />}
    </section>
  );
}
