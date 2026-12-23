import { Eye, ReceiptText } from 'lucide-react';
import { METODE_BAYAR, METODE_LABEL, type MetodeBayar } from '@ecc/shared';
import Aksi from '../components/Aksi';
import SetujuiSemua from '../components/SetujuiSemua';
import { Drawer, ui } from '../components/Ui';
import { useEffect, useRef, useState } from 'react';
import { bukaKwitansi, hariIniWib, InputRupiah, KartuBayaran, type DataKartu, ketTempo, PilihMetode, rupiah, selisihHari, tgl, useRealtime } from '@ecc/ui';
import { BarisKosong } from '../components/Kosong';
import { api, apiBlob } from '../api';
import ExportButton from '../components/ExportButton';
import Field from '../components/Field';
import { useForm } from '../form';
import { dariUrl, Pager, SearchBox, usePaged } from '../paging';

export const rp = rupiah;
export const STATUS_LABEL: Record<string, string> = { belum_bayar: 'Belum bayar', sebagian: 'Sebagian', lunas: 'Lunas', batal: 'Batal' };
const JENIS_LABEL: Record<string, string> = { course_fee: 'Biaya kursus', buku: 'Buku', ujian: 'Ujian / Try out', registrasi: 'Registrasi' };
const today = hariIniWib;
const metodeLabel = (m: string) => METODE_LABEL[m as MetodeBayar] ?? m;

interface T { klaim_status?: string | null; klaim_alasan?: string | null; id: string; nomor: string; siswa_id: string; siswa_nama: string; no_induk: string; jenis: string; deskripsi: string; jumlah_kotor: number; diskon: number; diskon_alasan: string | null; jumlah: number; dibayar: number; sisa: number; status: string; jatuh_tempo: string; periode_bulan: number | null; batal_alasan: string | null }
interface Extra { total_sisa: number; telat_n: number; telat_sisa: number; canWrite: boolean; isAdmin: boolean }
interface Bayar { id: string; nomor: string; jumlah: number; metode: string; tanggal: string; catatan: string | null; dicatat_oleh: string | null; sisa_setelah: number }
interface Detail extends T { tanggal_daftar: string; pembayaran: Bayar[] }
interface Kwitansi extends Bayar { siswa_nama: string; no_induk: string; deskripsi: string; total_tagihan: number }
interface Klaim { id: string; tagihan_id: string; jumlah: number; metode: string; tanggal: string; catatan: string | null; bukti_nama: string | null; status: 'pending' | 'disetujui' | 'ditolak'; alasan_tolak: string | null; created_at: string; nomor?: string; siswa_nama?: string; no_induk?: string; deskripsi?: string; sisa?: number }
const KLAIM_LABEL: Record<string, string> = { pending: 'Menunggu verifikasi', disetujui: 'Disetujui', ditolak: 'Ditolak' };
interface SiswaHit { id: string; nama: string; no_induk: string; /** Tanggal daftar, batas awal bulan tagihan. */ daftar?: string }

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

/** Antrean pembayaran yang dikabarkan siswa: lihat bukti bila ada, lalu setujui (menjadi pembayaran) atau tolak dengan alasan. */
function KlaimQueue({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<Klaim[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<{ items: Klaim[] }>('/keuangan/klaim?pageSize=50').then((d) => setRows(d.items)).catch(() => setRows([]));
  useEffect(() => { load(); }, []);
  useRealtime(['keuangan'], load);
  if (!rows || rows.length === 0) return null;
  const decide = async (k: Klaim, decision: 'approve' | 'reject') => {
    let alasan: string | undefined;
    if (decision === 'reject') {
      const a = await ui.ask({ title: 'Tolak pembayaran ini?', message: 'Siswa akan melihat alasan ini dan bisa mengajukan ulang.', label: 'Alasan penolakan', required: true, confirmLabel: 'Tolak', danger: true });
      if (!a) return; alasan = a;
    } else if (!(await ui.confirm({ title: k.bukti_nama ? 'Setujui pembayaran?' : 'Uangnya sudah diterima?', message: `${k.bukti_nama ? '' : 'Siswa tidak melampirkan bukti. Pastikan uangnya sudah masuk. '}${rp(k.jumlah)} (${metodeLabel(k.metode)}) dari ${k.siswa_nama} akan dicatat.`, confirmLabel: 'Setujui' }))) return;
    setBusy(true);
    try { await api(`/keuangan/klaim/${k.id}/decide`, { method: 'POST', body: JSON.stringify({ decision, alasan }) }); ui.toast(decision === 'approve' ? 'Pembayaran dicatat.' : 'Pembayaran ditolak.'); setOpen(null); await load(); onChanged(); }
    catch (e) { ui.toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="panel stack">
      <h3 style={{ margin: 0 }}>Pembayaran dari siswa, perlu diperiksa <span className="badge">{rows.length}</span></h3>
      <SetujuiSemua dasar="/keuangan/klaim" benda="pembayaran" akibat="Pastikan uangnya sudah masuk, terutama yang tanpa bukti. Semuanya langsung tercatat sebagai pembayaran:" topik={['keuangan']} versi={rows} onSelesai={() => { load(); onChanged(); }} />
      {rows.map((k) => (
        <div key={k.id} className="klaim-row">
          <div className="toolbar">
            <span><strong>{k.siswa_nama}</strong> <span className="muted">{k.no_induk} · {k.nomor} · {k.deskripsi}</span><br />
              <strong>{rp(k.jumlah)}</strong>, {metodeLabel(k.metode)}, {!k.bukti_nama && 'tanpa bukti, '} {tgl(k.tanggal)} <span className="muted">(sisa tagihan {rp(k.sisa ?? 0)})</span>{k.catatan && <><br /><span className="muted">Catatan: {k.catatan}</span></>}</span>
            <div className="actions">{k.bukti_nama && <button onClick={() => setOpen(open === k.id ? null : k.id)}>{open === k.id ? 'Sembunyikan bukti' : 'Lihat bukti'}</button>}
              <button className="primary" disabled={busy} onClick={() => decide(k, 'approve')}>Setujui</button><button className="danger" disabled={busy} onClick={() => decide(k, 'reject')}>Tolak</button></div>
          </div>
          {open === k.id && <BuktiBayar id={k.id} />}
        </div>
      ))}
    </div>
  );
}

const lihatKwitansi = (k: Kwitansi) => bukaKwitansi({ nomor: k.nomor, siswa: k.siswa_nama, noInduk: k.no_induk, deskripsi: k.deskripsi, tanggal: k.tanggal, jumlah: k.jumlah, metode: k.metode, dicatatOleh: k.dicatat_oleh, totalTagihan: k.total_tagihan, sisa: k.sisa_setelah });

type Buka = 'bayar' | 'ubah' | 'diskon' | 'batal' | null;

function FormUbah({ d, onDone }: { d: Detail; onDone: (m: string) => void }) {
  const fm = useForm();
  const [f, setF] = useState({ jatuh_tempo: d.jatuh_tempo, jumlah_kotor: String(d.jumlah_kotor), alasan: '' });
  const paket = (d.periode_bulan ?? 1) > 1;
  return (
    <form className="card-lite stack" noValidate onSubmit={fm.submit(async () => {
      await api(`/keuangan/tagihan/${d.id}`, { method: 'PATCH', body: JSON.stringify({ jatuh_tempo: f.jatuh_tempo, ...(paket ? {} : { jumlah_kotor: Number(f.jumlah_kotor) }), alasan: f.alasan }) });
      onDone('Tagihan diubah.');
    })}>
      <h4 style={{ margin: 0 }}>Ubah tagihan</h4>
      <div className="grid2">
        <Field label="Jatuh tempo *" name="jatuh_tempo" hint={`Tidak boleh sebelum siswa mendaftar, ${tgl(d.tanggal_daftar)}`} error={fm.errors.jatuh_tempo}><input type="date" required value={f.jatuh_tempo} onChange={(e) => setF({ ...f, jatuh_tempo: e.target.value })} /></Field>
        <Field label="Nominal sebelum diskon (Rp) *" name="jumlah_kotor" hint={paket ? 'Nominal paket mengikuti menu Tarif.' : d.diskon ? `Diskon ${rp(d.diskon)} tetap berlaku` : undefined} error={fm.errors.jumlah_kotor}><InputRupiah min={1} required disabled={paket} value={f.jumlah_kotor} onChange={(jumlah_kotor) => setF({ ...f, jumlah_kotor })} /></Field>
      </div>
      <Field label="Alasan perubahan *" name="alasan" hint="Tersimpan di Riwayat perubahan" error={fm.errors.alasan}><input required maxLength={300} value={f.alasan} onChange={(e) => setF({ ...f, alasan: e.target.value })} /></Field>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div><button className="primary" disabled={fm.busy}>Simpan perubahan</button></div>
    </form>
  );
}

/** Kartu bayaran setahun seorang siswa. Kotak yang dipilih membuka rincian tagihannya di bawah kartu. */
export function KartuSiswa({ siswaId, onKembali, onChanged }: { siswaId: string; onKembali: () => void; onChanged?: () => void }) {
  const [d, setD] = useState<(DataKartu & { canWrite: boolean; isAdmin: boolean }) | null>(null);
  const [tahun, setTahun] = useState<number | null>(null);
  const [pilih, setPilih] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const rinci = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    api<DataKartu & { canWrite: boolean; isAdmin: boolean }>(`/keuangan/kartu/${siswaId}${tahun ? `?tahun=${tahun}` : ''}`).then((r) => { if (live) { setD(r); setErr(''); } }).catch((e) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [siswaId, tahun, tick]);
  useRealtime(['keuangan', 'cuti'], () => setTick((x) => x + 1));
  useEffect(() => { if (pilih) rinci.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [pilih]);
  return (
    <div className="stack">
      <div><button type="button" onClick={onKembali}>Kembali ke rincian</button></div>
      {err ? <p className="error" role="alert">{err}</p> : !d ? <p className="muted">Memuat…</p> : <KartuBayaran d={d} dipilih={pilih} onPilih={setPilih} onTahun={(x) => { setPilih(null); setTahun(x); }} />}
      {d && !pilih && <p className="muted" style={{ margin: 0 }}>Klik bulan yang berwarna untuk membuka tagihan dan kwitansinya.</p>}
      {d && pilih && <div ref={rinci}><DetailPanel key={pilih} id={pilih} canWrite={d.canWrite} isAdmin={d.isAdmin} onChanged={() => { setTick((x) => x + 1); onChanged?.(); }} /></div>}
    </div>
  );
}

function DetailPanel({ id, canWrite, isAdmin, onChanged, onKartu }: { id: string; canWrite: boolean; isAdmin: boolean; onChanged: () => void; onKartu?: (siswaId: string) => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [gagal, setGagal] = useState('');
  const [tick, setTick] = useState(0);
  const [buka, setBuka] = useState<Buka>(null);
  const pay = useForm(), disk = useForm(), cancel = useForm();
  const kosong = () => ({ jumlah: '', metode: '', tanggal: today(), catatan: '' });
  const [p, setP] = useState(kosong);
  const [dk, setDk] = useState({ diskon: '', alasan: '' });
  const [alasan, setAlasan] = useState('');
  const [klaims, setKlaims] = useState<Klaim[]>([]);
  useEffect(() => { api<Klaim[]>(`/keuangan/tagihan/${id}/klaim`).then(setKlaims).catch(() => setKlaims([])); }, [id, tick]);
  useEffect(() => { api<Detail>(`/keuangan/tagihan/${id}`).then((x) => { setD(x); setDk({ diskon: String(x.diskon || ''), alasan: x.diskon_alasan ?? '' }); }).catch((e) => setGagal(e.message)); }, [id, tick]);
  const done = (m: string) => { ui.toast(m); setBuka(null); setTick((t) => t + 1); onChanged(); };
  if (!d) return <div className="panel"><p className={gagal ? 'error' : 'muted'}>{gagal || 'Memuat…'}</p></div>;
  const paket = (d.periode_bulan ?? 1) > 1;
  const aktif = d.status !== 'batal';
  const diperiksa = klaims.some((k) => k.status === 'pending');
  const bolehBayar = canWrite && aktif && d.sisa > 0;
  const bolehUbah = isAdmin && aktif && d.dibayar === 0;
  const pilih = (b: Buka) => { [pay, disk, cancel].forEach((x) => x.clear()); setBuka(buka === b ? null : b); };
  const tombol = (b: Buka, label: string, kelas = '') => <button className={kelas} aria-expanded={buka === b} onClick={() => pilih(b)}>{label}</button>;
  return (
    <div className="panel stack">
      <div className="toolbar"><div><h2 style={{ margin: 0 }}>{d.siswa_nama} <StatusBadge t={d} /></h2><span className="muted">{d.no_induk}</span></div></div>
      <div className="card-lite">
        <strong>{d.deskripsi}</strong>
        <div className="tg-angka">
          <div><span>Total</span><b>{rp(d.jumlah)}</b></div><div><span>Sudah dibayar</span><b>{rp(d.dibayar)}</b></div><div className="utama"><span>Sisa</span><b>{aktif ? rp(d.sisa) : '-'}</b></div>
        </div>
        <span className="muted">Jatuh tempo <Tempo t={d} /></span>
        {d.diskon > 0 && <span className="muted">Harga {rp(d.jumlah_kotor)}, diskon {rp(d.diskon)} ({d.diskon_alasan})</span>}
        {d.batal_alasan && <span>Alasan batal: {d.batal_alasan}</span>}
        <small className="muted">No. tagihan {d.nomor}</small>
      </div>
      {diperiksa && <p className="notice">Siswa mengabarkan pembayaran untuk tagihan ini. Periksa di bagian atas halaman Tagihan.</p>}
      <div className="actions">
        {bolehBayar && tombol('bayar', 'Catat pembayaran', 'primary')}
        {bolehUbah && !diperiksa && tombol('ubah', 'Ubah tagihan')}
        {isAdmin && aktif && (!paket || d.diskon > 0) && tombol('diskon', 'Diskon / beasiswa')}
        {onKartu && <button onClick={() => onKartu(d.siswa_id)}>Kartu bayaran</button>}
        {bolehUbah && tombol('batal', 'Batalkan tagihan', 'danger')}
      </div>
      {isAdmin && aktif && d.dibayar > 0 && <p className="muted" style={{ margin: 0 }}>Tagihan yang sudah ada pembayarannya tidak bisa diubah atau dibatalkan.</p>}
      {bolehBayar && buka === 'bayar' && (
        <form className="card-lite stack" noValidate onSubmit={pay.submit(async () => {
          if (!(await ui.confirm({ title: 'Catat pembayaran ini?', message: <strong>{rp(Number(p.jumlah))} ({metodeLabel(p.metode)}) dari {d.siswa_nama}</strong>, confirmLabel: 'Catat pembayaran' }))) return;
          await api(`/keuangan/tagihan/${id}/pembayaran`, { method: 'POST', body: JSON.stringify({ jumlah: Number(p.jumlah), metode: p.metode || undefined, tanggal: p.tanggal, catatan: p.catatan }) });
          setP(kosong()); done('Pembayaran dicatat. Kwitansinya ada di bawah.');
        })}>
          <h4 style={{ margin: 0 }}>Catat pembayaran</h4>
          <PilihMetode label="Cara bayar *" value={p.metode} onChange={(metode) => setP({ ...p, metode })} error={pay.errors.metode} />
          <div className="grid2">
            <Field label="Jumlah yang diterima (Rp) *" name="jumlah" hint={`Sisa ${rp(d.sisa)}`} error={pay.errors.jumlah}><InputRupiah min={1} max={d.sisa} required value={p.jumlah} onChange={(jumlah) => setP({ ...p, jumlah })} /></Field>
            <Field label="Tanggal bayar *" name="tanggal" error={pay.errors.tanggal}><input type="date" required max={today()} value={p.tanggal} onChange={(e) => setP({ ...p, tanggal: e.target.value })} /></Field>
          </div>
          <Field label="Catatan" name="catatan" error={pay.errors.catatan}><input maxLength={300} value={p.catatan} onChange={(e) => setP({ ...p, catatan: e.target.value })} /></Field>
          {pay.error && <p className="error" role="alert">{pay.error}</p>}
          <div className="actions"><button className="primary" disabled={pay.busy}>Simpan pembayaran</button><button type="button" onClick={() => setP({ ...p, jumlah: String(d.sisa) })}>Isi sisa tagihan</button></div>
        </form>
      )}
      {bolehUbah && buka === 'ubah' && <FormUbah d={d} onDone={done} />}
      {isAdmin && aktif && buka === 'diskon' && (
        <form className="card-lite stack" noValidate onSubmit={disk.submit(async () => {
          await api(`/keuangan/tagihan/${id}/diskon`, { method: 'POST', body: JSON.stringify({ diskon: Number(dk.diskon || 0), alasan: dk.alasan }) }); done('Diskon disimpan.');
        })}>
          <h4 style={{ margin: 0 }}>Diskon / beasiswa</h4>
          <div className="grid2">
            <Field label="Nominal diskon (Rp)" name="diskon" error={disk.errors.diskon}><InputRupiah value={dk.diskon} onChange={(diskon) => setDk({ ...dk, diskon })} /></Field>
            <Field label="Alasan" name="alasan" hint="Hanya terlihat oleh staf, tidak oleh siswa." error={disk.errors.alasan}><input value={dk.alasan} onChange={(e) => setDk({ ...dk, alasan: e.target.value })} placeholder="mis. Beasiswa prestasi" /></Field>
          </div>
          {disk.error && <p className="error" role="alert">{disk.error}</p>}
          <div><button className="primary" disabled={disk.busy}>Simpan diskon</button></div>
        </form>
      )}
      {bolehUbah && buka === 'batal' && (
        <form className="card-lite stack" noValidate onSubmit={cancel.submit(async () => {
          if (!(await ui.confirm({ title: 'Batalkan tagihan ini?', message: 'Tagihan yang dibatalkan tidak bisa dipakai lagi.', confirmLabel: 'Batalkan tagihan', danger: true }))) return;
          await api(`/keuangan/tagihan/${id}/batal`, { method: 'POST', body: JSON.stringify({ alasan }) }); done('Tagihan dibatalkan.');
        })}>
          <h4 style={{ margin: 0 }}>Batalkan tagihan</h4>
          <Field label="Alasan pembatalan *" name="alasan" error={cancel.errors.alasan}><input required value={alasan} onChange={(e) => setAlasan(e.target.value)} /></Field>
          {cancel.error && <p className="error" role="alert">{cancel.error}</p>}
          <div><button className="danger" disabled={cancel.busy}>Batalkan tagihan</button></div>
        </form>
      )}
      <h3 style={{ margin: 0 }}>Pembayaran dan kwitansi</h3>
      {d.pembayaran.length === 0 ? <p className="muted" style={{ margin: 0 }}>Belum ada pembayaran.</p> : (
        <ul className="plain">{d.pembayaran.map((x) => (
          <li key={x.id} className="klaim-row"><div className="toolbar"><span><strong>{rp(x.jumlah)}</strong>, {metodeLabel(x.metode)}, {tgl(x.tanggal)}<br /><small className="muted">Dicatat oleh {x.dicatat_oleh ?? '-'}{x.catatan && `. ${x.catatan}`}</small></span>
            <button onClick={() => lihatKwitansi({ ...x, siswa_nama: d.siswa_nama, no_induk: d.no_induk, deskripsi: d.deskripsi, total_tagihan: d.jumlah })}>Lihat kwitansi</button></div></li>
        ))}</ul>
      )}
      {klaims.length > 0 && (<>
        <h3 style={{ margin: 0 }}>Kabar pembayaran dari siswa</h3>
        <ul className="plain">{klaims.map((k) => <li key={k.id}><span className={'status ' + (k.status === 'disetujui' ? 'approved' : k.status === 'ditolak' ? 'rejected' : 'pending')}>{KLAIM_LABEL[k.status]}</span> {rp(k.jumlah)}, {metodeLabel(k.metode)}, {tgl(k.tanggal)}{!k.bukti_nama && ', tanpa bukti'}{k.alasan_tolak && <span className="muted">. Alasan: {k.alasan_tolak}</span>}</li>)}</ul>
      </>)}
    </div>
  );
}

function CreateForm({ onDone, onClose }: { onDone: (m: string) => void; onClose: () => void }) {
  const fm = useForm();
  const [cari, setCari] = useState('');
  const [hits, setHits] = useState<SiswaHit[]>([]);
  const [siswa, setSiswa] = useState<SiswaHit | null>(null);
  const [f, setF] = useState({ jenis: 'course_fee', enrollment_id: '', tipe: 'bulanan', periode: today().slice(0, 7), buku_id: '', qty: '1', ujian_id: '' });
  const daftar = siswa?.daftar?.slice(0, 7);
  const [enr, setEnr] = useState<{ id: string; program: string; level: string; gratis: boolean }[]>([]);
  const [bukus, setBukus] = useState<{ id: string; judul: string; harga_jual: number; stok: number }[]>([]);
  const [ujians, setUjians] = useState<{ id: string; nama: string; biaya: number }[]>([]);
  useEffect(() => {
    api<{ items: typeof bukus }>('/master/buku?pageSize=500').then((d) => setBukus(d.items.filter((b: any) => b.status === 'approved'))).catch(() => {});
    api<{ items: typeof ujians }>('/akademik/ujian?pageSize=500').then((d) => setUjians(d.items.filter((u) => u.biaya > 0))).catch(() => {});
  }, []);
  useEffect(() => { if (siswa) api<{ items: typeof enr; tanggal_daftar: string }>(`/keuangan/siswa/${siswa.id}/enrollment`).then((d) => { setEnr(d.items); setSiswa((x) => x && { ...x, daftar: d.tanggal_daftar }); setF((x) => ({ ...x, enrollment_id: d.items[0]?.id ?? '' })); }); }, [siswa?.id]);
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
      <h2 style={{ margin: 0 }}>Buat tagihan</h2>
      <Field label="Siswa *" name="siswa_id" error={fm.errors.siswa_id}>
        {siswa ? <input readOnly value={`${siswa.nama} (${siswa.no_induk})`} onClick={() => { setSiswa(null); setEnr([]); }} title="Klik untuk mengganti" /> : <input type="search" placeholder="Ketik nama/no. induk (min. 2 huruf)" value={cari} onChange={(e) => search(e.target.value)} />}
      </Field>
      {!siswa && hits.map((s) => <div key={s.id} className="actions"><span>{s.nama} <span className="muted">{s.no_induk}</span></span><button type="button" onClick={() => { setSiswa(s); setHits([]); setCari(''); }}>Pilih</button></div>)}
      <div className="grid2">
        <Field label="Jenis *" name="jenis"><select value={f.jenis} onChange={set('jenis')}><option value="course_fee">Biaya kursus</option><option value="buku">Buku</option><option value="ujian">Ujian / Try out</option></select></Field>
        {f.jenis === 'course_fee' && <>
          <Field label="Program *" name="enrollment_id" error={fm.errors.enrollment_id}><select required value={f.enrollment_id} onChange={set('enrollment_id')}><option value="">Pilih program</option>{enr.map((e) => <option key={e.id} value={e.id}>{e.program} - {e.level}{e.gratis ? ' (gratis)' : ''}</option>)}</select></Field>
          <Field label="Paket *" name="tipe" error={fm.errors.tipe}><select value={f.tipe} onChange={set('tipe')}><option value="bulanan">Bulanan</option><option value="paket4">Paket 4 bulan</option><option value="paket6">Paket 6 bulan</option></select></Field>
          <Field label="Mulai bulan *" name="periode" hint={daftar ? `Siswa mendaftar ${tgl(siswa!.daftar)}` : undefined} error={fm.errors.periode}><input type="month" required min={daftar} value={f.periode} onChange={set('periode')} /></Field>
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

/** Semua pembayaran yang sudah diterima, satu kwitansi per pembayaran. */
function DaftarKwitansi() {
  const [metode, setMetode] = useState('');
  const list = usePaged<Kwitansi>('/keuangan/kwitansi', metode ? { metode } : {}, dariUrl('q'));
  return (
    <>
      {list.error && <p className="error" role="alert">{list.error}</p>}
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari siswa / no. kwitansi…" />
        <select aria-label="Filter cara bayar" value={metode} onChange={(e) => setMetode(e.target.value)}><option value="">Semua cara bayar</option>{METODE_BAYAR.map((m) => <option key={m} value={m}>{METODE_LABEL[m]}</option>)}</select>
      </div>
      <div className="panel">
        <table data-kartu="Siswa,Jumlah,Cara bayar">
          <thead><tr><th>Tanggal</th><th>Siswa</th><th>Untuk</th><th>Jumlah</th><th>Cara bayar</th><th className="kol-aksi">Aksi</th></tr></thead>
          <tbody>
            {list.data && list.items.length === 0 && <BarisKosong kolom={6} judul={list.q || metode ? 'Tidak ada yang cocok' : 'Belum ada kwitansi'}>{list.q || metode ? 'Ubah kata pencarian atau saringannya.' : 'Kwitansi dibuat otomatis setiap kali pembayaran dicatat.'}</BarisKosong>}
            {list.items.map((k) => (
              <tr key={k.id}><td className="nw">{tgl(k.tanggal)}</td><td>{k.siswa_nama}<br /><small className="muted">{k.no_induk}</small></td><td>{k.deskripsi}<br /><small className="muted">{k.nomor}</small></td><td className="nw">{rp(k.jumlah)}</td><td>{metodeLabel(k.metode)}</td>
                <td><div className="actions"><Aksi ikon={ReceiptText} label="Lihat kwitansi" onClick={() => lihatKwitansi(k)} /></div></td></tr>
            ))}
          </tbody>
        </table>
        <Pager data={list.data} onPage={list.setPage} />
      </div>
    </>
  );
}

export default function Tagihan() {
  const [tab, setTab] = useState(dariUrl('tab') === 'kwitansi' ? 'kwitansi' : 'tagihan');
  return (
    <div className="stack">
      <div className="tabs" role="tablist" aria-label="Tagihan dan kwitansi">
        {[['tagihan', 'Tagihan'], ['kwitansi', 'Kwitansi']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k!)}>{l}</button>)}
      </div>
      {tab === 'kwitansi' ? <DaftarKwitansi /> : <DaftarTagihan />}
    </div>
  );
}

function DaftarTagihan() {
  const [status, setStatus] = useState(dariUrl('status'));
  const [jenis, setJenis] = useState('');
  const list = usePaged<T, Extra>('/keuangan/tagihan', { ...(status ? { status } : {}), ...(jenis ? { jenis } : {}) }, dariUrl('q'));
  const [kartu, setKartu] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState('');
  const gen = useForm();
  const [periode, setPeriode] = useState(new Date().toISOString().slice(0, 7));
  const [showGen, setShowGen] = useState(false);
  const canWrite = list.data?.canWrite ?? false;
  return (
    <>
      {msg && <p className="notice" role="status">{msg}</p>}
      {list.error && <p className="error" role="alert">{list.error}</p>}
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari no. tagihan / siswa…" />
        <div className="actions">
          <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Semua status</option><option value="belum_lunas">Belum lunas</option><option value="terlambat">Terlambat</option><option value="belum_bayar">Belum bayar</option><option value="sebagian">Sebagian</option><option value="lunas">Lunas</option><option value="batal">Batal</option></select>
          <select aria-label="Filter jenis" value={jenis} onChange={(e) => setJenis(e.target.value)}><option value="">Semua jenis</option>{Object.entries(JENIS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <ExportButton<T> path="/keuangan/tagihan" params={{ ...(status ? { status } : {}), ...(jenis ? { jenis } : {}) }} q={list.q} filename="tagihan" columns={[
            ['No. tagihan', (r) => r.nomor], ['No. induk', (r) => r.no_induk], ['Siswa', (r) => r.siswa_nama], ['Jenis', (r) => JENIS_LABEL[r.jenis] ?? r.jenis], ['Keterangan', (r) => r.deskripsi],
            ['Nilai', (r) => r.jumlah_kotor], ['Diskon', (r) => r.diskon], ['Total', (r) => r.jumlah], ['Dibayar', (r) => r.dibayar], ['Sisa', (r) => r.sisa],
            ['Status', (r) => STATUS_LABEL[r.status] ?? r.status], ['Jatuh tempo', (r) => r.jatuh_tempo],
          ]} />
        </div>
      </div>
      <div className="toolbar">
        <div className="tg-angka">
          <div><span>Belum dibayar (sesuai saringan)</span><b>{rp(list.data?.total_sisa ?? 0)}</b></div>
          {(list.data?.telat_n ?? 0) > 0 && <div className="telat"><span>{list.data!.telat_n} tagihan terlambat</span><b>{rp(list.data!.telat_sisa)}</b></div>}
        </div>
        {canWrite && <div className="actions"><button className="primary" onClick={() => { setMsg(''); setCreating(true); }}>Buat tagihan</button><button onClick={() => { setMsg(''); setShowGen(true); }}>Buat tagihan bulanan</button></div>}
      </div>
      {showGen && (
        <Drawer isian onClose={() => setShowGen(false)}><form className="panel stack" noValidate onSubmit={gen.submit(async () => {
          if (!(await ui.confirm({ title: `Buat tagihan bulan ${periode} sekaligus?`, message: 'Tagihan dibuat untuk semua siswa aktif yang belum ditagih pada bulan itu.', confirmLabel: 'Buat tagihan' }))) return;
          const r = await api<{ dibuat: number; dilewati: number }>('/keuangan/tagihan/generate-bulanan', { method: 'POST', body: JSON.stringify({ periode }) });
          setMsg(`${r.dibuat} tagihan dibuat, ${r.dilewati} dilewati (sudah ditagih, belum mendaftar pada bulan itu, atau tarif belum diatur).`); setShowGen(false); list.reload();
        })}>
          <h2 style={{ margin: 0 }}>Buat tagihan bulanan</h2>
          <p className="muted" style={{ margin: 0 }}>Untuk semua siswa aktif yang periodenya belum tertagih dan belum tercakup paket. Siswa yang mendaftar setelah bulan itu dilewati. Program gratis otomatis mendapat diskon penuh.</p>
          <Field label="Bulan *" name="periode" error={gen.errors.periode}><input type="month" required value={periode} onChange={(e) => setPeriode(e.target.value)} /></Field>
          {gen.error && <p className="error" role="alert">{gen.error}</p>}
          <div className="actions"><button className="primary" disabled={gen.busy}>Buat tagihan</button><button type="button" onClick={() => setShowGen(false)}>Batal</button></div>
        </form></Drawer>
      )}
      {canWrite && <KlaimQueue onChanged={list.reload} />}
      {creating && <Drawer isian onClose={() => setCreating(false)}><CreateForm onClose={() => setCreating(false)} onDone={(m) => { setMsg(m); setCreating(false); list.reload(); }} /></Drawer>}
      {sel && <Drawer isian={canWrite} onClose={() => { setSel(null); setKartu(null); }}>{kartu ? <KartuSiswa siswaId={kartu} onKembali={() => setKartu(null)} onChanged={list.reload} /> : <DetailPanel id={sel} canWrite={canWrite} isAdmin={list.data?.isAdmin ?? false} onChanged={list.reload} onKartu={setKartu} />}</Drawer>}
      <div className="panel">
        <table data-kartu="Siswa,Sisa,Status">
          <thead><tr><th>Siswa</th><th>Tagihan</th><th>Total</th><th>Sisa</th><th>Status</th><th>Jatuh tempo</th><th className="kol-aksi">Aksi</th></tr></thead>
          <tbody>
            {list.items.length === 0 && (list.data ? <BarisKosong kolom={7} judul={list.q || status || jenis ? 'Tidak ada yang cocok' : 'Belum ada tagihan'} {...(canWrite && !list.q && !status && !jenis ? { tombol: 'Buat tagihan', onClick: () => setCreating(true) } : {})}>{list.q || status || jenis ? 'Ubah kata pencarian atau saringannya.' : 'Tagihan pertama dibuat otomatis saat pendaftaran siswa disetujui.'}</BarisKosong> : <tr><td colSpan={7} className="muted">Memuat…</td></tr>)}
            {list.items.map((t) => (
              <tr key={t.id} className={t.status === 'batal' ? 'dim' : ''}>
                <td>{t.siswa_nama}<br /><small className="muted">{t.no_induk}</small></td><td>{t.deskripsi}<br /><small className="muted">{t.nomor}</small></td><td className="nw">{rp(t.jumlah)}</td><td className="nw">{t.status === 'batal' ? '-' : rp(t.sisa)}</td>
                <td><StatusBadge t={t} />{t.klaim_status === 'pending' && <span className="status pending" title="Siswa mengabarkan sudah membayar">Perlu diperiksa</span>}</td><td className="nw"><Tempo t={t} /></td>
                <td><div className="actions"><Aksi ikon={Eye} label="Lihat rincian" onClick={() => setSel(t.id)} /></div></td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pager data={list.data} onPage={list.setPage} />
      </div>
    </>
  );
}
