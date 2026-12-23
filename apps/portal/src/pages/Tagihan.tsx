import { Eye, Printer } from 'lucide-react';
import Aksi from '../components/Aksi';
import { Drawer, ui } from '../components/Ui';
import { useEffect, useState } from 'react';
import { InputRupiah, ketTempo, printKwitansi, rupiah, selisihHari, tgl } from '@ecc/ui';
import { BarisKosong } from '../components/Kosong';
import { api, apiBlob } from '../api';
import ExportButton from '../components/ExportButton';
import Field from '../components/Field';
import { useForm } from '../form';
import { dariUrl, Pager, SearchBox, usePaged } from '../paging';

export const rp = rupiah;
export const STATUS_LABEL: Record<string, string> = { belum_bayar: 'Belum bayar', sebagian: 'Sebagian', lunas: 'Lunas', batal: 'Batal' };
const JENIS_LABEL: Record<string, string> = { course_fee: 'Biaya kursus', buku: 'Buku', ujian: 'Ujian / Try out', registrasi: 'Registrasi' };
const today = () => new Date().toISOString().slice(0, 10);

interface T { klaim_status?: string | null; klaim_alasan?: string | null; id: string; nomor: string; siswa_id: string; siswa_nama: string; no_induk: string; jenis: string; deskripsi: string; jumlah_kotor: number; diskon: number; diskon_alasan: string | null; jumlah: number; dibayar: number; sisa: number; status: string; jatuh_tempo: string; periode_bulan: number | null; batal_alasan: string | null }
interface Extra { total_sisa: number; canWrite: boolean; isAdmin: boolean }
interface Detail extends T { pembayaran: { id: string; jumlah: number; metode: string; tanggal: string; catatan: string | null; dicatat_oleh: string | null }[] }
interface Klaim { id: string; tagihan_id: string; jumlah: number; metode: string; tanggal: string; catatan: string | null; bukti_nama: string; bukti_tipe: string; status: 'pending' | 'disetujui' | 'ditolak'; alasan_tolak: string | null; created_at: string; nomor?: string; siswa_nama?: string; no_induk?: string; deskripsi?: string; sisa?: number }
const KLAIM_LABEL: Record<string, string> = { pending: 'Menunggu verifikasi', disetujui: 'Disetujui', ditolak: 'Ditolak' };
interface SiswaHit { id: string; nama: string; no_induk: string }

/** Hijau = lunas, kuning = menunggu dibayar, merah = lewat jatuh tempo, abu-abu = batal. */
const StatusBadge = ({ t }: { t: { status: string; jatuh_tempo: string } }) => {
  const telat = (t.status === 'belum_bayar' || t.status === 'sebagian') && selisihHari(t.jatuh_tempo) < 0;
  return <span className={'status ' + (t.status === 'lunas' ? 'approved' : t.status === 'batal' ? 'cancelled' : telat ? 'rejected' : 'pending')}>{telat ? (t.status === 'sebagian' ? 'Terlambat, dibayar sebagian' : 'Terlambat') : STATUS_LABEL[t.status] ?? t.status}</span>;
};
/** Keterangan jatuh tempo hanya untuk yang belum lunas. */
const Tempo = ({ t }: { t: { status: string; jatuh_tempo: string } }) => {
  const ket = t.status === 'belum_bayar' || t.status === 'sebagian' ? ketTempo(t.jatuh_tempo) : '';
  return <>{tgl(t.jatuh_tempo)}{ket && <><br /><small className={selisihHari(t.jatuh_tempo) < 0 ? 'error' : 'muted'}>{ket}</small></>}</>;
};

/** Menampilkan bukti bayar (gambar atau PDF) lewat permintaan ber-token, lalu dilepas dari memori saat ditutup. */
function BuktiBayar({ id }: { id: string }) {
  const [url, setUrl] = useState(''); const [type, setType] = useState(''); const [err, setErr] = useState(false);
  useEffect(() => {
    let u = '';
    apiBlob(`/keuangan/klaim/${id}/bukti`).then((b) => { u = URL.createObjectURL(b); setUrl(u); setType(b.type); }).catch(() => setErr(true));
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [id]);
  if (err) return <p className="error">Bukti tidak dapat dimuat.</p>;
  if (!url) return <p className="muted">Memuat bukti…</p>;
  return type === 'application/pdf' ? <a href={url} target="_blank" rel="noreferrer">Buka bukti (PDF)</a> : <img className="bukti" src={url} alt="Bukti pembayaran siswa" />;
}

/** Antrean bukti bayar dari siswa: lihat bukti, lalu setujui (menjadi pembayaran) atau tolak dengan alasan. */
function KlaimQueue({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<Klaim[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<{ items: Klaim[] }>('/keuangan/klaim?pageSize=50').then((d) => setRows(d.items)).catch(() => setRows([]));
  useEffect(() => { load(); }, []);
  if (!rows || rows.length === 0) return null;
  const decide = async (k: Klaim, decision: 'approve' | 'reject') => {
    let alasan: string | undefined;
    if (decision === 'reject') {
      const a = await ui.ask({ title: 'Tolak bukti bayar', message: 'Siswa akan melihat alasan ini dan bisa mengajukan ulang.', label: 'Alasan penolakan', required: true, confirmLabel: 'Tolak', danger: true });
      if (!a) return; alasan = a;
    } else if (!(await ui.confirm({ title: 'Setujui bukti bayar?', message: `Pembayaran ${rp(k.jumlah)} untuk ${k.nomor} akan dicatat.`, confirmLabel: 'Setujui' }))) return;
    setBusy(true);
    try { await api(`/keuangan/klaim/${k.id}/decide`, { method: 'POST', body: JSON.stringify({ decision, alasan }) }); ui.toast(decision === 'approve' ? 'Pembayaran dicatat.' : 'Bukti bayar ditolak.'); setOpen(null); await load(); onChanged(); }
    catch (e) { ui.toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="panel stack">
      <h3 style={{ margin: 0 }}>Bukti bayar menunggu verifikasi <span className="badge">{rows.length}</span></h3>
      {rows.map((k) => (
        <div key={k.id} className="klaim-row">
          <div className="toolbar">
            <span><strong>{k.siswa_nama}</strong> <span className="muted">{k.no_induk} · {k.nomor} · {k.deskripsi}</span><br />
              {rp(k.jumlah)} lewat {k.metode} pada {tgl(k.tanggal)} <span className="muted">(sisa tagihan {rp(k.sisa ?? 0)})</span>{k.catatan && <><br /><span className="muted">Catatan: {k.catatan}</span></>}</span>
            <div className="actions"><button onClick={() => setOpen(open === k.id ? null : k.id)}>{open === k.id ? 'Sembunyikan bukti' : 'Lihat bukti'}</button>
              <button className="primary" disabled={busy} onClick={() => decide(k, 'approve')}>Setujui</button><button className="danger" disabled={busy} onClick={() => decide(k, 'reject')}>Tolak</button></div>
          </div>
          {open === k.id && <BuktiBayar id={k.id} />}
        </div>
      ))}
    </div>
  );
}

function DetailPanel({ id, canWrite, isAdmin, onChanged, onClose }: { id: string; canWrite: boolean; isAdmin: boolean; onChanged: () => void; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [tick, setTick] = useState(0);
  const [msg, setMsg] = useState('');
  const pay = useForm(), disk = useForm(), cancel = useForm();
  const [p, setP] = useState({ jumlah: '', metode: '', tanggal: today(), catatan: '' });
  const [dk, setDk] = useState({ diskon: '', alasan: '' });
  const [alasan, setAlasan] = useState('');
  const [klaims, setKlaims] = useState<Klaim[]>([]);
  useEffect(() => { api<Klaim[]>(`/keuangan/tagihan/${id}/klaim`).then(setKlaims).catch(() => setKlaims([])); }, [id, tick]);
  useEffect(() => { api<Detail>(`/keuangan/tagihan/${id}`).then((x) => { setD(x); setDk({ diskon: String(x.diskon || ''), alasan: x.diskon_alasan ?? '' }); }); }, [id, tick]);
  const done = (m: string) => { setMsg(m); setTick((t) => t + 1); onChanged(); };
  if (!d) return <div className="panel"><p className="muted">Memuat…</p></div>;
  const paket = (d.periode_bulan ?? 1) > 1;
  const aktif = d.status !== 'batal';
  return (
    <div className="panel stack">
      <div className="toolbar"><h3 style={{ margin: 0 }}>{d.nomor} <StatusBadge t={d} /></h3><button onClick={onClose}>Tutup</button></div>
      {msg && <p className="notice" role="status">{msg}</p>}
      <dl className="kv">
        <div><dt>Siswa</dt><dd>{d.siswa_nama} <span className="muted">{d.no_induk}</span></dd></div>
        <div><dt>Keterangan</dt><dd>{d.deskripsi}</dd></div>
        <div><dt>Nilai tagihan</dt><dd>{rp(d.jumlah_kotor)}</dd></div>
        <div><dt>Diskon</dt><dd>{d.diskon ? `${rp(d.diskon)} (${d.diskon_alasan})` : '-'}</dd></div>
        <div><dt>Total ditagih</dt><dd><strong>{rp(d.jumlah)}</strong></dd></div>
        <div><dt>Dibayar / sisa</dt><dd>{rp(d.dibayar)} / <strong>{rp(d.sisa)}</strong></dd></div>
        <div><dt>Jatuh tempo</dt><dd><Tempo t={d} /></dd></div>
        {d.batal_alasan && <div><dt>Alasan batal</dt><dd>{d.batal_alasan}</dd></div>}
      </dl>
      <h4 style={{ margin: 0 }}>Riwayat pembayaran</h4>
      <table>
        <thead><tr><th>Tanggal</th><th>Jumlah</th><th>Metode</th><th>Catatan</th><th>Dicatat oleh</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>
          {d.pembayaran.length === 0 && <tr><td colSpan={6} className="muted">Belum ada pembayaran.</td></tr>}
          {d.pembayaran.map((x, i) => <tr key={x.id}><td>{tgl(x.tanggal)}</td><td>{rp(x.jumlah)}</td><td>{x.metode}</td><td>{x.catatan ?? '-'}</td><td>{x.dicatat_oleh ?? '-'}</td>
            <td><div className="actions"><Aksi ikon={Printer} label="Cetak kwitansi" tanya={{ judul: 'Cetak kwitansi?', isi: <strong>{rp(x.jumlah)}, {tgl(x.tanggal)}, {x.metode}</strong> }} onClick={() => { try { const sisaSetelah = d.jumlah - d.pembayaran.slice(0, i + 1).reduce((a, b) => a + b.jumlah, 0); printKwitansi({ nomorTagihan: d.nomor, urut: i + 1, siswa: d.siswa_nama, noInduk: d.no_induk, deskripsi: d.deskripsi, tanggal: x.tanggal, jumlah: x.jumlah, metode: x.metode, dicatatOleh: x.dicatat_oleh, totalTagihan: d.jumlah, sisa: sisaSetelah }); } catch (e) { ui.toast((e as Error).message, 'error'); } }} /></div></td></tr>)}
        </tbody>
      </table>
      {klaims.length > 0 && (<>
        <h4 style={{ margin: 0 }}>Bukti bayar dari siswa</h4>
        <ul className="plain">{klaims.map((k) => <li key={k.id}><span className={'status ' + (k.status === 'disetujui' ? 'approved' : k.status === 'ditolak' ? 'rejected' : 'pending')}>{KLAIM_LABEL[k.status]}</span> {rp(k.jumlah)} · {k.metode} · {tgl(k.tanggal)}{k.alasan_tolak && <span className="muted"> — {k.alasan_tolak}</span>}</li>)}</ul>
      </>)}
      {canWrite && aktif && d.sisa > 0 && (
        <form className="stack" noValidate onSubmit={pay.submit(async () => {
          if (!(await ui.confirm({ title: 'Catat pembayaran ini?', message: <strong>{rp(Number(p.jumlah))} dari {d.siswa_nama} untuk {d.nomor}</strong>, confirmLabel: 'Catat pembayaran' }))) return;
          await api(`/keuangan/tagihan/${id}/pembayaran`, { method: 'POST', body: JSON.stringify({ jumlah: Number(p.jumlah), metode: p.metode || undefined, tanggal: p.tanggal, catatan: p.catatan }) });
          setP({ jumlah: '', metode: '', tanggal: today(), catatan: '' }); done('Pembayaran dicatat.');
        })}>
          <h4 style={{ margin: 0 }}>Catat pembayaran</h4>
          <div className="grid2">
            <Field label="Jumlah (Rp) *" name="jumlah" hint={`Sisa ${rp(d.sisa)}`} error={pay.errors.jumlah}><InputRupiah min={1} required value={p.jumlah} onChange={(jumlah) => setP({ ...p, jumlah })} /></Field>
            <Field label="Metode *" name="metode" error={pay.errors.metode}><select required value={p.metode} onChange={(e) => setP({ ...p, metode: e.target.value })}><option value="">Pilih</option><option value="transfer">Transfer</option><option value="qris">QRIS</option><option value="tunai">Tunai</option></select></Field>
            <Field label="Tanggal" name="tanggal" error={pay.errors.tanggal}><input type="date" value={p.tanggal} onChange={(e) => setP({ ...p, tanggal: e.target.value })} /></Field>
            <Field label="Catatan" name="catatan" error={pay.errors.catatan}><input value={p.catatan} onChange={(e) => setP({ ...p, catatan: e.target.value })} /></Field>
          </div>
          {pay.error && <p className="error" role="alert">{pay.error}</p>}
          <div><button className="primary" disabled={pay.busy}>Simpan pembayaran</button> <button type="button" onClick={() => setP({ ...p, jumlah: String(d.sisa) })}>Isi sisa tagihan</button></div>
        </form>
      )}
      {isAdmin && aktif && paket && d.diskon === 0 && <p className="muted">Harga paket sudah termasuk diskon, jadi tidak ada diskon manual.</p>}
      {isAdmin && aktif && (!paket || d.diskon > 0) && (
        <form className="stack" noValidate onSubmit={disk.submit(async () => {
          await api(`/keuangan/tagihan/${id}/diskon`, { method: 'POST', body: JSON.stringify({ diskon: Number(dk.diskon || 0), alasan: dk.alasan }) }); done('Diskon disimpan.');
        })}>
          <h4 style={{ margin: 0 }}>Diskon / beasiswa</h4>
          <div className="grid2">
            <Field label="Nominal diskon (Rp)" name="diskon" error={disk.errors.diskon}><InputRupiah value={dk.diskon} onChange={(diskon) => setDk({ ...dk, diskon })} /></Field>
            <Field label="Alasan" name="alasan" error={disk.errors.alasan}><input value={dk.alasan} onChange={(e) => setDk({ ...dk, alasan: e.target.value })} placeholder="mis. Beasiswa prestasi" /></Field>
          </div>
          {disk.error && <p className="error" role="alert">{disk.error}</p>}
          <div><button disabled={disk.busy}>Simpan diskon</button></div>
        </form>
      )}
      {isAdmin && aktif && d.dibayar === 0 && (
        <form className="stack" noValidate onSubmit={cancel.submit(async () => {
          if (!(await ui.confirm({ title: 'Batalkan tagihan ini?', message: 'Tagihan yang dibatalkan tidak bisa dipakai lagi.', confirmLabel: 'Batalkan tagihan', danger: true }))) return;
          await api(`/keuangan/tagihan/${id}/batal`, { method: 'POST', body: JSON.stringify({ alasan }) }); done('Tagihan dibatalkan.');
        })}>
          <h4 style={{ margin: 0 }}>Batalkan tagihan</h4>
          <Field label="Alasan pembatalan *" name="alasan" error={cancel.errors.alasan}><input required value={alasan} onChange={(e) => setAlasan(e.target.value)} /></Field>
          {cancel.error && <p className="error" role="alert">{cancel.error}</p>}
          <div><button className="danger" disabled={cancel.busy}>Batalkan tagihan</button></div>
        </form>
      )}
    </div>
  );
}

function CreateForm({ onDone, onClose }: { onDone: (m: string) => void; onClose: () => void }) {
  const fm = useForm();
  const [cari, setCari] = useState('');
  const [hits, setHits] = useState<SiswaHit[]>([]);
  const [siswa, setSiswa] = useState<SiswaHit | null>(null);
  const [f, setF] = useState({ jenis: 'course_fee', enrollment_id: '', tipe: 'bulanan', periode: today().slice(0, 7), buku_id: '', qty: '1', ujian_id: '' });
  const [enr, setEnr] = useState<{ id: string; program: string; level: string; gratis: boolean }[]>([]);
  const [bukus, setBukus] = useState<{ id: string; judul: string; harga_jual: number; stok: number }[]>([]);
  const [ujians, setUjians] = useState<{ id: string; nama: string; biaya: number }[]>([]);
  useEffect(() => {
    api<{ items: typeof bukus }>('/master/buku?pageSize=500').then((d) => setBukus(d.items.filter((b: any) => b.status === 'approved'))).catch(() => {});
    api<{ items: typeof ujians }>('/akademik/ujian?pageSize=500').then((d) => setUjians(d.items.filter((u) => u.biaya > 0))).catch(() => {});
  }, []);
  useEffect(() => { if (siswa) api<{ items: typeof enr }>(`/keuangan/siswa/${siswa.id}/enrollment`).then((d) => { setEnr(d.items); setF((x) => ({ ...x, enrollment_id: d.items[0]?.id ?? '' })); }); }, [siswa]);
  const search = (q: string) => { setCari(q); if (q.trim().length < 2) return setHits([]); api<{ items: SiswaHit[] }>(`/siswa?q=${encodeURIComponent(q)}&pageSize=6&status=active`).then((d) => setHits(d.items)).catch(() => setHits([])); };
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="panel stack" noValidate onSubmit={fm.submit(async () => {
      if (!siswa) { fm.setErrors({ siswa_id: 'Pilih siswa terlebih dahulu' }); return; }
      const body = f.jenis === 'course_fee' ? { jenis: f.jenis, siswa_id: siswa.id, enrollment_id: f.enrollment_id, tipe: f.tipe, periode: f.periode }
        : f.jenis === 'buku' ? { jenis: f.jenis, siswa_id: siswa.id, buku_id: f.buku_id, qty: Number(f.qty) }
        : { jenis: f.jenis, siswa_id: siswa.id, ujian_id: f.ujian_id };
      await api('/keuangan/tagihan', { method: 'POST', body: JSON.stringify(body) });
      onDone('Tagihan dibuat.');
    })}>
      <h3 style={{ margin: 0 }}>Buat tagihan</h3>
      <Field label="Siswa *" name="siswa_id" error={fm.errors.siswa_id}>
        {siswa ? <input readOnly value={`${siswa.nama} (${siswa.no_induk})`} onClick={() => { setSiswa(null); setEnr([]); }} title="Klik untuk mengganti" /> : <input type="search" placeholder="Ketik nama/no. induk (min. 2 huruf)" value={cari} onChange={(e) => search(e.target.value)} />}
      </Field>
      {!siswa && hits.map((s) => <div key={s.id} className="actions"><span>{s.nama} <span className="muted">{s.no_induk}</span></span><button type="button" onClick={() => { setSiswa(s); setHits([]); setCari(''); }}>Pilih</button></div>)}
      <div className="grid2">
        <Field label="Jenis *" name="jenis"><select value={f.jenis} onChange={set('jenis')}><option value="course_fee">Biaya kursus</option><option value="buku">Buku</option><option value="ujian">Ujian / Try out</option></select></Field>
        {f.jenis === 'course_fee' && <>
          <Field label="Program *" name="enrollment_id" error={fm.errors.enrollment_id}><select required value={f.enrollment_id} onChange={set('enrollment_id')}><option value="">Pilih program</option>{enr.map((e) => <option key={e.id} value={e.id}>{e.program} - {e.level}{e.gratis ? ' (gratis)' : ''}</option>)}</select></Field>
          <Field label="Paket *" name="tipe" error={fm.errors.tipe}><select value={f.tipe} onChange={set('tipe')}><option value="bulanan">Bulanan</option><option value="paket4">Paket 4 bulan</option><option value="paket6">Paket 6 bulan</option></select></Field>
          <Field label="Mulai bulan *" name="periode" error={fm.errors.periode}><input type="month" required value={f.periode} onChange={set('periode')} /></Field>
        </>}
        {f.jenis === 'buku' && <>
          <Field label="Buku *" name="buku_id" error={fm.errors.buku_id}><select required value={f.buku_id} onChange={set('buku_id')}><option value="">Pilih buku</option>{bukus.map((b) => <option key={b.id} value={b.id}>{b.judul} - {rp(b.harga_jual)} (stok {b.stok})</option>)}</select></Field>
          <Field label="Jumlah *" name="qty" error={fm.errors.qty}><input type="number" min={1} required value={f.qty} onChange={set('qty')} /></Field>
        </>}
        {f.jenis === 'ujian' && <Field label="Ujian / try out *" name="ujian_id" hint="Siswa harus terdaftar sebagai peserta" error={fm.errors.ujian_id}><select required value={f.ujian_id} onChange={set('ujian_id')}><option value="">Pilih</option>{ujians.map((u) => <option key={u.id} value={u.id}>{u.nama} - {rp(u.biaya)}</option>)}</select></Field>}
      </div>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Buat tagihan</button><button type="button" onClick={onClose}>Batal</button></div>
    </form>
  );
}

export default function Tagihan() {
  const [status, setStatus] = useState(dariUrl('status'));
  const [jenis, setJenis] = useState('');
  const list = usePaged<T, Extra>('/keuangan/tagihan', { ...(status ? { status } : {}), ...(jenis ? { jenis } : {}) }, dariUrl('q'));
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState('');
  const gen = useForm();
  const [periode, setPeriode] = useState(new Date().toISOString().slice(0, 7));
  const [showGen, setShowGen] = useState(false);
  const canWrite = list.data?.canWrite ?? false;
  return (
    <div className="stack">
      {msg && <p className="notice" role="status">{msg}</p>}
      {list.error && <p className="error" role="alert">{list.error}</p>}
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari no. tagihan / siswa…" />
        <div className="actions">
          <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Semua status</option><option value="belum_lunas">Belum lunas</option><option value="belum_bayar">Belum bayar</option><option value="sebagian">Sebagian</option><option value="lunas">Lunas</option><option value="batal">Batal</option></select>
          <select aria-label="Filter jenis" value={jenis} onChange={(e) => setJenis(e.target.value)}><option value="">Semua jenis</option>{Object.entries(JENIS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <ExportButton<T> path="/keuangan/tagihan" params={{ ...(status ? { status } : {}), ...(jenis ? { jenis } : {}) }} q={list.q} filename="tagihan" columns={[
            ['No. tagihan', (r) => r.nomor], ['No. induk', (r) => r.no_induk], ['Siswa', (r) => r.siswa_nama], ['Jenis', (r) => JENIS_LABEL[r.jenis] ?? r.jenis], ['Keterangan', (r) => r.deskripsi],
            ['Nilai', (r) => r.jumlah_kotor], ['Diskon', (r) => r.diskon], ['Total', (r) => r.jumlah], ['Dibayar', (r) => r.dibayar], ['Sisa', (r) => r.sisa],
            ['Status', (r) => STATUS_LABEL[r.status] ?? r.status], ['Jatuh tempo', (r) => r.jatuh_tempo],
          ]} />
        </div>
      </div>
      <div className="toolbar">
        <span className="muted">Total belum terbayar (sesuai filter): <strong>{rp(list.data?.total_sisa ?? 0)}</strong></span>
        {canWrite && <div className="actions"><button className="primary" onClick={() => { setCreating(true); setShowGen(false); }}>Buat tagihan</button><button onClick={() => { setShowGen(!showGen); setCreating(false); }}>Buat tagihan bulanan</button></div>}
      </div>
      {showGen && (
        <form className="panel stack" noValidate onSubmit={gen.submit(async () => {
          if (!(await ui.confirm({ title: `Buat tagihan bulan ${periode} sekaligus?`, message: 'Tagihan dibuat untuk semua siswa aktif yang belum ditagih pada bulan itu.', confirmLabel: 'Buat tagihan' }))) return;
          const r = await api<{ dibuat: number; dilewati: number }>('/keuangan/tagihan/generate-bulanan', { method: 'POST', body: JSON.stringify({ periode }) });
          setMsg(`${r.dibuat} tagihan dibuat, ${r.dilewati} dilewati (sudah tertagih / tarif belum diatur).`); setShowGen(false); list.reload();
        })}>
          <h3 style={{ margin: 0 }}>Buat tagihan biaya kursus bulanan</h3>
          <p className="muted" style={{ margin: 0 }}>Untuk semua siswa aktif yang periodenya belum tertagih dan belum tercakup paket. Program gratis otomatis mendapat diskon penuh.</p>
          <Field label="Bulan *" name="periode" error={gen.errors.periode}><input type="month" required value={periode} onChange={(e) => setPeriode(e.target.value)} /></Field>
          {gen.error && <p className="error" role="alert">{gen.error}</p>}
          <div><button className="primary" disabled={gen.busy}>Buat tagihan</button></div>
        </form>
      )}
      {canWrite && <KlaimQueue onChanged={list.reload} />}
      {creating && <CreateForm onClose={() => setCreating(false)} onDone={(m) => { setMsg(m); setCreating(false); list.reload(); }} />}
      {sel && <Drawer onClose={() => setSel(null)}><DetailPanel id={sel} canWrite={canWrite} isAdmin={list.data?.isAdmin ?? false} onChanged={list.reload} onClose={() => setSel(null)} /></Drawer>}
      <div className="panel">
        <table data-kartu="Siswa,Sisa,Status">
          <thead><tr><th>No. tagihan</th><th>Siswa</th><th>Keterangan</th><th>Total</th><th>Sisa</th><th>Status</th><th>Jatuh tempo</th><th className="kol-aksi">Aksi</th></tr></thead>
          <tbody>
            {list.items.length === 0 && (list.data ? <BarisKosong kolom={8} judul={list.q || status || jenis ? 'Tidak ada yang cocok' : 'Belum ada tagihan'} {...(canWrite && !list.q && !status && !jenis ? { tombol: 'Buat tagihan', onClick: () => { setCreating(true); setShowGen(false); } } : {})}>{list.q || status || jenis ? 'Ubah kata pencarian atau saringannya.' : 'Tagihan pertama dibuat otomatis saat pendaftaran siswa disetujui.'}</BarisKosong> : <tr><td colSpan={8} className="muted">Memuat…</td></tr>)}
            {list.items.map((t) => (
              <tr key={t.id} className={t.status === 'batal' ? 'dim' : ''}>
                <td className="nw">{t.nomor}</td><td>{t.siswa_nama}</td><td>{t.deskripsi}</td><td className="nw">{rp(t.jumlah)}</td><td className="nw">{t.status === 'batal' ? '-' : rp(t.sisa)}</td>
                <td><StatusBadge t={t} />{t.klaim_status === 'pending' && <span className="status pending" title="Siswa mengunggah bukti bayar" style={{ marginLeft: 6 }}>Bukti masuk</span>}</td><td className="nw"><Tempo t={t} /></td>
                <td><div className="actions"><Aksi ikon={Eye} label="Lihat rincian" onClick={() => setSel(t.id)} /></div></td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pager data={list.data} onPage={list.setPage} />
      </div>
    </div>
  );
}
