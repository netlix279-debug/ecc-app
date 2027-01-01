import { Eye } from 'lucide-react';
import Aksi from '../components/Aksi';
import AdaPersetujuan from '../components/AdaPersetujuan';
import SetujuiSemua from '../components/SetujuiSemua';
import { Drawer, ui } from '../components/Ui';
import { useEffect, useState } from 'react';
import { tglJam as tgl } from '@ecc/ui';
import { BarisKosong } from '../components/Kosong';
import { api } from '../api';
import { useAuth } from '../auth';
import Field from '../components/Field';
import { useForm } from '../form';
import { Pager, SearchBox, usePaged } from '../paging';
import { useLookups } from './Lookups';

type Jenis = 'umum' | 'tagihan';
interface Row { id: string; jenis: Jenis; judul: string; kanal: string[]; status: string; created_at: string; sent_at: string | null; jumlah_siswa: number | null; created_by: string; pembuat: string | null }
interface Extra { me: string; canCreate: { umum: boolean; tagihan: boolean }; canDecide: boolean }
interface Det extends Row { /** boleh diputuskan pengguna ini */ boleh: boolean; isi: string; reason: string | null; target: { tipe: string; promosi?: boolean }; /** null = jumlah siswa bukan untuk peran ini */ ringkasan: { terkirim: number; gagal: number } | null }
interface Pn { id: string; nama: string; no_induk: string; kanal: string; untuk: string; status: string; error: string | null }
const STATUS: Record<string, [string, string]> = { pending: ['Menunggu', 'pending'], terkirim: ['Terkirim', 'approved'], rejected: ['Ditolak', 'rejected'], cancelled: ['Dibatalkan', 'cancelled'] };
const KANAL: Record<string, string> = { inapp: 'Di aplikasi' };

function Detail({ id, x, onChanged }: { id: string; x: Extra; onChanged: () => void }) {
  const [d, setD] = useState<Det | null>(null);
  const [msg, setMsg] = useState('');
  const fm = useForm();
  const [busy, setBusy] = useState(false);
  const pn = usePaged<Pn>(`/pesan/${id}/penerima`);
  const load = () => api<Det>(`/pesan/${id}`).then(setD);
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);
  const run = async (fn: () => Promise<unknown>, ok: string) => { fm.clear(); setBusy(true); try { await fn(); setMsg(ok); await load(); pn.reload(); onChanged(); } catch (e) { fm.setError((e as Error).message); } finally { setBusy(false); } };
  const putuskan = (body: object, ok: string) => run(() => api(`/pesan/${id}/decide`, { method: 'POST', body: JSON.stringify(body) }), ok);
  const setujui = async () => { if (await ui.confirm({ title: 'Setujui dan kirim pesan ini?', message: 'Pesan langsung masuk ke kotak masuk siswa dan tidak bisa ditarik kembali.', confirmLabel: 'Setujui & kirim' })) putuskan({ decision: 'approve' }, 'Pesan disetujui dan dikirim.'); };
  const tolak = async () => { const reason = await ui.ask({ title: 'Tolak pesan ini?', label: 'Alasan penolakan', required: true, confirmLabel: 'Tolak', danger: true }); if (reason) putuskan({ decision: 'reject', reason }, 'Pesan ditolak.'); };
  const batalkan = async () => { if (await ui.confirm({ title: 'Batalkan pengajuan ini?', message: 'Pesan tidak akan dikirim.', confirmLabel: 'Batalkan pengajuan', danger: true })) run(() => api(`/pesan/${id}/cancel`, { method: 'POST' }), 'Pengajuan dibatalkan.'); };
  if (!d) return <div className="panel"><p className="muted">Memuat…</p></div>;
  const [label, cls] = STATUS[d.status] ?? [d.status, ''];
  return (
    <div className="panel stack">
      <div className="toolbar"><h3 style={{ margin: 0 }}>{d.judul} <span className={'status ' + cls}>{label}</span></h3></div>
      {msg && <p className="notice" role="status">{msg}</p>}
      <p className="muted" style={{ margin: 0 }}>Dibuat oleh {d.pembuat ?? '-'} · {tgl(d.created_at)} · Kanal: {d.kanal.map((k) => KANAL[k]).join(', ')}</p>
      {d.target.promosi && <p className="notice">Pesan promosi: hanya ke siswa yang setuju info promo.</p>}
      <pre className="pre">{d.isi}</pre>
      {d.reason && <p className="error">Alasan penolakan: {d.reason}</p>}
      {d.status === 'terkirim' && !d.ringkasan && <p>Terkirim pada {tgl(d.sent_at)}.</p>}
      {d.status === 'terkirim' && d.ringkasan && <p>Terkirim ke {d.jumlah_siswa} siswa pada {tgl(d.sent_at)}: <strong>{d.ringkasan.terkirim}</strong> berhasil, <strong>{d.ringkasan.gagal}</strong> gagal.</p>}
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      {d.status === 'pending' && (
        <div className="stack">
          {d.boleh && (
            <div className="actions">
              <button className="primary" disabled={busy} onClick={setujui}>Setujui &amp; kirim</button>
              <button className="danger" disabled={busy} onClick={tolak}>Tolak</button>
            </div>
          )}
          {d.created_by === x.me && <div><button disabled={busy} onClick={batalkan}>Batalkan pengajuan</button></div>}
        </div>
      )}
      {d.status === 'terkirim' && (
        <>
          <SearchBox value={pn.q} onChange={pn.setQ} placeholder="Cari penerima…" />
          <table>
            <thead><tr><th>Siswa</th><th>Kanal</th><th>Untuk</th><th>Status</th><th>Keterangan</th></tr></thead>
            <tbody>
              {pn.items.length === 0 && <tr><td colSpan={5} className="muted">Tidak ada data.</td></tr>}
              {pn.items.map((p) => <tr key={p.id}><td>{p.nama}</td><td>{KANAL[p.kanal]}</td><td>{p.untuk === 'wali' ? 'Wali' : 'Siswa'}</td><td><span className={'status ' + (p.status === 'terkirim' ? 'approved' : 'rejected')}>{p.status === 'terkirim' ? 'Terkirim' : 'Gagal'}</span></td><td>{p.error ?? '-'}</td></tr>)}
            </tbody>
          </table>
          <Pager data={pn.data} onPage={pn.setPage} />
        </>
      )}
    </div>
  );
}

function Create({ jenis, onDone, onClose }: { jenis: Jenis; onDone: (m: string) => void; onClose: () => void }) {
  const lk = useLookups();
  const semua = useAuth().cakupan('siswa', 'read') === 'all' ? 'Semua siswa aktif' : 'Semua siswa yang Anda pegang';
  const fm = useForm();
  const [f, setF] = useState({ judul: '', isi: '', tipe: 'semua', program_id: '', level_id: '', lewat: false, promosi: false });
  const kanal = ['inapp'];
  const [picked, setPicked] = useState<{ id: string; nama: string }[]>([]);
  const [cari, setCari] = useState('');
  const [hits, setHits] = useState<{ id: string; nama: string; no_induk: string }[]>([]);
  const [pv, setPv] = useState<{ jumlah: number | null; ada: boolean; contoh: { nama: string; total_sisa: number }[] } | null>(null);
  const body = () => ({ jenis, judul: f.judul, isi: f.isi, kanal, target: { tipe: f.tipe, program_id: f.program_id ? Number(f.program_id) : undefined, level_id: f.level_id || undefined, siswa_ids: f.tipe === 'siswa' ? picked.map((p) => p.id) : undefined, hanya_lewat_jatuh_tempo: f.lewat, promosi: f.promosi } });
  const search = (q: string) => { setCari(q); if (q.trim().length < 2) return setHits([]); api<{ items: typeof hits }>(`/siswa?q=${encodeURIComponent(q)}&pageSize=6&status=active`).then((d) => setHits(d.items)).catch(() => setHits([])); };
  // jumlah siswa per program atau level hanya untuk yang melihat ringkasan siswa
  const tahuJumlah = useAuth().allowed('dashboard_siswa', 'read');
  const sasaran = () => (f.tipe === 'siswa' ? picked.map((p) => p.nama).join(', ') : f.tipe === 'semua' ? semua.toLowerCase()
    : `semua siswa ${lk.programs.find((p) => String(p.value) === f.program_id)?.label ?? ''}${f.tipe === 'level' ? ` ${lk.levels.find((l) => l.value === f.level_id)?.label ?? ''}` : ''}`) + (jenis === 'tagihan' ? ' yang tagihannya belum lunas' : '');
  const set = (k: string) => (e: { target: { value: string } }) => { setF({ ...f, [k]: e.target.value }); setPv(null); };
  const hint = jenis === 'tagihan' ? '{nama} {total_tagihan} {rincian} {program}' : '{nama} {no_induk} {program}';
  return (
    <form className="panel stack" noValidate onSubmit={fm.submit(async () => {
      const r = await api<{ penerima: number | null }>('/pesan', { method: 'POST', body: JSON.stringify(body()) });
      onDone(`Diajukan untuk disetujui. ${r.penerima === null ? 'Pesan terkirim' : `${r.penerima} siswa akan menerimanya`} setelah disetujui.`);
    })}>
      <h3 style={{ margin: 0 }}>{jenis === 'tagihan' ? 'Buat pengingat tagihan' : 'Buat pesan'}</h3>
      {jenis === 'tagihan' && <p className="muted" style={{ margin: 0 }}>Hanya siswa yang masih punya tagihan belum lunas yang akan menerima.</p>}
      <Field label="Judul *" name="judul" error={fm.errors.judul}><input required maxLength={150} value={f.judul} onChange={set('judul')} /></Field>
      <Field label="Isi pesan *" name="isi" hint={`Penanda otomatis: ${hint}`} error={fm.errors.isi}><textarea required rows={5} maxLength={2000} value={f.isi} onChange={set('isi')} /></Field>
      <p className="muted" style={{ margin: 0 }}>Pesan dikirim ke kotak masuk siswa di aplikasi (menu Pesan). Pengiriman WhatsApp/email belum tersedia.</p>
      <div className="grid2">
        <Field label="Target *" name="tipe" error={fm.errors.target}><select value={f.tipe} onChange={set('tipe')}><option value="semua">{semua}</option><option value="program">Per program</option><option value="level">Per level</option><option value="siswa">Siswa tertentu</option></select></Field>
        {(f.tipe === 'program' || f.tipe === 'level') && <Field label="Program *" name="program_id"><select required value={f.program_id} onChange={(e) => { setF({ ...f, program_id: e.target.value, level_id: '' }); setPv(null); }}><option value="">Pilih program</option>{lk.programs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></Field>}
        {f.tipe === 'level' && <Field label="Level *" name="level_id"><select required value={f.level_id} onChange={set('level_id')}><option value="">Pilih level</option>{lk.levels.filter((l) => String(l.group) === f.program_id).map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></Field>}
      </div>
      {f.tipe === 'siswa' && (
        <div className="stack">
          <SearchBox value={cari} onChange={search} placeholder="Cari siswa (min. 2 huruf)…" />
          {hits.map((s) => <div key={s.id} className="actions"><span>{s.nama} <span className="muted">{s.no_induk}</span></span><button type="button" onClick={() => { if (!picked.some((p) => p.id === s.id)) setPicked([...picked, s]); setPv(null); }}>Tambah</button></div>)}
          <div className="chips">{picked.map((p) => <span className="chip" key={p.id}>{p.nama}<button type="button" aria-label={`Hapus ${p.nama}`} onClick={() => { setPicked(picked.filter((x) => x.id !== p.id)); setPv(null); }}>×</button></span>)}</div>
        </div>
      )}
      {jenis === 'umum' && <label className="check"><input type="checkbox" checked={f.promosi} onChange={(e) => { setF({ ...f, promosi: e.target.checked }); setPv(null); }} />Ini pesan promosi (hanya ke siswa yang setuju info promo)</label>}
      {jenis === 'tagihan' && <label className="check"><input type="checkbox" checked={f.lewat} onChange={(e) => { setF({ ...f, lewat: e.target.checked }); setPv(null); }} />Hanya tagihan yang sudah lewat jatuh tempo</label>}
      {pv && pv.jumlah === null && <p className="notice">{pv.ada ? `Penerima: ${sasaran()}.` : 'Tidak ada penerima pada target ini.'}</p>}
      {pv && pv.jumlah !== null && <p className="notice">{pv.jumlah} siswa akan menerima{pv.contoh.length ? `, mis. ${pv.contoh.map((c) => c.nama).join(', ')}` : ''}.</p>}
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions">
        <button type="button" disabled={fm.busy} onClick={async () => { try { setPv(await api('/pesan/preview', { method: 'POST', body: JSON.stringify(body()) })); fm.clear(); } catch (e) { fm.fail(e); } }}>{tahuJumlah ? 'Lihat jumlah penerima' : 'Periksa penerima'}</button>
        <button className="primary" disabled={fm.busy}>Ajukan untuk disetujui</button><button type="button" onClick={onClose}>Batal</button>
      </div>
    </form>
  );
}

/** `menunggu` = isi tab di halaman Persetujuan: hanya yang menunggu, dengan Setujui semua. */
export default function Pesan({ jenis, menunggu = false }: { jenis: Jenis; menunggu?: boolean }) {
  const [status, setStatus] = useState(menunggu ? 'pending' : '');
  const list = usePaged<Row, Extra>('/pesan', { jenis, ...(status ? { status } : {}) });
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState('');
  const x: Extra = list.data ?? { me: '', canCreate: { umum: false, tagihan: false }, canDecide: false };
  return (
    <div className="stack">
      {msg && <p className="notice" role="status">{msg}</p>}
      {list.error && <p className="error" role="alert">{list.error}</p>}
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari judul / isi…" />
        {!menunggu && <div className="actions">
          <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Semua status</option>{Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
          {x.canCreate[jenis] && <button className="primary" onClick={() => setCreating(true)}>{jenis === 'tagihan' ? 'Buat pengingat' : 'Buat pesan'}</button>}
        </div>}
      </div>
      {!menunggu && <AdaPersetujuan jenis={jenis === 'tagihan' ? 'pengingat' : 'pesan'} isi={jenis === 'tagihan' ? 'pengingat tagihan' : 'pesan'} />}
      {menunggu && x.canDecide && <SetujuiSemua key={jenis} dasar="/pesan" saringan={`?jenis=${jenis}`} benda={jenis === 'tagihan' ? 'pengingat' : 'pesan'} akibat="Langsung terkirim ke siswa dan tidak bisa ditarik kembali:" topik={['pesan']} versi={list.data} onSelesai={list.reload} />}
      {creating && <Create jenis={jenis} onClose={() => setCreating(false)} onDone={(m) => { setMsg(m); setCreating(false); list.reload(); }} />}
      {sel && <Drawer onClose={() => setSel(null)}><Detail key={sel} id={sel} x={x} onChanged={list.reload} /></Drawer>}
      <div className="panel">
        <table data-kartu="Judul,Dibuat,Status">
          <thead><tr><th>Judul</th><th>Pembuat</th><th>Kanal</th><th>Dibuat</th><th>Status</th><th className="kol-aksi">Aksi</th></tr></thead>
          <tbody>
            {list.items.length === 0 && (list.data ? <BarisKosong kolom={6} judul={menunggu && !list.q ? 'Tidak ada yang menunggu persetujuan' : list.q || status ? 'Tidak ada yang cocok' : jenis === 'tagihan' ? 'Belum ada pengingat' : 'Belum ada pesan'} {...(x.canCreate[jenis] && !list.q && !status ? { tombol: jenis === 'tagihan' ? 'Buat pengingat' : 'Buat pesan', onClick: () => setCreating(true) } : {})}>{jenis === 'tagihan' ? 'Pengingat dikirim ke siswa yang tagihannya belum lunas.' : 'Pesan masuk ke akun siswa di web setelah disetujui.'}</BarisKosong> : <tr><td colSpan={6} className="muted">Memuat…</td></tr>)}
            {list.items.map((p) => { const [l, c] = STATUS[p.status] ?? [p.status, '']; return (
              <tr key={p.id}><td>{p.judul}</td><td>{p.pembuat ?? '-'}</td><td>{p.kanal.map((k) => KANAL[k]).join(', ')}</td><td>{tgl(p.created_at)}</td><td><span className={'status ' + c}>{l}</span></td>
                <td><div className="actions"><Aksi ikon={Eye} label="Lihat" onClick={() => setSel(p.id)} /></div></td></tr>); })}
          </tbody>
        </table>
        <Pager data={list.data} onPage={list.setPage} />
      </div>
    </div>
  );
}
