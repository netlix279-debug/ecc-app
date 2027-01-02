import { Eye, ReceiptText } from 'lucide-react';
import { METODE_BAYAR, METODE_LABEL, type MetodeBayar } from '@ecc/shared';
import Aksi from '../components/Aksi';
import BuatTagihan, { PilihSiswa, type JenisTagihan, type SiswaHit } from '../components/BuatTagihan';
import { Drawer, kirimDenganPeringatan, ui } from '../components/Ui';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { bukaKwitansi, hariIniWib, InputRupiah, KartuBayaran, type DataKartu, bulanLabel, ketTempo, PilihMetode, rupiah, selisihHari, tgl, useRealtime } from '@ecc/ui';
import { barisBayar, konfirmasiUang } from '../components/konfirmasiUang';
import Kosong, { BarisKosong } from '../components/Kosong';
import Loading from '../components/Loading';
import AdaPersetujuan from '../components/AdaPersetujuan';
import { bolehKoreksi, DaftarKoreksi, FormKoreksi, LABEL_KOREKSI } from '../components/Koreksi';
import MenuLain from '../components/MenuLain';
import { alamatSetuju } from '../persetujuan';
import { ketBuku } from '../kas';
import Pesan from './Pesan';
import { api, apiBlob } from '../api';
import { useAuth } from '../auth';
import ExportButton from '../components/ExportButton';
import Field from '../components/Field';
import { useForm } from '../form';
import { dariUrl, Pager, Potong, SearchBox, usePaged } from '../paging';

export const rp = rupiah;
export const STATUS_LABEL: Record<string, string> = { belum_bayar: 'Belum bayar', sebagian: 'Sebagian', lunas: 'Lunas', batal: 'Batal' };
const JENIS_LABEL: Record<string, string> = { course_fee: 'Biaya kursus', buku: 'Buku', ujian: 'Ujian / Try out', registrasi: 'Registrasi', lainnya: 'Lain-lain' };
const today = hariIniWib;
const metodeLabel = (m: string) => METODE_LABEL[m as MetodeBayar] ?? m;

interface T { klaim_status?: string | null; klaim_alasan?: string | null; id: string; nomor: string; siswa_id: string; siswa_nama: string; no_induk: string; jenis: string; deskripsi: string; jumlah_kotor: number; diskon: number; diskon_alasan: string | null; jumlah: number; dibayar: number; sisa: number; status: string; jatuh_tempo: string; periode_bulan: number | null; batal_alasan: string | null }
interface Extra { /** null = rekap uang bukan untuk peran ini */ total_sisa: number | null; telat_n: number | null; telat_sisa: number | null; canWrite: boolean; canPay: boolean; /** boleh memberi diskon, mengubah, dan membatalkan */ isAdmin: boolean }
interface Bayar { id: string; nomor: string; jumlah: number; metode: string; tanggal: string; catatan: string | null; dicatat_oleh: string | null; sisa_setelah: number; tanggal_buku: string; jenis_koreksi: string | null; pemulihan: boolean; dibatalkan: boolean; menunggu_koreksi: boolean }
interface Detail extends T { tanggal_daftar: string; pembayaran: Bayar[] }
interface Kwitansi extends Bayar { siswa_nama: string; no_induk: string; deskripsi: string; total_tagihan: number }
interface Klaim { id: string; tagihan_id: string; jumlah: number; metode: string; tanggal: string; catatan: string | null; bukti_nama: string | null; status: 'pending' | 'disetujui' | 'ditolak'; alasan_tolak: string | null; created_at: string; nomor?: string; siswa_nama?: string; no_induk?: string; deskripsi?: string; sisa?: number }
const KLAIM_LABEL: Record<string, string> = { pending: 'Menunggu', disetujui: 'Disetujui', ditolak: 'Ditolak' };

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

/** Isi tab Pembayaran siswa di halaman Persetujuan. Antrean pembayaran yang dikabarkan siswa: lihat bukti bila ada, lalu setujui (menjadi pembayaran) atau tolak dengan alasan. */
export function KlaimQueue() {
  const [rows, setRows] = useState<Klaim[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<{ items: Klaim[] }>('/keuangan/klaim?pageSize=50').then((d) => setRows(d.items)).catch(() => setRows([]));
  useEffect(() => { load(); }, []);
  useRealtime(['keuangan'], load);
  if (!rows) return <Loading />;
  if (!rows.length) return <div className="panel"><Kosong judul="Tidak ada pembayaran yang perlu diperiksa">Pembayaran yang dikabarkan siswa dari akunnya muncul di sini. Uang yang Anda terima langsung dicatat dari menu Tagihan.</Kosong></div>;
  const decide = async (k: Klaim, decision: 'approve' | 'reject') => {
    let alasan: string | undefined;
    if (decision === 'reject') {
      const a = await ui.ask({ title: 'Tolak pembayaran ini?', message: 'Siswa akan melihat alasan ini dan bisa mengajukan ulang.', label: 'Alasan penolakan', required: true, confirmLabel: 'Tolak', danger: true });
      if (!a) return; alasan = a;
    } else if (!(await konfirmasiUang({ title: k.bukti_nama ? 'Setujui pembayaran?' : 'Uangnya sudah diterima?', untuk: `${k.siswa_nama}, ${k.no_induk}`, baris: [['Untuk', k.deskripsi], ['Sisa tagihan', rp(k.sisa ?? 0)], ['Diterima', rp(k.jumlah), true], ['Cara bayar', metodeLabel(k.metode)], ['Tanggal bayar', tgl(k.tanggal)], ['Sisa setelah ini', rp(Math.max(0, (k.sisa ?? 0) - k.jumlah)), true]], catatan: !k.bukti_nama && 'Siswa tidak melampirkan bukti. Pastikan uangnya sudah masuk.', confirmLabel: 'Setujui' }))) return;
    setBusy(true);
    try { await api(`/keuangan/klaim/${k.id}/decide`, { method: 'POST', body: JSON.stringify({ decision, alasan }) }); ui.toast(decision === 'approve' ? 'Pembayaran dicatat.' : 'Pembayaran ditolak.'); setOpen(null); await load(); }
    catch (e) { ui.toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="panel stack">
      <h3 style={{ margin: 0 }}>Cocokkan dengan uang yang masuk, lalu setujui satu per satu</h3>
      <Potong rows={rows}>{(isi, pager) => <>{isi.map((k) => (
        <div key={k.id} className="klaim-row">
          <div className="toolbar">
            <span><strong>{k.siswa_nama}</strong> <span className="muted">{k.no_induk} · {k.nomor} · {k.deskripsi}</span><br />
              <strong>{rp(k.jumlah)}</strong>, {metodeLabel(k.metode)}, {!k.bukti_nama && 'tanpa bukti, '} {tgl(k.tanggal)} <span className="muted">(sisa tagihan {rp(k.sisa ?? 0)})</span>{k.catatan && <><br /><span className="muted">Catatan: {k.catatan}</span></>}</span>
            <div className="actions">{k.bukti_nama && <button onClick={() => setOpen(open === k.id ? null : k.id)}>{open === k.id ? 'Sembunyikan bukti' : 'Lihat bukti'}</button>}
              <button className="primary" disabled={busy} onClick={() => decide(k, 'approve')}>Setujui</button><button className="danger" disabled={busy} onClick={() => decide(k, 'reject')}>Tolak</button></div>
          </div>
          {open === k.id && <BuktiBayar id={k.id} />}
        </div>
      ))}{pager}</>}</Potong>
    </div>
  );
}

const lihatKwitansi = (k: Kwitansi) => bukaKwitansi({ nomor: k.nomor, siswa: k.siswa_nama, noInduk: k.no_induk, deskripsi: k.deskripsi, tanggal: k.tanggal, jumlah: k.jumlah, metode: k.metode, dicatatOleh: k.dicatat_oleh, totalTagihan: k.total_tagihan, sisa: k.sisa_setelah, dibatalkan: k.dibatalkan });

type Buka = 'bayar' | 'ubah' | 'diskon' | 'tutup' | 'batal' | null;

function FormUbah({ d, onDone }: { d: Detail; onDone: (m: string) => void }) {
  const fm = useForm();
  const [f, setF] = useState({ jatuh_tempo: d.jatuh_tempo, jumlah_kotor: String(d.jumlah_kotor), alasan: '' });
  const paket = (d.periode_bulan ?? 1) > 1;
  return (
    <form className="card-lite stack" noValidate onSubmit={fm.submit(async () => {
      const kotor = paket ? d.jumlah_kotor : Number(f.jumlah_kotor);
      if (!(await konfirmasiUang({ title: 'Simpan perubahan tagihan?', untuk: `${d.siswa_nama}, ${d.deskripsi}`, baris: [
        ['Total lama', rp(d.jumlah)], kotor !== d.jumlah_kotor && ['Nominal baru', rp(kotor)], d.diskon > 0 && ['Diskon', `-${rp(d.diskon)}`], ['Total baru', rp(Math.max(0, kotor - d.diskon)), true],
        ['Jatuh tempo', f.jatuh_tempo === d.jatuh_tempo ? tgl(d.jatuh_tempo) : `${tgl(d.jatuh_tempo)} menjadi ${tgl(f.jatuh_tempo)}`],
      ], confirmLabel: 'Simpan perubahan' }))) return;
      if (await kirimDenganPeringatan('jadi_ditagih', { title: 'Tagihan gratis ini menjadi harus dibayar?', confirmLabel: 'Ya, tagihkan' },
        (ya) => api(`/keuangan/tagihan/${d.id}`, { method: 'PATCH', body: JSON.stringify({ jatuh_tempo: f.jatuh_tempo, ...(paket ? {} : { jumlah_kotor: Number(f.jumlah_kotor) }), alasan: f.alasan, ...(ya && { jadi_ditagih: true }) }) }))) onDone('Tagihan diubah.');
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
  const [d, setD] = useState<(DataKartu & { canPay: boolean; isAdmin: boolean }) | null>(null);
  const [tahun, setTahun] = useState<number | null>(null);
  const [pilih, setPilih] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const rinci = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    api<DataKartu & { canPay: boolean; isAdmin: boolean }>(`/keuangan/kartu/${siswaId}${tahun ? `?tahun=${tahun}` : ''}`).then((r) => { if (live) { setD(r); setErr(''); } }).catch((e) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [siswaId, tahun, tick]);
  useRealtime(['keuangan', 'cuti'], () => setTick((x) => x + 1));
  useEffect(() => { if (pilih) rinci.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [pilih]);
  return (
    <div className="stack">
      <div><button type="button" onClick={onKembali}>Kembali ke rincian</button></div>
      {err ? <p className="error" role="alert">{err}</p> : !d ? <p className="muted">Memuat…</p> : <KartuBayaran d={d} dipilih={pilih} onPilih={setPilih} onTahun={(x) => { setPilih(null); setTahun(x); }} />}
      {d && !pilih && <p className="muted" style={{ margin: 0 }}>Klik bulan yang berwarna untuk membuka tagihan dan kwitansinya.</p>}
      {d && pilih && <div ref={rinci}><DetailPanel key={pilih} id={pilih} canPay={d.canPay} isAdmin={d.isAdmin} onChanged={() => { setTick((x) => x + 1); onChanged?.(); }} /></div>}
    </div>
  );
}

function DetailPanel({ id, canPay, isAdmin, onChanged, onKartu }: { id: string; canPay: boolean; isAdmin: boolean; onChanged: () => void; onKartu?: (siswaId: string) => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [gagal, setGagal] = useState('');
  const [tick, setTick] = useState(0);
  const [buka, setBuka] = useState<Buka>(null);
  const pay = useForm(), disk = useForm(), cancel = useForm(), tutup = useForm();
  const kosong = () => ({ jumlah: '', metode: '', tanggal: today(), catatan: '' });
  const [p, setP] = useState(kosong);
  const [dk, setDk] = useState({ diskon: '', alasan: '' });
  const [alasan, setAlasan] = useState('');
  const [klaims, setKlaims] = useState<Klaim[]>([]);
  const [koreksi, setKoreksi] = useState<string | null>(null);
  const canKoreksi = bolehKoreksi(useAuth().user?.roles);
  useEffect(() => { api<Klaim[]>(`/keuangan/tagihan/${id}/klaim`).then(setKlaims).catch(() => setKlaims([])); }, [id, tick]);
  useEffect(() => { api<Detail>(`/keuangan/tagihan/${id}`).then((x) => { setD(x); setDk({ diskon: String(x.diskon || ''), alasan: x.diskon_alasan ?? '' }); }).catch((e) => setGagal(e.message)); }, [id, tick]);
  const done = (m: string) => { ui.toast(m); setBuka(null); setTick((t) => t + 1); onChanged(); };
  if (!d) return <div className="panel"><p className={gagal ? 'error' : 'muted'}>{gagal || 'Memuat…'}</p></div>;
  const paket = (d.periode_bulan ?? 1) > 1;
  const aktif = d.status !== 'batal';
  const diperiksa = klaims.some((k) => k.status === 'pending');
  // kabar bayar dari siswa diputuskan dulu
  const bolehBayar = canPay && aktif && !diperiksa && d.sisa > 0;
  const bolehUbah = isAdmin && aktif && !diperiksa && d.dibayar === 0;
  // lunas karena dibayar = terkunci; tagihan Rp 0 karena digratiskan tetap bisa diubah
  const lunasDibayar = d.dibayar > 0 && d.sisa <= 0;
  const bolehTutup = isAdmin && aktif && !diperiksa && d.dibayar > 0 && d.sisa > 0 && d.pembayaran.some((x) => x.jenis_koreksi === 'uang_kembali' && !x.dibatalkan);
  const bolehDiskon = isAdmin && aktif && !diperiksa && !lunasDibayar && (!paket || d.diskon > 0);
  // tagihan gratis sudah memakai diskon penuh, jadi yang tersisa hanya menguranginya
  const gratis = d.jumlah === 0 && d.diskon > 0, labelDiskon = gratis ? 'Kurangi diskon' : 'Diskon / beasiswa';
  const pilih = (b: Buka) => { [pay, disk, cancel, tutup].forEach((x) => x.clear()); setBuka(buka === b ? null : b); };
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
      {diperiksa && <p className="notice">Siswa mengabarkan pembayaran untuk tagihan ini. <Link to={alamatSetuju('bayar')}>Periksa di Persetujuan</Link> dulu sebelum mencatat pembayaran atau mengubah tagihannya.</p>}
      <div className="actions">
        {bolehBayar && tombol('bayar', 'Catat pembayaran', 'primary')}
        {bolehUbah && tombol('ubah', 'Ubah tagihan')}
        {bolehDiskon && tombol('diskon', labelDiskon)}
        {bolehTutup && tombol('tutup', 'Tutup sisa')}
        {onKartu && <button onClick={() => onKartu(d.siswa_id)}>Kartu bayaran</button>}
        {bolehUbah && tombol('batal', 'Batalkan tagihan', 'danger')}
      </div>
      {isAdmin && aktif && d.dibayar > 0 && <p className="muted" style={{ margin: 0 }}>Tagihan yang sudah ada pembayarannya tidak bisa diubah atau dibatalkan. Bila pembayarannya salah, klik Koreksi di bawah.{lunasDibayar && ' Diskon juga terkunci karena sudah lunas. Bila siswa berhak diskon, ajukan Koreksi "uang kembali" dulu.'}</p>}
      {bolehBayar && buka === 'bayar' && (
        <form className="card-lite stack" noValidate onSubmit={pay.submit(async () => {
          if (!(await konfirmasiUang({ title: 'Catat pembayaran ini?', untuk: `${d.siswa_nama}, ${d.no_induk}`, baris: [['Untuk', d.deskripsi], ['Total tagihan', rp(d.jumlah)], d.dibayar > 0 && ['Sudah dibayar', rp(d.dibayar)], ['Diterima sekarang', rp(Number(p.jumlah)), true], ['Cara bayar', metodeLabel(p.metode)], ['Tanggal bayar', tgl(p.tanggal)], ['Sisa setelah ini', rp(Math.max(0, d.sisa - Number(p.jumlah))), true]], confirmLabel: 'Catat pembayaran' }))) return;
          const r = await api<{ tanggal: string; tanggal_buku: string }>(`/keuangan/tagihan/${id}/pembayaran`, { method: 'POST', body: JSON.stringify({ jumlah: Number(p.jumlah), metode: p.metode || undefined, tanggal: p.tanggal, catatan: p.catatan }) });
          setP(kosong()); done(`Pembayaran dicatat. Kwitansinya ada di bawah.${ketBuku(r)}`);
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
      {bolehDiskon && buka === 'diskon' && (
        <form className="card-lite stack" noValidate onSubmit={disk.submit(async () => {
          const baru = Number(dk.diskon || 0);
          if (!(await konfirmasiUang({ title: 'Simpan diskon ini?', untuk: `${d.siswa_nama}, ${d.deskripsi}`, baris: [['Harga', rp(d.jumlah_kotor)], d.diskon > 0 && ['Diskon lama', rp(d.diskon)], ['Diskon baru', rp(baru)], ...barisBayar(d.jumlah_kotor - baru, d.dibayar).map((b) => (b && b[0] === 'Diterima sekarang' ? (['Sudah dibayar', b[1]] as const) : b))], confirmLabel: 'Simpan diskon' }))) return;
          await api(`/keuangan/tagihan/${id}/diskon`, { method: 'POST', body: JSON.stringify({ diskon: Number(dk.diskon || 0), alasan: dk.alasan }) }); done('Diskon disimpan.');
        })}>
          <h4 style={{ margin: 0 }}>{labelDiskon}</h4>
          <div className="grid2">
            <Field label="Nominal diskon (Rp)" name="diskon" hint={d.dibayar > 0 ? `Paling banyak ${rp(d.jumlah_kotor - d.dibayar)}. Setelah tagihan lunas, diskon tidak bisa diubah lagi.` : gratis ? `Tagihan ini gratis karena diskonnya penuh, ${rp(d.jumlah_kotor)}. Isi angka yang lebih kecil bila siswa harus membayar.` : undefined} error={disk.errors.diskon}><InputRupiah value={dk.diskon} onChange={(diskon) => setDk({ ...dk, diskon })} /></Field>
            <Field label="Alasan" name="alasan" hint="Hanya terlihat oleh staf, tidak oleh siswa." error={disk.errors.alasan}><input value={dk.alasan} onChange={(e) => setDk({ ...dk, alasan: e.target.value })} placeholder="mis. Beasiswa prestasi" /></Field>
          </div>
          {disk.error && <p className="error" role="alert">{disk.error}</p>}
          <div><button className="primary" disabled={disk.busy}>Simpan diskon</button></div>
        </form>
      )}
      {bolehTutup && buka === 'tutup' && (
        <form className="card-lite stack" noValidate onSubmit={tutup.submit(async () => {
          if (!(await konfirmasiUang({ title: `Tutup sisa ${rp(d.sisa)}?`, untuk: `${d.siswa_nama}, ${d.deskripsi}`, baris: [['Total tagihan', rp(d.jumlah)], ['Sudah dibayar', rp(d.dibayar)], ['Sisa yang ditutup', rp(d.sisa), true]], catatan: 'Sisanya tidak ditagih lagi dan tagihan menjadi lunas.', confirmLabel: 'Tutup sisa' }))) return;
          await api(`/keuangan/tagihan/${id}/tutup-sisa`, { method: 'POST', body: JSON.stringify({ alasan }) }); setAlasan(''); done('Sisa tagihan ditutup.');
        })}>
          <h4 style={{ margin: 0 }}>Tutup sisa {rp(d.sisa)}</h4>
          <p className="muted" style={{ margin: 0 }}>Dipakai bila sebagian uang sudah dikembalikan ke siswa dan sisanya tidak ditagih lagi.</p>
          <Field label="Alasan *" name="alasan" hint="Hanya terlihat oleh staf, tidak oleh siswa." error={tutup.errors.alasan}><input required minLength={3} maxLength={200} value={alasan} onChange={(e) => setAlasan(e.target.value)} /></Field>
          {tutup.error && <p className="error" role="alert">{tutup.error}</p>}
          <div><button className="primary" disabled={tutup.busy}>Tutup sisa</button></div>
        </form>
      )}
      {bolehUbah && buka === 'batal' && (
        <form className="card-lite stack" noValidate onSubmit={cancel.submit(async () => {
          if (!(await konfirmasiUang({ title: 'Batalkan tagihan ini?', untuk: `${d.siswa_nama}, ${d.deskripsi}`, baris: [['No. tagihan', d.nomor], ['Yang dibatalkan', rp(d.jumlah), true]], catatan: 'Tagihan yang dibatalkan tidak bisa dipakai lagi.', confirmLabel: 'Batalkan tagihan', danger: true }))) return;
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
          <li key={x.id} className="klaim-row"><div className="toolbar"><span>{x.dibatalkan ? <s>{rp(x.jumlah)}</s> : <strong>{rp(x.jumlah)}</strong>}, {metodeLabel(x.metode)}, {tgl(x.tanggal)} {x.dibatalkan && <span className="status cancelled">Dikoreksi</span>}{x.menunggu_koreksi && <span className="status pending">Koreksi menunggu</span>}<br /><small className="muted">{x.jumlah < 0 ? LABEL_KOREKSI[x.jenis_koreksi ?? ''] : `Dicatat oleh ${x.dicatat_oleh ?? '-'}`}{x.catatan && `. ${x.catatan}`}{x.tanggal_buku !== x.tanggal && `. Masuk buku ${tgl(x.tanggal_buku)}`}</small></span>
            {!x.pemulihan && (x.jumlah > 0 || x.jenis_koreksi === 'uang_kembali') && <span className="actions">{x.jumlah > 0 && <button onClick={() => lihatKwitansi({ ...x, siswa_nama: d.siswa_nama, no_induk: d.no_induk, deskripsi: d.deskripsi, total_tagihan: d.jumlah })}>Lihat kwitansi</button>}{canKoreksi && !x.dibatalkan && !x.menunggu_koreksi && <button aria-expanded={koreksi === x.id} onClick={() => setKoreksi(koreksi === x.id ? null : x.id)}>Koreksi</button>}</span>}</div>
            {koreksi === x.id && <FormKoreksi u={{ id: x.id, jumlah: x.jumlah, cara: x.metode, tanggal: x.tanggal, dari: 'pembayaran' }} onDone={() => { setKoreksi(null); setTick((t) => t + 1); }} onBatal={() => setKoreksi(null)} />}</li>
        ))}</ul>
      )}
      {klaims.length > 0 && (<>
        <h3 style={{ margin: 0 }}>Kabar pembayaran dari siswa</h3>
        <ul className="plain">{klaims.map((k) => <li key={k.id}><span className={'status ' + (k.status === 'disetujui' ? 'approved' : k.status === 'ditolak' ? 'rejected' : 'pending')}>{KLAIM_LABEL[k.status]}</span> {rp(k.jumlah)}, {metodeLabel(k.metode)}, {tgl(k.tanggal)}{!k.bukti_nama && ', tanpa bukti'}{k.alasan_tolak && <span className="muted">. Alasan: {k.alasan_tolak}</span>}</li>)}</ul>
      </>)}
    </div>
  );
}

/** Front Office melayani satu siswa tiap kali: ia memilih siswanya dulu, bukan membuka daftar semua siswa. */
interface Terpilih { siswa: SiswaHit | null; setSiswa: (s: SiswaHit | null) => void }
const SiswaTerpilih = ({ siswa, setSiswa, label }: Terpilih & { label: string }) => (
  <div className="panel stack">
    {siswa ? <div className="toolbar"><span><strong>{siswa.nama}</strong> <span className="muted">{siswa.no_induk}</span></span><button onClick={() => setSiswa(null)}>Ganti siswa</button></div>
      : <PilihSiswa semua label={label} onPilih={setSiswa} />}
  </div>
);

/** Pembayaran yang sudah diterima, satu kwitansi per pembayaran. Front Office melihat yang hari ini, atau semua milik satu siswa. */
function DaftarKwitansi({ perSiswa, siswa, setSiswa }: Terpilih & { perSiswa: boolean }) {
  const [metode, setMetode] = useState('');
  const list = usePaged<Kwitansi>('/keuangan/kwitansi', { ...(metode ? { metode } : {}), ...(siswa ? { siswa_id: siswa.id } : {}) }, dariUrl('q'));
  return (
    <>
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {perSiswa && <SiswaTerpilih siswa={siswa} setSiswa={setSiswa} label="Cari kwitansi lama seorang siswa" />}
      {perSiswa && <h3 style={{ margin: 0 }}>{siswa ? `Semua kwitansi ${siswa.nama}` : 'Kwitansi hari ini'}</h3>}
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder={siswa ? 'Cari no. kwitansi / keterangan…' : 'Cari siswa / no. kwitansi…'} />
        <select aria-label="Filter cara bayar" value={metode} onChange={(e) => setMetode(e.target.value)}><option value="">Semua cara bayar</option>{METODE_BAYAR.map((m) => <option key={m} value={m}>{METODE_LABEL[m]}</option>)}</select>
      </div>
      <div className="panel">
        <table data-kartu="Siswa,Jumlah,Cara bayar">
          <thead><tr><th>Tanggal</th><th>Siswa</th><th>Untuk</th><th>Jumlah</th><th>Cara bayar</th><th className="kol-aksi">Aksi</th></tr></thead>
          <tbody>
            {list.data && list.items.length === 0 && <BarisKosong kolom={6} judul={list.q || metode ? 'Tidak ada yang cocok' : perSiswa && !siswa ? 'Belum ada kwitansi hari ini' : 'Belum ada kwitansi'}>{list.q || metode ? (perSiswa && !siswa ? 'Yang tampil hanya kwitansi hari ini. Untuk yang lama, pilih siswanya di atas.' : 'Ubah kata pencarian atau saringannya.') : 'Kwitansi dibuat otomatis setiap kali pembayaran dicatat.'}</BarisKosong>}
            {list.items.map((k) => (
              <tr key={k.id}><td className="nw">{tgl(k.tanggal)}</td><td>{k.siswa_nama}<br /><small className="muted">{k.no_induk}</small></td><td>{k.deskripsi}<br /><small className="muted">{k.nomor}</small></td><td className="nw">{k.dibatalkan ? <s>{rp(k.jumlah)}</s> : rp(k.jumlah)}</td><td>{metodeLabel(k.metode)}{k.dibatalkan && <><br /><span className="status cancelled">Dikoreksi</span></>}</td>
                <td><div className="actions"><Aksi ikon={ReceiptText} label="Lihat kwitansi" onClick={() => lihatKwitansi(k)} /></div></td></tr>
            ))}
          </tbody>
        </table>
        <Pager data={list.data} onPage={list.setPage} />
      </div>
    </>
  );
}

const TAB: [string, string][] = [['tagihan', 'Tagihan'], ['kwitansi', 'Kwitansi'], ['pengingat', 'Pengingat tagihan'], ['koreksi', 'Koreksi']];
/** Tab dan saringan awal ada di alamat halaman: `?tab=`, `?status=`, dan `?buka=buku` atau `?buka=tagihan` untuk langsung membuka formulirnya. */
export default function Tagihan() {
  const { allowed, user } = useAuth();
  const [sp, setSp] = useSearchParams();
  const perSiswa = !allowed('unduh_tagihan', 'read');
  const [siswa, setSiswa] = useState<SiswaHit | null>(null);
  const pilih = { perSiswa, siswa, setSiswa };
  const tabs = TAB.filter(([k]) => (k === 'pengingat' ? allowed('blast_tagihan', 'read') : k !== 'koreksi' || bolehKoreksi(user?.roles)));
  const tab = tabs.find(([k]) => k === sp.get('tab'))?.[0] ?? 'tagihan';
  return (
    <div className="stack">
      <div className="tabs" role="tablist" aria-label="Tagihan, kwitansi, pengingat, dan koreksi">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setSp(k === 'tagihan' ? {} : { tab: k })}>{l}</button>)}
      </div>
      {tab === 'pengingat' ? <Pesan jenis="tagihan" /> : tab === 'koreksi' ? <><AdaPersetujuan jenis="koreksi" isi="koreksi pembayaran" /><DaftarKoreksi /></> : <>
        <AdaPersetujuan jenis="bayar" isi="pembayaran dari siswa" />
        {tab === 'kwitansi' ? <DaftarKwitansi {...pilih} /> : <DaftarTagihan key={sp.toString()} {...pilih} />}
      </>}
    </div>
  );
}

const BUKA: Record<string, JenisTagihan> = { buku: 'buku', tagihan: 'course_fee' };
function DaftarTagihan({ perSiswa, siswa, setSiswa }: Terpilih & { perSiswa: boolean }) {
  const { allowed } = useAuth();
  const [status, setStatus] = useState(dariUrl('status'));
  const [jenis, setJenis] = useState('');
  const list = usePaged<T, Extra>('/keuangan/tagihan', { ...(status ? { status } : {}), ...(jenis ? { jenis } : {}), ...(siswa ? { siswa_id: siswa.id } : {}) }, dariUrl('q'));
  // hasil pencarian di navbar membuka satu tagihan lewat nomornya, tanpa memilih siswa
  const kosongkan = perSiswa && !siswa && !list.items.length;
  const [kartu, setKartu] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState<JenisTagihan | null>(allowed('tagihan', 'create') ? BUKA[dariUrl('buka')] ?? null : null);
  const unduh = allowed('unduh_tagihan', 'read');
  const [msg, setMsg] = useState('');
  const gen = useForm();
  const [periode, setPeriode] = useState(new Date().toISOString().slice(0, 7));
  const [showGen, setShowGen] = useState(false);
  const canWrite = list.data?.canWrite ?? false, canPay = list.data?.canPay ?? false;
  return (
    <>
      {msg && <p className="notice" role="status">{msg}</p>}
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {perSiswa && <SiswaTerpilih siswa={siswa} setSiswa={(s) => { list.setQ(''); setSiswa(s); }} label="Cari tagihan seorang siswa" />}
      {!kosongkan && <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder={perSiswa ? 'Cari no. tagihan / keterangan…' : 'Cari no. tagihan / siswa…'} />
        <div className="actions">
          <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Semua status</option><option value="belum_lunas">Belum lunas</option><option value="terlambat">Terlambat</option><option value="belum_bayar">Belum bayar</option><option value="sebagian">Sebagian</option><option value="lunas">Lunas</option><option value="batal">Batal</option></select>
          <select aria-label="Filter jenis" value={jenis} onChange={(e) => setJenis(e.target.value)}><option value="">Semua jenis</option>{Object.entries(JENIS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
      </div>}
      <div className="toolbar">
        <div className="tg-angka">
          {list.data?.total_sisa != null && <div><span>Belum dibayar (sesuai saringan)</span><b>{rp(list.data.total_sisa)}</b></div>}
          {(list.data?.telat_n ?? 0) > 0 && <div className="telat"><span>{list.data!.telat_n} tagihan terlambat</span>{list.data!.telat_sisa !== null && <b>{rp(list.data!.telat_sisa)}</b>}</div>}
        </div>
        <div className="actions">
          {(canWrite || unduh) && <MenuLain>
            {canWrite && <button onClick={() => { setMsg(''); setCreating('buku'); }}>Jual buku</button>}
            {canWrite && <button onClick={() => { setMsg(''); setShowGen(true); }}>Buat tagihan bulanan</button>}
            {unduh && <ExportButton<T> path="/keuangan/tagihan/unduh" params={{ ...(status ? { status } : {}), ...(jenis ? { jenis } : {}) }} q={list.q} filename="tagihan" columns={[
              ['No. tagihan', (r) => r.nomor], ['No. induk', (r) => r.no_induk], ['Siswa', (r) => r.siswa_nama], ['Jenis', (r) => JENIS_LABEL[r.jenis] ?? r.jenis], ['Keterangan', (r) => r.deskripsi],
              ['Total', (r) => r.jumlah], ['Dibayar', (r) => r.dibayar], ['Sisa', (r) => r.sisa], ['Status', (r) => STATUS_LABEL[r.status] ?? r.status], ['Jatuh tempo', (r) => r.jatuh_tempo],
            ]} />}
          </MenuLain>}
          {canWrite && <button className="primary" onClick={() => { setMsg(''); setCreating('course_fee'); }}>Buat tagihan</button>}
        </div>
      </div>
      {showGen && (
        <Drawer isian onClose={() => setShowGen(false)}><form className="panel stack" noValidate onSubmit={gen.submit(async () => {
          const c = await api<{ dibuat: number | null; dilewati: number | null; total: number | null; ada: boolean }>('/keuangan/tagihan/generate-bulanan', { method: 'POST', body: JSON.stringify({ periode, cek: true }) });
          if (c.ada && !(await konfirmasiUang({ title: 'Buat tagihan bulanan sekaligus?', baris: [['Bulan', bulanLabel(`${periode}-01`)], c.dibuat !== null && ['Tagihan yang dibuat', `${c.dibuat}`], c.dilewati !== null && ['Dilewati', `${c.dilewati}`], c.total !== null && ['Total tagihan', rp(c.total), true]], catatan: 'Untuk semua siswa aktif yang belum ditagih pada bulan itu. Belum ada uang yang dicatat.', confirmLabel: 'Buat tagihan' }))) return;
          const r = await api<{ dibuat: number | null; dilewati: number | null; ada: boolean }>('/keuangan/tagihan/generate-bulanan', { method: 'POST', body: JSON.stringify({ periode }) });
          setMsg(r.dibuat === null ? (r.ada ? `Tagihan bulan ${periode} sudah dibuat untuk siswa yang belum ditagih.` : `Tidak ada tagihan baru untuk bulan ${periode}. Semuanya sudah ditagih, atau tarifnya belum diatur.`) : `${r.dibuat} tagihan dibuat, ${r.dilewati} dilewati (sudah ditagih, belum mendaftar pada bulan itu, atau tarif belum diatur).`); setShowGen(false); list.reload();
        })}>
          <h2 style={{ margin: 0 }}>Buat tagihan bulanan</h2>
          <p className="muted" style={{ margin: 0 }}>Untuk semua siswa aktif yang periodenya belum tertagih dan belum tercakup paket. Siswa yang mendaftar setelah bulan itu dilewati. Program gratis otomatis mendapat diskon penuh.</p>
          <Field label="Bulan *" name="periode" error={gen.errors.periode}><input type="month" required value={periode} onChange={(e) => setPeriode(e.target.value)} /></Field>
          {gen.error && <p className="error" role="alert">{gen.error}</p>}
          <div className="actions"><button className="primary" disabled={gen.busy}>Buat tagihan</button><button type="button" onClick={() => setShowGen(false)}>Batal</button></div>
        </form></Drawer>
      )}
      {creating && <Drawer isian onClose={() => setCreating(null)}><BuatTagihan awal={creating} onClose={() => setCreating(null)} onChanged={list.reload} onDone={(m) => { setMsg(m); setCreating(null); list.reload(); }} /></Drawer>}
      {sel && <Drawer isian={canPay} onClose={() => { setSel(null); setKartu(null); }}>{kartu ? <KartuSiswa siswaId={kartu} onKembali={() => setKartu(null)} onChanged={list.reload} /> : <DetailPanel id={sel} canPay={canPay} isAdmin={list.data?.isAdmin ?? false} onChanged={list.reload} onKartu={setKartu} />}</Drawer>}
      <div className="panel" hidden={kosongkan}>
        <table data-kartu="Siswa,Sisa,Status">
          <thead><tr><th>Siswa</th><th>Tagihan</th><th>Total</th><th>Sisa</th><th>Status</th><th>Jatuh tempo</th><th className="kol-aksi">Aksi</th></tr></thead>
          <tbody>
            {list.items.length === 0 && (list.data ? <BarisKosong kolom={7} judul={list.q || status || jenis ? 'Tidak ada yang cocok' : 'Belum ada tagihan'} {...(canWrite && !list.q && !status && !jenis ? { tombol: 'Buat tagihan', onClick: () => setCreating('course_fee') } : {})}>{list.q || status || jenis ? 'Ubah kata pencarian atau saringannya.' : 'Tagihan pertama dibuat otomatis saat pendaftaran siswa disetujui.'}</BarisKosong> : <tr><td colSpan={7} className="muted">Memuat…</td></tr>)}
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
