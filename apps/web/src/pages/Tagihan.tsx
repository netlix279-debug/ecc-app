import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { METODE_LABEL, type MetodeBayar } from '@ecc/shared';
import { bukaKwitansi, hariIniWib, InputRupiah, KartuBayaran, type DataKartu, ketTempo, PilihMetode, prepareBukti, rupiah as rp, selisihHari, tgl, useRealtime, type Upload } from '@ecc/ui';
import { api } from '../api';
import Field from '../Field';
import { useForm } from '../form';
import { useKonfirmasi } from '../Konfirmasi';
import Loading from '../Loading';
import { CaraBayar } from '../Bayar';
import Hal, { type Halaman } from '../Hal';
import Kosong from '../Kosong';

export interface T { id: string; nomor: string; jenis: string; deskripsi: string; jumlah_kotor: number; jumlah: number; dibayar: number; sisa: number; status: string; jatuh_tempo: string; diskon: number; batal_alasan: string | null; klaim_status: string | null; klaim_alasan: string | null }
interface Res extends Halaman<T> { total_sisa: number; telat_n: number; telat_sisa: number }
interface Kwitansi { id: string; nomor: string; siswa_nama: string; no_induk: string; deskripsi: string; tanggal: string; jumlah: number; metode: string; dicatat_oleh: string | null; total_tagihan: number; sisa_setelah: number; /** salah catat dan sudah dikoreksi */ dibatalkan: boolean; /** membatalkan uang kembali yang salah catat, bukan pembayaran */ pemulihan?: boolean }

const lihatKwitansi = (k: Kwitansi) => bukaKwitansi({ nomor: k.nomor, siswa: k.siswa_nama, noInduk: k.no_induk, deskripsi: k.deskripsi, tanggal: k.tanggal, jumlah: k.jumlah, metode: k.metode, dicatatOleh: k.dicatat_oleh, totalTagihan: k.total_tagihan, sisa: k.sisa_setelah, dibatalkan: k.dibatalkan });

function BayarForm({ t, onDone, onCancel }: { t: T; onDone: () => void; onCancel: () => void }) {
  const fm = useForm();
  const [f, setF] = useState({ jumlah: String(t.sisa), metode: '', tanggal: hariIniWib() });
  const [file, setFile] = useState<Upload | null>(null);
  const [fileErr, setFileErr] = useState('');
  const [tanya, popup] = useKonfirmasi();
  const pick = async (x: File | undefined) => {
    setFileErr(''); setFile(null); if (!x) return;
    try { setFile(await prepareBukti(x)); } catch (e) { setFileErr((e as Error).message); }
  };
  // tombol Bayar hilang saat formulir terbuka, jadi fokus dipindah ke pilihan pertama
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { form.current?.querySelector<HTMLElement>('input[type=radio]')?.focus(); }, []);
  const tunai = f.metode === 'tunai';
  return (
    <form ref={form} className="bayar-form" noValidate onSubmit={fm.submit(async () => {
      const bayar = Number(f.jumlah);
      if (!(await tanya({ title: 'Kirim kabar pembayaran ini?', untuk: t.deskripsi, baris: [['Sisa tagihan', rp(t.sisa)], ['Yang Anda bayar', rp(bayar), true], ['Cara bayar', METODE_LABEL[f.metode as MetodeBayar] ?? f.metode], ['Tanggal bayar', tgl(f.tanggal)], !tunai && ['Bukti', file ? file.nama : 'Tidak dilampirkan'], ['Sisa setelah ini', rp(Math.max(0, t.sisa - bayar)), true]], catatan: 'Tagihannya berubah setelah diperiksa admin.', confirmLabel: 'Ya, saya sudah bayar' }))) return;
      await api(`/keuangan/tagihan/${t.id}/klaim`, { method: 'POST', body: JSON.stringify({ jumlah: Number(f.jumlah), metode: f.metode, tanggal: f.tanggal, bukti: (!tunai && file) || undefined }) });
      onDone();
    })}>
      <PilihMetode label="1. Pilih cara bayar" value={f.metode} onChange={(metode) => setF({ ...f, metode })} error={fm.errors.metode} />
      {tunai && <p className="info-tunai">Bayar {rp(t.sisa)} di kantor ECC. Admin biasanya langsung mencatatnya, jadi langkah di bawah hanya perlu bila belum tercatat.</p>}
      {f.metode && !tunai && <div><p>Kirim <strong>{rp(t.sisa)}</strong> ke:</p><CaraBayar /></div>}
      {f.metode && <>
        <strong className="metode-label">2. Setelah membayar, kabari admin</strong>
        <div className="grid">
          <Field label="Jumlah yang dibayar" name="jumlah" hint="Boleh dicicil. Ubah bila membayar sebagian." error={fm.errors.jumlah}><InputRupiah min={1} max={t.sisa} required value={f.jumlah} onChange={(jumlah) => setF({ ...f, jumlah })} /></Field>
          <Field label="Tanggal bayar" name="tanggal" error={fm.errors.tanggal}><input type="date" required max={hariIniWib()} value={f.tanggal} onChange={(e) => setF({ ...f, tanggal: e.target.value })} /></Field>
        </div>
        {!tunai && <Field label="Bukti pembayaran (opsional)" name="bukti" hint="Foto, tangkapan layar, atau PDF. Membantu admin memeriksa lebih cepat." error={fm.errors.bukti || fileErr}>
          <input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => pick(e.target.files?.[0])} />
        </Field>}
      </>}
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="row-actions">{f.metode && <button className="primary" disabled={fm.busy}>{fm.busy ? 'Mengirim…' : 'Saya sudah bayar'}</button>}<button type="button" onClick={onCancel}>Tutup</button></div>
      {popup}
    </form>
  );
}

/** Rincian satu tagihan: hitungan dan pembayaran yang sudah masuk, masing-masing dengan kwitansinya. */
function Rincian({ t }: { t: T }) {
  const [p, setP] = useState<(Omit<Kwitansi, 'siswa_nama' | 'no_induk' | 'deskripsi' | 'total_tagihan'> & { jenis_koreksi: string | null })[] | null>(null);
  const [siswa, setSiswa] = useState({ siswa_nama: '', no_induk: '' });
  const [err, setErr] = useState('');
  useEffect(() => { api<{ siswa_nama: string; no_induk: string; pembayaran: NonNullable<typeof p> }>(`/keuangan/tagihan/${t.id}`).then((d) => { setSiswa(d); setP(d.pembayaran.filter((x) => x.jumlah > 0 || x.jenis_koreksi === 'uang_kembali')); }).catch((e) => setErr(e.message)); }, [t.id, t.dibayar]);
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!p) return <Loading />;
  return (
    <div className="bill-rinci">
      <dl>
        {t.diskon > 0 && <><div><dt>Harga</dt><dd>{rp(t.jumlah_kotor)}</dd></div><div><dt>Diskon</dt><dd>- {rp(t.diskon)}</dd></div></>}
        <div><dt>Total tagihan</dt><dd>{rp(t.jumlah)}</dd></div>
        <div><dt>Sudah dibayar</dt><dd>{rp(t.dibayar)}</dd></div>
        {t.status !== 'batal' && <div className="tebal"><dt>Sisa</dt><dd>{rp(t.sisa)}</dd></div>}
        <div><dt>Jatuh tempo</dt><dd>{tgl(t.jatuh_tempo)}</dd></div>
        <div><dt>No. tagihan</dt><dd>{t.nomor}</dd></div>
      </dl>
      {p.length > 0 && <ul>{p.map((x) => <li key={x.id}><span>{x.dibatalkan ? <s>{rp(x.jumlah)}</s> : <strong>{rp(x.jumlah)}</strong>}<small className="muted">{tgl(x.tanggal)}, {METODE_LABEL[x.metode as MetodeBayar] ?? x.metode}{x.dibatalkan ? ', dibatalkan' : x.jumlah < 0 ? ', uang dikembalikan' : x.pemulihan ? ', pengembalian dibatalkan' : ''}</small></span>{x.jumlah > 0 && !x.pemulihan && <button type="button" onClick={() => lihatKwitansi({ ...x, ...siswa, deskripsi: t.deskripsi, total_tagihan: t.jumlah })}>Lihat kwitansi</button>}</li>)}</ul>}
    </div>
  );
}

function Kartu({ t, onTerkirim }: { t: T; onTerkirim: () => void }) {
  const [buka, setBuka] = useState<'bayar' | 'rinci' | null>(null);
  const tombolBayar = useRef<HTMLButtonElement>(null);
  const tutupBayar = () => { flushSync(() => setBuka(null)); tombolBayar.current?.focus(); };
  const belum = t.status === 'belum_bayar' || t.status === 'sebagian';
  const diperiksa = belum && t.klaim_status === 'pending';
  const telat = belum && selisihHari(t.jatuh_tempo) < 0;
  const [warna, status] = diperiksa ? ['netral', 'Sedang diperiksa admin'] : telat ? ['terlambat', `Terlambat ${-selisihHari(t.jatuh_tempo)} hari`]
    : t.status === 'lunas' ? ['lunas', 'Lunas'] : t.status === 'batal' ? ['batal', 'Dibatalkan'] : ['belum_bayar', t.status === 'sebagian' ? 'Baru dibayar sebagian' : 'Belum dibayar'];
  return (
    <li className={'bill ' + t.status}>
      <div className="bill-head"><strong>{t.deskripsi}</strong><span className={'pill ' + warna}>{status}</span></div>
      <div className="bill-besar"><strong>{rp(belum ? t.sisa : t.jumlah)}</strong>
        <span className="muted">{belum ? <>Bayar sebelum {tgl(t.jatuh_tempo)}{!telat && ketTempo(t.jatuh_tempo) && ` (${ketTempo(t.jatuh_tempo)})`}</> : t.status === 'batal' ? t.batal_alasan : 'Tidak ada yang perlu dibayar lagi'}</span></div>
      {t.status === 'sebagian' && <div className="bill-maju"><progress max={t.jumlah} value={t.dibayar} aria-label="Bagian yang sudah dibayar" /><small className="muted">Sudah dibayar {rp(t.dibayar)} dari {rp(t.jumlah)}</small></div>}
      {t.klaim_status === 'ditolak' && belum && <p className="banner bad">Pembayaran terakhir belum bisa diterima{t.klaim_alasan ? `: ${t.klaim_alasan}` : ''}. Silakan kirim lagi.</p>}
      <div className="row-actions">
        {belum && !diperiksa && buka !== 'bayar' && <button ref={tombolBayar} className="primary" onClick={() => setBuka('bayar')}>Bayar</button>}
        <button aria-expanded={buka === 'rinci'} onClick={() => setBuka(buka === 'rinci' ? null : 'rinci')}>{buka === 'rinci' ? 'Tutup rincian' : t.dibayar > 0 ? 'Rincian dan kwitansi' : 'Rincian'}</button>
      </div>
      {buka === 'bayar' && <BayarForm t={t} onCancel={tutupBayar} onDone={() => { setBuka(null); onTerkirim(); }} />}
      {buka === 'rinci' && <Rincian t={t} />}
    </li>
  );
}

/** Kartu bayaran setahun; tagihan yang dipilih tampil di bawahnya, lengkap dengan tombol bayar dan kwitansinya. */
function KartuTahunan({ tick, onTerkirim }: { tick: number; onTerkirim: () => void }) {
  const [d, setD] = useState<(DataKartu & { tagihan: T[] }) | null>(null);
  const [tahun, setTahun] = useState<number | null>(null);
  const [pilih, setPilih] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const rinci = useRef<HTMLUListElement>(null);
  useEffect(() => {
    let live = true;
    api<DataKartu & { tagihan: T[] }>(`/keuangan/kartu${tahun ? `?tahun=${tahun}` : ''}`).then((r) => { if (live) { setD(r); setErr(''); } }).catch((e) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [tahun, tick]);
  useEffect(() => { if (pilih) rinci.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [pilih]);
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!d) return <Loading />;
  const t = d.tagihan.find((x) => x.id === pilih);
  return (
    <>
      <p className="muted">Ketuk bulan yang berwarna untuk membayar atau melihat kwitansinya.</p>
      <KartuBayaran d={d} dipilih={pilih} onPilih={setPilih} onTahun={(x) => { setPilih(null); setTahun(x); }} />
      {t && <ul className="bills kb-rinci" ref={rinci}><Kartu key={t.id} t={t} onTerkirim={onTerkirim} /></ul>}
    </>
  );
}

const TAB = [['bayar', 'Perlu dibayar'], ['kartu', 'Kartu'], ['semua', 'Semua'], ['kwitansi', 'Kwitansi']] as const;
type Tab = (typeof TAB)[number][0];

export default function Tagihan() {
  const [sp, setSp] = useSearchParams();
  const tab: Tab = TAB.find(([k]) => k === sp.get('tab'))?.[0] ?? 'bayar';
  const [page, setPage] = useState(1);
  const [d, setD] = useState<Res | null>(null);
  const [kw, setKw] = useState<Halaman<Kwitansi> | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    const gagal = (e: Error) => { if (live) setErr(e.message); };
    if (tab === 'kartu') return;
    if (tab === 'kwitansi') api<Halaman<Kwitansi>>(`/keuangan/kwitansi?page=${page}`).then((r) => { if (live) { setKw(r); setErr(''); } }).catch(gagal);
    else api<Res>(`/keuangan/tagihan?page=${page}${tab === 'bayar' ? '&status=belum_lunas' : ''}`).then((r) => { if (live) { setD(r); setErr(''); } }).catch(gagal);
    return () => { live = false; };
  }, [page, tick, tab]);
  useRealtime(['keuangan', 'cuti', 'ujian', 'siswa'], () => setTick((x) => x + 1));
  const pindah = (x: Tab) => { setPage(1); setMsg(''); setD(null); setKw(null); setSp(x === 'bayar' ? {} : { tab: x }, { replace: true }); };
  const isi = tab === 'kwitansi' ? kw : d;
  const terkirim = () => { setMsg('Terima kasih. Pembayaran Anda akan diperiksa admin, lalu kwitansinya muncul di tab Kwitansi.'); setTick((x) => x + 1); window.scrollTo({ top: 0 }); };
  return (
    <section>
      <h1>Tagihan</h1>
      <div className="tabs tab-isi" role="tablist" aria-label="Tagihan dan kwitansi">
        {TAB.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => pindah(k)}>{l}</button>)}
      </div>
      {msg && <p className="banner good" role="status">{msg}</p>}
      {tab === 'kartu' ? <KartuTahunan tick={tick} onTerkirim={terkirim} /> : err ? <p className="error" role="alert">{err}</p> : !isi ? <Loading /> : tab === 'kwitansi' ? (
        kw!.items.length === 0 ? <Kosong judul="Belum ada kwitansi">Kwitansi muncul di sini setelah admin menerima pembayaran Anda.</Kosong> : (
          <ul className="kw-daftar">{kw!.items.map((k) => (
            <li key={k.id}><span>{k.dibatalkan ? <s>{rp(k.jumlah)}</s> : <strong>{rp(k.jumlah)}</strong>}{k.deskripsi}<small className="muted">{tgl(k.tanggal)}, {METODE_LABEL[k.metode as MetodeBayar] ?? k.metode}{k.dibatalkan && ', dibatalkan'}</small></span><button onClick={() => lihatKwitansi(k)}>Lihat kwitansi</button></li>
          ))}</ul>
        )
      ) : (
        <>
          {tab === 'bayar' && d!.total > 0 && <div className="bill-total"><span>Total yang perlu dibayar</span><strong>{rp(d!.total_sisa)}</strong>{d!.telat_n > 0 && <span className="error">{d!.telat_n} tagihan terlambat, {rp(d!.telat_sisa)}</span>}</div>}
          {d!.items.length === 0 && (tab === 'bayar' ? <Kosong judul="Semua tagihan sudah lunas">Tagihan baru muncul di sini begitu dibuat admin.</Kosong> : <Kosong judul="Belum ada tagihan">Tagihan biaya kursus, buku, dan ujian muncul di sini begitu dibuat admin.</Kosong>)}
          <ul className="bills">{d!.items.map((t) => <Kartu key={t.id} t={t} onTerkirim={terkirim} />)}</ul>
        </>
      )}
      {isi && <Hal d={isi} onPage={setPage} />}
    </section>
  );
}
