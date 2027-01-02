import { konfirmasiUang } from '../components/konfirmasiUang';
import { SUMBER_KAS, type SumberKas } from '@ecc/shared';
import { hariIniWib, InputRupiah, rupiah as rp, tgl, tglJam, useRealtime } from '@ecc/ui';
import { Eye, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import Aksi from '../components/Aksi';
import Field from '../components/Field';
import IsiPembelian, { type IsiBeli } from '../components/IsiPembelian';
import { BarisKosong } from '../components/Kosong';
import Loading from '../components/Loading';
import { Drawer, ui } from '../components/Ui';
import { useForm } from '../form';
import { Pager, SearchBox, usePaged } from '../paging';
import { useLookups } from './Lookups';
import { kirimLampiran } from './Pengeluaran';

interface B { id: string; pengeluaran_id: string; nomor: string; program_id: number; program: string; pemasok: string; judul: string; sumber: SumberKas; status: string; uang: string; alasan: string | null; catatan: string | null; ditutup_alasan: string | null; ditutup_oleh_nama: string | null; requested_by_name: string | null; created_at: string; dipesan: number; diterima: number; jumlah?: number; biaya_lain?: number; milik: boolean; boleh_terima: boolean; boleh_batal: boolean; boleh_tutup: boolean; boleh_batal_terima: boolean }
interface Terima { id: string; tanggal: string; catatan: string | null; dicatat_oleh: string | null; created_at: string; dibatalkan_alasan: string | null; dibatalkan_at: string | null; dibatalkan_oleh_nama: string | null; items: { judul: string; qty: number }[] }
interface Rinci extends B { items: IsiBeli[]; penerimaan: Terima[] }
interface Pilihan { id: string; judul: string; penerbit: string; program_id: number; level: string | null; stok: number; harga_beli: number | null }
interface BarisBeli { buku_id: string; qty: string; harga: string }
interface Isian { program_id: string; pemasok: string; sumber: string; biaya_lain: string; catatan: string; items: BarisBeli[] }

const STATUS: Record<string, [string, string]> = { menunggu: ['Menunggu persetujuan', 'pending'], dipesan: ['Menunggu buku datang', 'pending'], sebagian: ['Datang sebagian', 'pending'], diterima: ['Sudah datang semua', 'approved'], ditutup: ['Ditutup, tidak lengkap', 'cancelled'], ditolak: ['Ditolak', 'rejected'], batal: ['Dibatalkan', 'cancelled'] };
const SUMBER = Object.entries(SUMBER_KAS) as [SumberKas, string][];
const Lencana = ({ s }: { s: string }) => <span className={`status ${STATUS[s]?.[1] ?? ''}`}>{STATUS[s]?.[0] ?? s}</span>;
const KOSONG: BarisBeli = { buku_id: '', qty: '', harga: '' };

function FormBeli({ awal, onDone, onBatal }: { awal?: Isian; onDone: () => void; onBatal: () => void }) {
  const fm = useForm(), lk = useLookups();
  const [buku, setBuku] = useState<Pilihan[] | null>(null);
  const [f, setF] = useState<Isian>(awal ?? { program_id: '', pemasok: '', sumber: '', biaya_lain: '0', catatan: '', items: [KOSONG] });
  const [file, setFile] = useState<File | null>(null);
  useEffect(() => { api<{ items: Pilihan[] }>('/pembelian-buku/pilihan').then((d) => setBuku(d.items)).catch(fm.fail); }, []);
  const program = f.program_id || (lk.programs.length === 1 ? String(lk.programs[0]!.value) : '');
  const ada = (buku ?? []).filter((b) => b.program_id === Number(program));
  const penerbit = [...new Set(ada.map((b) => b.penerbit))].filter((x) => x !== 'Belum diisi').sort();
  const ubah = (n: number, x: Partial<BarisBeli>) => setF((s) => ({ ...s, items: s.items.map((i, k) => (k === n ? { ...i, ...x } : i)) }));
  const total = f.items.reduce((n, i) => n + (Number(i.qty) || 0) * (Number(i.harga) || 0), Number(f.biaya_lain) || 0);
  return (
    <form className="panel stack" noValidate onSubmit={fm.submit(async () => {
      if (!(await konfirmasiUang({ title: 'Ajukan pembelian ini?', untuk: `Dari ${f.pemasok}`, baris: [...f.items.map((i) => [`${ada.find((b) => b.id === i.buku_id)?.judul ?? '-'} x ${i.qty}`, rp(Number(i.qty) * Number(i.harga))] as const), Number(f.biaya_lain) > 0 && ['Ongkir dan biaya lain', rp(Number(f.biaya_lain))], ['Total', rp(total), true], ['Uangnya dari', SUMBER_KAS[f.sumber as SumberKas]]], catatan: 'Pesan bukunya setelah disetujui.', confirmLabel: 'Ajukan' }))) return;
      const r = await api<{ pengeluaran_id: string }>('/pembelian-buku', { method: 'POST', body: JSON.stringify({ program_id: Number(program), pemasok: f.pemasok, sumber: f.sumber, biaya_lain: Number(f.biaya_lain || 0), catatan: f.catatan || undefined, items: f.items.map((i) => ({ buku_id: i.buku_id, qty: Number(i.qty), harga: Number(i.harga) })) }) });
      let gagal = '';
      if (file) await kirimLampiran(r.pengeluaran_id, file).catch((e) => { gagal = (e as Error).message; });
      ui.toast(gagal ? `Pembelian diajukan, tetapi notanya belum terkirim: ${gagal} Tambahkan lagi dari menu Pengeluaran.` : 'Pembelian diajukan. Pesan bukunya setelah disetujui.', gagal ? 'error' : 'ok'); onDone();
    })}>
      <div><h2 style={{ margin: 0 }}>Ajukan pembelian buku</h2><span className="muted">Uangnya disetujui di Pengeluaran. Stok bertambah saat bukunya dicatat datang.</span></div>
      <div className="grid2">
        <Field label="Program *" name="program_id" error={fm.errors.program_id}><select required value={program} onChange={(e) => setF({ ...f, program_id: e.target.value, items: [KOSONG] })}><option value="">Pilih program</option>{lk.programs.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select></Field>
        <Field label="Dibeli dari *" name="pemasok" error={fm.errors.pemasok}><input required minLength={2} maxLength={100} list="pemasok-buku" placeholder="Penerbit atau toko" value={f.pemasok} onChange={(e) => setF({ ...f, pemasok: e.target.value })} /></Field>
      </div>
      <datalist id="pemasok-buku">{penerbit.map((x) => <option key={x} value={x} />)}</datalist>
      <h3 style={{ margin: 0 }}>Buku</h3>
      {!program ? <p className="muted" style={{ margin: 0 }}>Pilih programnya dulu.</p> : !buku ? !fm.error && <Loading /> : <>
        {f.items.map((i, n) => (
          <div key={n} className="card-lite beli-baris">
            <Field label={`Judul ${n + 1} *`} name={`buku-${n}`} error={fm.errors[`buku-${n}`]}><select required value={i.buku_id} onChange={(e) => { const b = ada.find((x) => x.id === e.target.value); ubah(n, { buku_id: e.target.value, harga: b?.harga_beli ? String(b.harga_beli) : '' }); }}>
              <option value="">Pilih buku</option>{ada.filter((b) => b.id === i.buku_id || !f.items.some((x) => x.buku_id === b.id)).map((b) => <option key={b.id} value={b.id}>{b.judul}{b.level && ` (${b.level})`}, stok {b.stok}</option>)}</select></Field>
            <Field label="Jumlah *" name={`qty-${n}`} error={fm.errors[`qty-${n}`]}><input type="number" required min={1} max={10000} step={1} value={i.qty} onChange={(e) => ubah(n, { qty: e.target.value })} /></Field>
            <Field label="Harga beli per buku (Rp) *" name={`harga-${n}`} error={fm.errors[`harga-${n}`]}><InputRupiah required max={10_000_000} value={i.harga} onChange={(harga) => ubah(n, { harga })} /></Field>
            {f.items.length > 1 && <Aksi ikon={Trash2} label={`Hapus judul ${n + 1}`} bahaya onClick={() => setF((s) => ({ ...s, items: s.items.filter((_, k) => k !== n) }))} />}
          </div>))}
        {f.items.length < ada.length && <div><button type="button" onClick={() => setF((s) => ({ ...s, items: [...s.items, KOSONG] }))}><Plus size={16} aria-hidden /> Tambah judul</button></div>}
        {!ada.length && <p className="muted" style={{ margin: 0 }}>Program ini belum punya buku aktif. Tambahkan dulu di tab Daftar buku.</p>}
      </>}
      {fm.errors.items && <p className="error" role="alert">{fm.errors.items}</p>}
      <div className="grid2">
        <Field label="Ongkir dan biaya lain (Rp)" name="biaya_lain" error={fm.errors.biaya_lain}><InputRupiah max={100_000_000} value={f.biaya_lain} onChange={(biaya_lain) => setF({ ...f, biaya_lain })} /></Field>
        <Field label="Uangnya dari *" name="sumber" error={fm.errors.sumber}><select required value={f.sumber} onChange={(e) => setF({ ...f, sumber: e.target.value })}><option value="">Pilih asal uang</option>{SUMBER.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Nota atau penawaran" name="bukti" hint="Foto atau PDF, boleh menyusul"><input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        <Field label="Catatan" name="catatan" error={fm.errors.catatan}><input maxLength={300} value={f.catatan} onChange={(e) => setF({ ...f, catatan: e.target.value })} /></Field>
      </div>
      <p style={{ margin: 0 }}>Total <strong>{rp(total)}</strong></p>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy || !buku}>Ajukan</button><button type="button" onClick={onBatal}>Batal</button></div>
    </form>
  );
}

function FormTerima({ d, onDone, onBatal }: { d: Rinci; onDone: () => void; onBatal: () => void }) {
  const fm = useForm();
  const sisa = d.items.filter((i) => i.diterima < i.qty);
  const [isi, setIsi] = useState<Record<string, string>>(Object.fromEntries(sisa.map((i) => [i.buku_id, String(i.qty - i.diterima)])));
  const [tanggal, setTanggal] = useState(hariIniWib());
  const [catatan, setCatatan] = useState('');
  return (
    <form className="card-lite stack" noValidate onSubmit={fm.submit(async () => {
      const items = Object.entries(isi).map(([buku_id, n]) => ({ buku_id, qty: Number(n) })).filter((i) => i.qty > 0);
      if (!items.length) return fm.setErrors({ items: 'Isi jumlah minimal satu buku' });
      const n = items.reduce((x, i) => x + i.qty, 0);
      if (!(await ui.confirm({ title: `Catat ${n} buku datang?`, message: 'Stoknya langsung bertambah.', confirmLabel: 'Catat buku datang' }))) return;
      await api(`/pembelian-buku/${d.id}/terima`, { method: 'POST', body: JSON.stringify({ tanggal, catatan: catatan || undefined, items }) });
      ui.toast(`${n} buku masuk stok.`); onDone();
    })}>
      <div><h4 style={{ margin: 0 }}>Buku datang</h4><small className="muted">Hitung bukunya dulu. Isi 0 untuk judul yang belum datang.</small></div>
      <div className="grid2">
        {sisa.map((i) => <Field key={i.buku_id} label={i.judul} name={`terima-${i.buku_id}`} hint={`Ditunggu ${i.qty - i.diterima} buku`}><input type="number" min={0} max={i.qty - i.diterima} step={1} value={isi[i.buku_id] ?? ''} onChange={(e) => setIsi({ ...isi, [i.buku_id]: e.target.value })} /></Field>)}
        <Field label="Tanggal datang *" name="tanggal" error={fm.errors.tanggal}><input type="date" required max={hariIniWib()} value={tanggal} onChange={(e) => setTanggal(e.target.value)} /></Field>
        <Field label="Catatan" name="catatan" error={fm.errors.catatan}><input maxLength={300} value={catatan} onChange={(e) => setCatatan(e.target.value)} /></Field>
      </div>
      {(fm.error || fm.errors.items) && <p className="error" role="alert">{fm.error || fm.errors.items}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Simpan</button><button type="button" onClick={onBatal}>Batal</button></div>
    </form>
  );
}

function RincianBeli({ id, onChanged, onUlang }: { id: string; onChanged: () => void; onUlang?: (x: Isian) => void }) {
  const { allowed } = useAuth();
  const [d, setD] = useState<Rinci | null>(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const [buka, setBuka] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; api<Rinci>(`/pembelian-buku/${id}`).then((x) => { if (live) { setD(x); setErr(''); } }).catch((e) => live && setErr(e.message)); return () => { live = false; }; }, [id, tick]);
  useRealtime(['pembelian-buku', 'pengeluaran'], () => setTick((t) => t + 1));
  if (!d) return <div className="panel">{err ? <p className="error" role="alert">{err}</p> : <Loading />}</div>;
  const segar = () => { setBuka(false); setTick((t) => t + 1); onChanged(); };
  const kirim = async (url: string, body: object, ok: string) => { setBusy(true); try { await api(url, { method: 'POST', body: JSON.stringify(body) }); ui.toast(ok); segar(); } catch (e) { ui.toast((e as Error).message, 'error'); setTick((t) => t + 1); } finally { setBusy(false); } };
  const batal = async () => { const alasan = await ui.ask({ title: 'Batalkan pembelian ini?', message: 'Pengeluarannya ikut dibatalkan.', label: 'Alasan', confirmLabel: 'Batalkan pembelian', danger: true }); if (alasan !== null) void kirim(`/pengeluaran/${d.pengeluaran_id}/cancel`, { alasan }, 'Pembelian dibatalkan.'); };
  const tutup = async () => { const alasan = await ui.ask({ title: 'Tutup sisa pesanan?', message: `${d.dipesan - d.diterima} buku dianggap tidak akan datang. Bila uangnya kembali, catat lewat Koreksi di menu Pengeluaran.`, label: 'Alasan', required: true, minLength: 3, confirmLabel: 'Tutup sisa pesanan', danger: true }); if (alasan) void kirim(`/pembelian-buku/${id}/tutup`, { alasan }, 'Sisa pesanan ditutup.'); };
  const batalTerima = async (t: Terima) => { const alasan = await ui.ask({ title: 'Batalkan catatan buku datang?', message: `${t.items.map((i) => `${i.judul} (${i.qty})`).join(', ')}. Stoknya dikurangi lagi.`, label: 'Alasan', required: true, minLength: 3, confirmLabel: 'Batalkan catatan', danger: true }); if (alasan) void kirim(`/pembelian-buku/${id}/terima/${t.id}/batal`, { alasan }, 'Catatan dibatalkan dan stok dikurangi lagi.'); };
  return (
    <div className="panel stack">
      <div><h2 style={{ margin: 0 }}>{d.pemasok} <Lencana s={d.status} /></h2><span className="muted">{d.nomor}, {d.program}. Diajukan {d.requested_by_name ?? '-'}, {tglJam(d.created_at)}</span></div>
      <div className="card-lite">
        <div className="tg-angka">{d.jumlah !== undefined && <div className="utama"><span>Total</span><b>{rp(d.jumlah)}</b></div>}<div><span>Buku datang</span><b>{d.diterima} dari {d.dipesan}</b></div></div>
        {d.jumlah !== undefined && ['approved', 'paid'].includes(d.uang) && <span>{d.uang === 'paid' ? 'Uangnya sudah dibayar' : 'Uangnya belum dibayar'}, dari {SUMBER_KAS[d.sumber]}.{allowed('pengeluaran', 'read') && <> <Link to={`/pengeluaran?q=${d.nomor}`}>Buka di Pengeluaran</Link></>}</span>}
        {d.alasan && <span>Alasan: {d.alasan}</span>}{d.ditutup_alasan && <span>Sisa pesanan ditutup {d.ditutup_oleh_nama ?? '-'}: {d.ditutup_alasan}</span>}{d.catatan && <span>Catatan: {d.catatan}</span>}
      </div>
      {d.status === 'menunggu' && <p className="muted" style={{ margin: 0 }}>Menunggu disetujui di menu Persetujuan, tab Pengeluaran. Bukunya jangan dipesan dulu.</p>}
      <div className="actions">
        {d.boleh_terima && <button className="primary" aria-expanded={buka} onClick={() => setBuka(!buka)}>Catat buku datang</button>}
        {onUlang && d.milik && ['ditolak', 'batal'].includes(d.status) && <button onClick={() => onUlang({ program_id: String(d.program_id), pemasok: d.pemasok, sumber: d.sumber, biaya_lain: String(d.biaya_lain ?? 0), catatan: d.catatan ?? '', items: d.items.map((i) => ({ buku_id: i.buku_id, qty: String(i.qty), harga: String(i.harga ?? '') })) })}>Ajukan lagi</button>}
        {d.boleh_tutup && <button disabled={busy} onClick={tutup}>Tutup sisa pesanan</button>}
        {d.boleh_batal && <button className="danger" disabled={busy} onClick={batal}>Batalkan</button>}
      </div>
      {buka && d.boleh_terima && <FormTerima d={d} onDone={segar} onBatal={() => setBuka(false)} />}
      <IsiPembelian items={d.items} biaya_lain={d.biaya_lain} />
      {d.penerimaan.length > 0 && <><h3 style={{ margin: 0 }}>Buku datang</h3>
        {d.penerimaan.map((t) => <div key={t.id} className="klaim-row"><div className="toolbar"><span>{t.dibatalkan_at ? <s>{tgl(t.tanggal)}</s> : <strong>{tgl(t.tanggal)}</strong>}, {t.items.map((i) => `${i.judul} (${i.qty})`).join(', ')} {t.dibatalkan_at && <span className="status cancelled">Dibatalkan</span>}<br />
          <small className="muted">Dicatat {t.dicatat_oleh ?? '-'}{t.catatan && `. ${t.catatan}`}{t.dibatalkan_at && `. Dibatalkan ${t.dibatalkan_oleh_nama ?? '-'}: ${t.dibatalkan_alasan}`}</small></span>
          {d.boleh_batal_terima && !t.dibatalkan_at && <button disabled={busy} onClick={() => batalTerima(t)}>Batalkan catatan</button>}</div></div>)}</>}
    </div>
  );
}

export default function PembelianBuku() {
  const [status, setStatus] = useState('');
  const list = usePaged<B, { canCreate: boolean }>('/pembelian-buku', status ? { status } : {});
  const [sel, setSel] = useState<string | null>(null);
  const [form, setForm] = useState<'baru' | Isian | null>(null);
  const buat = !!list.data?.canCreate, saring = !!(list.q || status), uang = list.items.some((x) => x.jumlah !== undefined);
  return (
    <section className="stack">
      {list.error && <p className="error" role="alert">{list.error}</p>}
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari judul / penerbit / nomor…" />
        <div className="actions"><select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Semua status</option>{Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
          {buat && <button className="primary" onClick={() => setForm('baru')}>Ajukan pembelian</button>}</div></div>
      <div className="panel"><table data-kartu="Dibeli dari,Buku datang,Status">
        <thead><tr><th>Dibeli dari</th><th>Judul</th>{uang && <th>Total</th>}<th>Buku datang</th><th>Status</th><th>Diajukan</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>
          {list.data && !list.items.length && <BarisKosong kolom={uang ? 7 : 6} judul={saring ? 'Tidak ada yang cocok' : 'Belum ada pembelian buku'} {...(buat && !saring ? { tombol: 'Ajukan pembelian', onClick: () => setForm('baru') } : {})}>{saring ? 'Ubah kata pencarian atau saringannya.' : 'Ajukan bukunya, tunggu disetujui, lalu catat saat bukunya datang. Stoknya bertambah sendiri.'}</BarisKosong>}
          {list.items.map((x) => <tr key={x.id} className={['ditolak', 'batal'].includes(x.status) ? 'dim' : ''}><td>{x.pemasok}<br /><small className="muted">{x.nomor}, {x.program}</small></td><td>{x.judul}</td>{uang && <td className="nw">{rp(x.jumlah ?? 0)}</td>}<td className="nw">{x.diterima} dari {x.dipesan}</td><td><Lencana s={x.status} /></td><td>{x.requested_by_name ?? '-'}<br /><small className="muted">{tgl(x.created_at)}</small></td><td><div className="actions"><Aksi ikon={Eye} label="Lihat rincian" onClick={() => setSel(x.id)} /></div></td></tr>)}
        </tbody></table><Pager data={list.data} onPage={list.setPage} /></div>
      {sel && <Drawer isian onClose={() => setSel(null)}><RincianBeli id={sel} onChanged={list.reload} onUlang={buat ? (x) => { setSel(null); setForm(x); } : undefined} /></Drawer>}
      {form && <Drawer isian onClose={() => setForm(null)}><FormBeli awal={form === 'baru' ? undefined : form} onDone={() => { setForm(null); list.reload(); }} onBatal={() => setForm(null)} /></Drawer>}
    </section>
  );
}
