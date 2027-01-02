import { konfirmasiUang } from '../components/konfirmasiUang';
import { dariPayroll, KATEGORI_PENGELUARAN, SUMBER_KAS, type KategoriPengeluaran, type SumberKas } from '@ecc/shared';
import { hariIniWib, InputRupiah, prepareBukti, rupiah as rp, tgl, tglJam, useRealtime } from '@ecc/ui';
import { Eye } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, apiBlob } from '../api';
import AdaPersetujuan from '../components/AdaPersetujuan';
import Aksi from '../components/Aksi';
import Field from '../components/Field';
import { bulanPendek, Peringkat, Stat } from '../components/Grafik';
import { FormKoreksi, LABEL_KOREKSI } from '../components/Koreksi';
import IsiPembelian, { type IsiBeli } from '../components/IsiPembelian';
import Kosong, { BarisKosong } from '../components/Kosong';
import Loading from '../components/Loading';
import SetujuiSemua from '../components/SetujuiSemua';
import { Drawer, ui } from '../components/Ui';
import { useAuth } from '../auth';
import { useForm } from '../form';
import { ketBuku, labelKategori } from '../kas';
import { dariUrl, Pager, Potong, SearchBox, usePaged } from '../paging';
import { useLookups } from './Lookups';

interface P { id: string; nomor: string; kategori: KategoriPengeluaran; program_id: number | null; program: string | null; keterangan: string; penerima: string | null; jumlah: number; sumber: SumberKas; status: string; alasan: string | null; requested_by_name: string | null; created_at: string; decided_by_name: string | null; decided_at: string | null; dibayar: number | null; tanggal_bayar: string | null; lampiran: number; milik: boolean; besar: boolean; boleh_putus: boolean; boleh_bayar: boolean; boleh_batal: boolean; boleh_lampir: boolean }
interface Bayar { id: string; jumlah: number; sumber: SumberKas; tanggal: string; tanggal_buku: string; catatan: string | null; dicatat_oleh: string | null; jenis_koreksi: string | null; pemulihan: boolean; dibatalkan: boolean; menunggu_koreksi: boolean }
interface Rinci extends P { bayar: Bayar[]; bukti: { id: string; nama: string; oleh: string | null }[]; boleh_koreksi: boolean; pembelian: { items: IsiBeli[]; biaya_lain?: number; ditutup: boolean } | null }
interface Hak { batas: number; canCreate: boolean; canRingkas: boolean; wajib_program: boolean }
type Isian = { kategori: string; jumlah: string; sumber: string; keterangan: string; penerima: string; program_id: string };

/** Kuning = masih ada yang harus dikerjakan, hijau = selesai. */
const STATUS: Record<string, [string, string]> = { pending: ['Menunggu persetujuan', 'pending'], approved: ['Belum dibayar', 'pending'], paid: ['Sudah dibayar', 'approved'], rejected: ['Ditolak', 'rejected'], cancelled: ['Dibatalkan', 'cancelled'] };
const KATEGORI = Object.entries(KATEGORI_PENGELUARAN) as [KategoriPengeluaran, string][];
const SUMBER = Object.entries(SUMBER_KAS) as [SumberKas, string][];

/** Mengirim lampiran setelah pengeluarannya tersimpan. Gagal mengirim lampiran tidak membatalkan pengeluarannya. */
export async function kirimLampiran(id: string, file: File) {
  await api(`/pengeluaran/${id}/bukti`, { method: 'POST', body: JSON.stringify({ bukti: await prepareBukti(file) }) });
}

function FormPengeluaran({ awal, hak, onDone, onBatal }: { awal?: Isian; hak: Hak; onDone: () => void; onBatal: () => void }) {
  const fm = useForm(), lk = useLookups();
  const [f, setF] = useState<Isian>(awal ?? { kategori: '', jumlah: '', sumber: '', keterangan: '', penerima: '', program_id: '' });
  const [file, setFile] = useState<File | null>(null);
  const set = (k: keyof Isian) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="panel stack" noValidate onSubmit={fm.submit(async () => {
      if (!(await konfirmasiUang({ title: 'Ajukan pengeluaran ini?', untuk: f.keterangan, baris: [['Jumlah', rp(Number(f.jumlah)), true], ['Jenis', labelKategori(f.kategori)], ['Uangnya dari', SUMBER_KAS[f.sumber as SumberKas]], !!f.penerima && ['Dibayar kepada', f.penerima]], catatan: 'Uangnya dibayar setelah disetujui.', confirmLabel: 'Ajukan' }))) return;
      const { id } = await api<{ id: string }>('/pengeluaran', { method: 'POST', body: JSON.stringify({ ...f, jumlah: Number(f.jumlah), penerima: f.penerima || undefined, program_id: f.program_id ? Number(f.program_id) : null }) });
      let gagal = '';
      if (file) await kirimLampiran(id, file).catch((e) => { gagal = (e as Error).message; });
      if (gagal) ui.toast(`Pengeluaran diajukan, tetapi notanya belum terkirim: ${gagal} Tambahkan lagi dari rinciannya.`, 'error'); else ui.toast('Pengeluaran diajukan. Bayar setelah disetujui.');
      onDone();
    })}>
      <h2 style={{ margin: 0 }}>Ajukan pengeluaran</h2>
      <Field label="Untuk apa *" name="keterangan" error={fm.errors.keterangan}><input required minLength={3} maxLength={200} placeholder="mis. Tagihan listrik Desember" value={f.keterangan} onChange={set('keterangan')} /></Field>
      <div className="grid2">
        <Field label="Jumlah (Rp) *" name="jumlah" hint={Number(f.jumlah) >= hak.batas ? `Mulai ${rp(hak.batas)} disetujui Principal, Admin, atau SA` : undefined} error={fm.errors.jumlah}><InputRupiah min={1} required value={f.jumlah} onChange={(jumlah) => setF({ ...f, jumlah })} /></Field>
        <Field label="Jenis *" name="kategori" hint="Gaji dan THR masuk sendiri dari Payroll. Pembelian buku diajukan di menu Buku" error={fm.errors.kategori}><select required value={f.kategori} onChange={set('kategori')}><option value="">Pilih jenis</option>{KATEGORI.filter(([k]) => !dariPayroll(k) && k !== 'buku').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Uangnya dari *" name="sumber" hint={f.sumber === 'loket' ? 'Ikut dihitung saat tutup buku' : undefined} error={fm.errors.sumber}><select required value={f.sumber} onChange={set('sumber')}><option value="">Pilih asal uang</option>{SUMBER.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label={hak.wajib_program ? 'Program *' : 'Program'} name="program_id" error={fm.errors.program_id}><select required={hak.wajib_program} value={f.program_id} onChange={set('program_id')}><option value="">{hak.wajib_program ? 'Pilih program' : 'Umum, semua program'}</option>{lk.programs.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select></Field>
        <Field label="Dibayar kepada" name="penerima" error={fm.errors.penerima}><input maxLength={100} placeholder="mis. Toko Sinar" value={f.penerima} onChange={set('penerima')} /></Field>
        <Field label="Nota atau tagihan" name="bukti" hint="Foto atau PDF, boleh menyusul"><input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
      </div>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Ajukan</button><button type="button" onClick={onBatal}>Batal</button></div>
    </form>
  );
}

function FormBayar({ d, onDone, onBatal }: { d: Rinci; onDone: () => void; onBatal: () => void }) {
  const fm = useForm(), { cakupan } = useAuth();
  const semua = cakupan('bayar_pengeluaran', 'create') === 'all';
  const gaji = dariPayroll(d.kategori), sisa = d.jumlah - (d.dibayar ?? 0);
  // sisa pesanan ditutup: yang ditawarkan hanya nilai buku yang datang
  const b = d.pembelian, qty = b?.items.reduce((n, i) => n + i.qty, 0) ?? 0, datang = b?.items.reduce((n, i) => n + i.diterima, 0) ?? 0;
  const nilai = b && b.items.every((i) => i.harga !== undefined) ? b.items.reduce((n, i) => n + i.diterima * i.harga!, 0) : null;
  const [f, setF] = useState({ jumlah: String(b?.ditutup && nilai ? Math.min(sisa, nilai + (b.biaya_lain ?? 0)) : sisa), sumber: d.sumber as string, tanggal: hariIniWib(), catatan: '' });
  const [file, setFile] = useState<File | null>(null);
  return (
    <form className="card-lite stack" noValidate onSubmit={fm.submit(async () => {
      if (!(await konfirmasiUang({ title: 'Catat uang keluar ini?', untuk: d.keterangan, baris: [['Disetujui', rp(d.jumlah)], (d.dibayar ?? 0) > 0 && ['Sudah dibayar', rp(d.dibayar ?? 0)], ['Dibayar sekarang', rp(Number(f.jumlah)), true], ['Uangnya dari', SUMBER_KAS[f.sumber as SumberKas]], ['Tanggal bayar', tgl(f.tanggal)], ['Sisa', rp(Math.max(0, sisa - Number(f.jumlah))), true]], confirmLabel: 'Catat pembayaran' }))) return;
      const r = await api<{ tanggal: string; tanggal_buku: string }>(`/pengeluaran/${d.id}/bayar`, { method: 'POST', body: JSON.stringify({ ...f, jumlah: Number(f.jumlah), catatan: f.catatan || undefined }) });
      let gagal = '';
      if (file) await kirimLampiran(d.id, file).catch((e) => { gagal = (e as Error).message; });
      ui.toast(gagal ? `Pembayaran dicatat, tetapi notanya belum terkirim: ${gagal}` : `Uang keluar dicatat.${ketBuku(r)}`, gagal ? 'error' : 'ok'); onDone();
    })}>
      <h4 style={{ margin: 0 }}>Catat pembayaran</h4>
      {b && datang < qty && <p className="notice" style={{ margin: 0 }}>{datang ? `Buku yang datang baru ${datang} dari ${qty}${nilai !== null ? `, senilai ${rp(nilai)}${b.biaya_lain ? ` di luar ongkir ${rp(b.biaya_lain)}` : ''}` : ''}.` : 'Bukunya belum ada yang datang.'} {b.ditutup ? 'Sisa pesanannya sudah ditutup.' : 'Cocokkan dengan nota penjual sebelum membayar.'}</p>}
      <div className="grid2">
        <Field label="Jumlah yang dibayar (Rp) *" name="jumlah" hint={gaji ? 'Gaji dan THR dibayar sekaligus' : `Paling banyak ${rp(sisa)}`} error={fm.errors.jumlah}><InputRupiah min={1} max={sisa} disabled={gaji} required value={f.jumlah} onChange={(jumlah) => setF({ ...f, jumlah })} /></Field>
        <Field label="Tanggal bayar *" name="tanggal" error={fm.errors.tanggal}><input type="date" required max={hariIniWib()} value={f.tanggal} onChange={(e) => setF({ ...f, tanggal: e.target.value })} /></Field>
        {semua && <Field label="Uangnya dari *" name="sumber" error={fm.errors.sumber}><select value={f.sumber} onChange={(e) => setF({ ...f, sumber: e.target.value })}>{SUMBER.filter(([k]) => !dariPayroll(d.kategori) || k !== 'loket').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>}
        <Field label="Catatan" name="catatan" error={fm.errors.catatan}><input maxLength={300} value={f.catatan} onChange={(e) => setF({ ...f, catatan: e.target.value })} /></Field>
        {d.boleh_lampir && <Field label="Nota" name="bukti" hint="Foto atau PDF, boleh menyusul"><input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>}
      </div>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Simpan pembayaran</button><button type="button" onClick={onBatal}>Batal</button></div>
    </form>
  );
}

function Lampiran({ d, onChanged }: { d: Rinci; onChanged: () => void }) {
  const [buka, setBuka] = useState<{ id: string; url: string; tipe: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { if (buka) URL.revokeObjectURL(buka.url); }, [buka]);
  const lihat = async (id: string) => {
    if (buka?.id === id) return setBuka(null);
    try { const b = await apiBlob(`/pengeluaran/${d.id}/bukti/${id}`); setBuka({ id, url: URL.createObjectURL(b), tipe: b.type }); } catch { ui.toast('Nota tidak dapat dimuat.', 'error'); }
  };
  const tambah = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try { await kirimLampiran(d.id, f); ui.toast('Nota ditambahkan.'); onChanged(); } catch (e) { ui.toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  if (dariPayroll(d.kategori) || (!d.bukti.length && !d.boleh_lampir)) return null;
  return (
    <>
      <h3 style={{ margin: 0 }}>Nota</h3>
      {d.bukti.length === 0 && <p className="muted" style={{ margin: 0 }}>Belum ada nota.</p>}
      {d.bukti.map((b) => <div key={b.id} className="klaim-row"><div className="toolbar"><span>{b.nama}<br /><small className="muted">{b.oleh ?? '-'}</small></span><button onClick={() => lihat(b.id)}>{buka?.id === b.id ? 'Sembunyikan' : 'Lihat nota'}</button></div>
        {buka?.id === b.id && (buka.tipe === 'application/pdf' ? <a href={buka.url} target="_blank" rel="noreferrer">Buka nota (PDF)</a> : <img className="bukti" src={buka.url} alt={`Nota ${b.nama}`} />)}</div>)}
      {d.boleh_lampir && d.bukti.length < 5 && <Field label="Tambah nota" name="nota" hint="Foto atau PDF, maksimal 5"><input type="file" disabled={busy} accept="image/jpeg,image/png,application/pdf" onChange={(e) => { tambah(e.target.files?.[0]); e.target.value = ''; }} /></Field>}
    </>
  );
}

export function RincianPengeluaran({ id, onChanged, onUlang }: { id: string; onChanged: () => void; onUlang?: (x: Isian) => void }) {
  const [d, setD] = useState<Rinci | null>(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const [buka, setBuka] = useState<string | null>(null); // 'bayar', atau id pembayaran yang dikoreksi
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Rinci>(`/pengeluaran/${id}`).then((x) => { setD(x); setErr(''); }).catch((e) => setErr(e.message)); }, [id, tick]);
  const segar = () => { setBuka(null); setTick((t) => t + 1); onChanged(); };
  useRealtime(['pengeluaran', 'keuangan'], () => setTick((t) => t + 1));
  if (!d) return <div className="panel">{err ? <p className="error" role="alert">{err}</p> : <Loading />}</div>;
  const kirim = async (path: string, body: object, ok: string) => {
    setBusy(true);
    try { await api(`/pengeluaran/${id}/${path}`, { method: 'POST', body: JSON.stringify(body) }); ui.toast(ok); segar(); } catch (e) { ui.toast((e as Error).message, 'error'); setTick((t) => t + 1); } finally { setBusy(false); }
  };
  const setuju = async () => { if (await konfirmasiUang({ title: 'Setujui pengeluaran ini?', untuk: d.keterangan, baris: [['Jumlah', rp(d.jumlah), true], ['Jenis', labelKategori(d.kategori)], ['Uangnya dari', SUMBER_KAS[d.sumber]], !!d.penerima && ['Dibayar kepada', d.penerima], ['Diajukan', d.requested_by_name ?? '-']], confirmLabel: 'Setujui' })) kirim('decide', { decision: 'approve' }, 'Pengeluaran disetujui dan siap dibayar.'); };
  const tolak = async () => { const reason = await ui.ask({ title: 'Tolak pengeluaran ini?', message: `${d.keterangan}, ${rp(d.jumlah)}`, label: 'Alasan penolakan', required: true, confirmLabel: 'Tolak', danger: true }); if (reason) kirim('decide', { decision: 'reject', reason }, 'Pengeluaran ditolak.'); };
  const batal = async () => { const alasan = await ui.ask({ title: 'Batalkan pengeluaran ini?', message: `${d.keterangan}, ${rp(d.jumlah)}`, label: 'Alasan', required: !d.milik, confirmLabel: 'Batalkan pengeluaran', danger: true }); if (alasan !== null) kirim('cancel', { alasan }, 'Pengeluaran dibatalkan.'); };
  const [l, c] = STATUS[d.status] ?? [d.status, ''];
  return (
    <div className="panel stack">
      <div><h2 style={{ margin: 0 }}>{d.keterangan} <span className={`status ${c}`}>{l}</span></h2><span className="muted">{d.nomor}</span></div>
      <div className="card-lite">
        <div className="tg-angka"><div className="utama"><span>{d.status === 'pending' ? 'Diajukan' : 'Disetujui'}</span><b>{rp(d.jumlah)}</b></div>{d.dibayar !== null && d.bayar.length > 0 && <div><span>Dibayar</span><b>{rp(d.dibayar)}</b></div>}</div>
        <span>{labelKategori(d.kategori)}, dari {SUMBER_KAS[d.sumber]}{d.program && `, program ${d.program}`}{d.penerima && `, kepada ${d.penerima}`}</span>
        <small className="muted">Diajukan {d.requested_by_name ?? '-'}, {tglJam(d.created_at)}{d.decided_by_name && `. ${d.status === 'rejected' ? 'Ditolak' : 'Disetujui'} ${d.decided_by_name}, ${tglJam(d.decided_at)}`}</small>
        {d.alasan && <span>Alasan: {d.alasan}</span>}
      </div>
      {d.status === 'pending' && !d.boleh_putus && <p className="muted" style={{ margin: 0 }}>Menunggu disetujui {dariPayroll(d.kategori) ? 'Principal atau SA' : d.besar ? 'Principal, Admin, atau SA' : 'HR & Keuangan, Principal, Admin, atau SA'}. Uangnya jangan dibayarkan dulu.</p>}
      <div className="actions">
        {d.boleh_putus && <><button className="primary" disabled={busy} onClick={setuju}>Setujui</button><button className="danger" disabled={busy} onClick={tolak}>Tolak</button></>}
        {d.boleh_bayar && <button className="primary" aria-expanded={buka === 'bayar'} onClick={() => setBuka(buka === 'bayar' ? null : 'bayar')}>Catat pembayaran</button>}
        {onUlang && d.milik && !dariPayroll(d.kategori) && d.kategori !== 'buku' && ['rejected', 'cancelled'].includes(d.status) && <button onClick={() => onUlang({ kategori: d.kategori, jumlah: String(d.jumlah), sumber: d.sumber, keterangan: d.keterangan, penerima: d.penerima ?? '', program_id: String(d.program_id ?? '') })}>Ajukan lagi</button>}
        {d.boleh_batal && <button className="danger" disabled={busy} onClick={batal}>Batalkan</button>}
      </div>
      {buka === 'bayar' && d.boleh_bayar && <FormBayar d={d} onDone={segar} onBatal={() => setBuka(null)} />}
      {d.pembelian && <IsiPembelian {...d.pembelian} />}
      {d.bayar.length > 0 && <>
        <h3 style={{ margin: 0 }}>Uang keluar</h3>
        {d.bayar.map((b) => <div key={b.id} className="klaim-row"><div className="toolbar"><span>{b.dibatalkan ? <s>{rp(b.jumlah)}</s> : <strong>{rp(b.jumlah)}</strong>}, {SUMBER_KAS[b.sumber]}, {tgl(b.tanggal)} {b.dibatalkan && <span className="status cancelled">Dikoreksi</span>}{b.menunggu_koreksi && <span className="status pending">Koreksi menunggu</span>}<br />
          <small className="muted">{b.jumlah < 0 ? LABEL_KOREKSI[b.jenis_koreksi ?? ''] : `Dicatat ${b.dicatat_oleh ?? '-'}`}{b.catatan && `. ${b.catatan}`}{ketBuku(b) && `. Masuk buku ${tgl(b.tanggal_buku)}`}</small></span>
          {d.boleh_koreksi && !b.pemulihan && (b.jumlah > 0 || b.jenis_koreksi === 'uang_kembali') && !b.dibatalkan && !b.menunggu_koreksi && <button aria-expanded={buka === b.id} onClick={() => setBuka(buka === b.id ? null : b.id)}>Koreksi</button>}</div>
          {buka === b.id && <FormKoreksi u={{ id: b.id, jumlah: b.jumlah, cara: b.sumber, tanggal: b.tanggal, dari: 'pengeluaran' }} onDone={segar} onBatal={() => setBuka(null)} />}</div>)}
      </>}
      <Lampiran d={d} onChanged={() => setTick((t) => t + 1)} />
    </div>
  );
}

/** Isi tab Pengeluaran di halaman Persetujuan. */
export function PengeluaranMenunggu() {
  const list = usePaged<P>('/pengeluaran', { status: 'pending', pageSize: '50' });
  const [sel, setSel] = useState<string | null>(null);
  const rows = list.items.filter((x) => x.boleh_putus);
  return (
    <section className="panel stack">
      <SetujuiSemua dasar="/pengeluaran" benda="pengeluaran" akibat="Setelah disetujui, uangnya boleh dibayarkan." topik={['pengeluaran']} versi={list.data} onSelesai={list.reload} />
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {!list.data ? <Loading /> : !rows.length && <Kosong judul="Tidak ada pengeluaran yang menunggu Anda">Pengeluaran diajukan dari menu Pengeluaran, lalu dibayar setelah disetujui.</Kosong>}
      <Potong rows={rows}>{(isi, pager) => <>{isi.map((x) => <div key={x.id} className="klaim-row"><div className="toolbar"><span><strong>{rp(x.jumlah)}</strong>, {x.keterangan}<br /><small className="muted">{labelKategori(x.kategori)}, dari {SUMBER_KAS[x.sumber]}{x.program && `, ${x.program}`}. Diajukan {x.requested_by_name ?? '-'}, {tglJam(x.created_at)}{x.lampiran > 0 && `. ${x.lampiran} nota`}</small></span><button onClick={() => setSel(x.id)}>Periksa</button></div></div>)}{pager}</>}</Potong>
      {sel && <Drawer onClose={() => setSel(null)}><RincianPengeluaran id={sel} onChanged={() => { setSel(null); list.reload(); }} /></Drawer>}
    </section>
  );
}

function Ringkas({ versi }: { versi: unknown }) {
  const [bulan, setBulan] = useState(hariIniWib().slice(0, 7));
  const [d, setD] = useState<{ bulan: string; total: number; per_kategori: { kategori: string; total: number }[]; belum_dibayar: { n: number; total: number } } | null>(null);
  useEffect(() => { let live = true; api<NonNullable<typeof d>>(`/pengeluaran/ringkas?bulan=${bulan}`).then((x) => { if (live) setD(x); }).catch(() => {}); return () => { live = false; }; }, [bulan, versi]);
  if (!d) return null;
  return (
    <>
      <div className="toolbar"><h2 style={{ margin: 0 }}>Uang keluar {bulanPendek(d.bulan)}</h2><label className="inline">Bulan <input type="month" value={bulan} onChange={(e) => e.target.value && setBulan(e.target.value)} /></label></div>
      <div className="stats rapat"><Stat label="Sudah dibayar" value={rp(d.total)} /><Stat label="Disetujui, belum dibayar" value={rp(d.belum_dibayar.total)} hint={`${d.belum_dibayar.n} pengeluaran`} /></div>
      {d.per_kategori.length > 0 && <details className="panel"><summary>Rincian per jenis</summary><Peringkat tulis={rp} kosong="Belum ada pengeluaran." data={d.per_kategori.map((x) => ({ label: labelKategori(x.kategori), nilai: x.total }))} /></details>}
    </>
  );
}

export default function Pengeluaran() {
  const [status, setStatus] = useState(dariUrl('status'));
  const [kategori, setKategori] = useState('');
  const list = usePaged<P, Hak>('/pengeluaran', { ...(status ? { status } : {}), ...(kategori ? { kategori } : {}) }, dariUrl('q'));
  const [sel, setSel] = useState<string | null>(null);
  const [form, setForm] = useState<'baru' | Isian | null>(null);
  const hak = list.data;
  const tutup = () => setForm(null), selesai = () => { setForm(null); list.reload(); };
  const saring = !!(list.q || status || kategori);
  return (
    <section className="stack">
      <AdaPersetujuan jenis="pengeluaran" isi="pengeluaran" />
      {hak?.canRingkas && <Ringkas versi={list.data} />}
      {list.error && <p className="error" role="alert">{list.error}</p>}
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari keterangan / nomor / penerima…" />
        <div className="actions">
          <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Semua status</option>{Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
          <select aria-label="Filter jenis" value={kategori} onChange={(e) => setKategori(e.target.value)}><option value="">Semua jenis</option>{KATEGORI.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          {hak?.canCreate && <button className="primary" onClick={() => setForm('baru')}>Ajukan pengeluaran</button>}
        </div>
      </div>
      <div className="panel">
        <table data-kartu="Keterangan,Jumlah,Status">
          <thead><tr><th>Keterangan</th><th>Jenis</th><th>Jumlah</th><th>Uang dari</th><th>Status</th><th>Diajukan</th><th className="kol-aksi">Aksi</th></tr></thead>
          <tbody>
            {list.data && !list.items.length && <BarisKosong kolom={7} judul={saring ? 'Tidak ada yang cocok' : 'Belum ada pengeluaran'} {...(hak?.canCreate && !saring ? { tombol: 'Ajukan pengeluaran', onClick: () => setForm('baru') } : {})}>{saring ? 'Ubah kata pencarian atau saringannya.' : 'Ajukan dulu, tunggu disetujui, baru uangnya dibayarkan.'}</BarisKosong>}
            {list.items.map((x) => { const [l, c] = STATUS[x.status] ?? [x.status, '']; return (
              <tr key={x.id} className={['rejected', 'cancelled'].includes(x.status) ? 'dim' : ''}>
                <td>{x.keterangan}<br /><small className="muted">{x.nomor}{x.program && `, ${x.program}`}</small></td><td>{labelKategori(x.kategori)}</td>
                <td className="nw">{rp(x.status === 'paid' ? x.dibayar ?? x.jumlah : x.jumlah)}</td><td>{SUMBER_KAS[x.sumber]}</td>
                <td><span className={`status ${c}`}>{l}</span>{x.status === 'paid' && !x.lampiran && !dariPayroll(x.kategori) && <><br /><small className="muted">belum ada nota</small></>}</td>
                <td>{x.requested_by_name ?? '-'}<br /><small className="muted">{tgl(x.created_at)}</small></td>
                <td><div className="actions"><Aksi ikon={Eye} label="Lihat rincian" onClick={() => setSel(x.id)} /></div></td>
              </tr>); })}
          </tbody>
        </table>
        <Pager data={list.data} onPage={list.setPage} />
      </div>
      {sel && <Drawer isian onClose={() => setSel(null)}><RincianPengeluaran id={sel} onChanged={list.reload} onUlang={hak?.canCreate ? (x) => { setSel(null); setForm(x); } : undefined} /></Drawer>}
      {form && hak && <Drawer isian onClose={tutup}><FormPengeluaran awal={form === 'baru' ? undefined : form} hak={hak} onDone={selesai} onBatal={tutup} /></Drawer>}
    </section>
  );
}
