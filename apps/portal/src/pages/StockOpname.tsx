import { ALASAN_SELISIH } from '@ecc/shared';
import { tglJam, useRealtime } from '@ecc/ui';
import { Eye } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api';
import AdaPersetujuan from '../components/AdaPersetujuan';
import Aksi from '../components/Aksi';
import Field from '../components/Field';
import Kosong, { BarisKosong } from '../components/Kosong';
import Loading from '../components/Loading';
import SetujuiSemua from '../components/SetujuiSemua';
import { Drawer, ui } from '../components/Ui';
import { useForm } from '../form';
import { Pager, Potong, SearchBox, usePaged } from '../paging';
import { useLookups } from './Lookups';

interface O { id: string; program: string; status: string; alasan: string | null; created_at: string; dibuat_oleh_nama: string | null; diajukan_oleh_nama: string | null; diajukan_at: string | null; diputus_oleh_nama: string | null; diputus_at: string | null; dihitung: number; beda: number; lebih: number; kurang: number; judul: number; boleh_hitung: boolean; boleh_batal: boolean; boleh_putus: boolean }
interface Item { buku_id: string; judul: string; level: string | null; stok_sistem: number | null; stok_fisik: number | null; selisih: number | null; alasan: string | null; dihitung_oleh: string | null; dihitung_at: string | null }
interface Rinci extends O { items: Item[]; pembelian_ditunggu: number }

const STATUS: Record<string, [string, string]> = { draft: ['Sedang dihitung', 'draft'], pending: ['Menunggu persetujuan', 'pending'], selesai: ['Selesai', 'approved'], batal: ['Dibatalkan', 'cancelled'] };
const selisih = (n: number) => (n === 0 ? 'Cocok' : n > 0 ? `Lebih ${n}` : `Kurang ${-n}`);
const ringkas = (o: O) => (o.beda === 0 ? 'Semua cocok' : `${o.beda} judul berbeda${o.lebih ? `, lebih ${o.lebih} buku` : ''}${o.kurang ? `, kurang ${o.kurang} buku` : ''}`);
const Lencana = ({ s }: { s: string }) => <span className={`status ${STATUS[s]?.[1] ?? ''}`}>{STATUS[s]?.[0] ?? s}</span>;

/** Alasan yang sering dipakai, atau diketik sendiri lewat Lainnya. */
function PilihAlasan({ nilai, label, onSimpan }: { nilai: string; label: string; onSimpan: (x: string) => void }) {
  const umum = (ALASAN_SELISIH as readonly string[]).includes(nilai);
  const [lain, setLain] = useState(!!nilai && !umum);
  const [teks, setTeks] = useState(umum ? '' : nilai);
  return (
    <span className="alasan">
      <select aria-label={label} value={lain ? 'lain' : nilai} onChange={(e) => { const x = e.target.value; setLain(x === 'lain'); if (x !== 'lain') onSimpan(x); }}>
        <option value="">Pilih alasan</option>{ALASAN_SELISIH.map((x) => <option key={x}>{x}</option>)}<option value="lain">Lainnya</option>
      </select>
      {lain && <input aria-label={`${label}, ditulis sendiri`} placeholder="Tulis alasannya" maxLength={200} value={teks} onChange={(e) => setTeks(e.target.value)} onBlur={() => teks.trim() !== nilai && onSimpan(teks.trim())} />}
    </span>
  );
}

/** Satu judul. Angkanya tersimpan begitu kursor keluar dari kolom; stok di aplikasi baru tampil sesudahnya, supaya hitungannya jujur. */
function BarisHitung({ opname, x, onUbah }: { opname: string; x: Item; onUbah: (x: Item) => void }) {
  const [v, setV] = useState(x.stok_fisik === null ? '' : String(x.stok_fisik));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const mengetik = useRef(false);
  useEffect(() => { if (!mengetik.current) setV(x.stok_fisik === null ? '' : String(x.stok_fisik)); }, [x.stok_fisik]);
  const kirim = async (isi: object) => {
    setBusy(true);
    try { onUbah((await api<{ item: Item }>(`/opname-buku/${opname}/item/${x.buku_id}`, { method: 'PUT', body: JSON.stringify(isi) })).item); setErr(''); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const simpan = () => {
    mengetik.current = false;
    if (v === (x.stok_fisik === null ? '' : String(x.stok_fisik)) && !err) return;
    if (v !== '' && (!/^\d+$/.test(v) || Number(v) > 100_000)) return setErr('Isi dengan bilangan bulat');
    void kirim({ stok_fisik: v === '' ? null : Number(v) });
  };
  return (
    <li className={x.selisih ? 'beda' : ''}>
      <span className="buku"><strong>{x.judul}</strong><small className="muted">{x.level ?? '-'}</small></span>
      <input type="text" inputMode="numeric" aria-label={`Jumlah ${x.judul} di rak`} aria-invalid={err ? true : undefined} placeholder="Jumlah" value={v}
        onFocus={(e) => e.target.select()} onChange={(e) => { mengetik.current = true; setV(e.target.value.trim()); }} onBlur={simpan} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const semua = [...document.querySelectorAll<HTMLInputElement>('.hitung input[inputmode=numeric]')]; const n = semua[semua.indexOf(e.currentTarget) + 1]; if (n) n.focus(); else e.currentTarget.blur(); } }} />
      <span className="hasil" aria-live="polite">{err ? <span className="error">{err}</span> : busy ? <span className="muted">Menyimpan…</span> : x.selisih === null ? <span className="muted">Belum dihitung</span> : <><strong className={x.selisih ? 'error-teks' : ''}>{selisih(x.selisih)}</strong><small className="muted"> di aplikasi {x.stok_sistem}</small></>}</span>
      {!!x.selisih && <PilihAlasan key={x.alasan ?? ''} label={`Alasan ${x.judul}`} nilai={x.alasan ?? ''} onSimpan={(alasan) => kirim({ alasan })} />}
    </li>
  );
}

const SARING = { semua: 'Semua judul', belum: 'Belum dihitung', beda: 'Jumlahnya berbeda' } as const;

export function RincianOpname({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [d, setD] = useState<Rinci | null>(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const [q, setQ] = useState('');
  const [saring, setSaring] = useState<keyof typeof SARING>('semua');
  const [umum, setUmum] = useState('');
  const [kurangAlasan, setKurangAlasan] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; api<Rinci>(`/opname-buku/${id}`).then((x) => { if (live) { setD(x); setErr(''); } }).catch((e) => live && setErr(e.message)); return () => { live = false; }; }, [id, tick]);
  useRealtime(['opname-buku', 'pembelian-buku'], () => setTick((t) => t + 1));
  if (!d) return <div className="panel">{err ? <p className="error" role="alert">{err}</p> : <Loading />}</div>;
  const kirim = async (path: string, body: object, ok: string | ((x: any) => string)) => {
    setBusy(true);
    try { const x = await api(`/opname-buku/${id}/${path}`, { method: 'POST', body: JSON.stringify(body) }); ui.toast(typeof ok === 'string' ? ok : ok(x)); onChanged(); } catch (e) { ui.toast((e as Error).message, 'error'); } finally { setBusy(false); setTick((t) => t + 1); }
  };
  const ubah = (x: Item) => setD((s) => s && { ...s, items: s.items.map((i) => (i.buku_id === x.buku_id ? x : i)) });
  const dihitung = d.items.filter((x) => x.selisih !== null), beda = dihitung.filter((x) => x.selisih), tanpa = beda.filter((x) => !x.alasan).length, belum = d.items.length - dihitung.length;
  const ajukan = async () => {
    if (tanpa && !umum) return setKurangAlasan(true);
    if (await ui.confirm({ title: beda.length ? 'Ajukan hasil hitungan ini?' : 'Selesaikan stock opname ini?', confirmLabel: beda.length ? 'Ajukan' : 'Selesaikan', message: <><p>{dihitung.length} judul dihitung, {beda.length} berbeda.</p>{belum > 0 && <p>{belum} judul belum dihitung. Stoknya tidak akan berubah.</p>}{beda.length > 0 && <p>Stok berubah setelah disetujui.</p>}</> }))
      void kirim('ajukan', { alasan: umum || undefined }, (x: { status: string }) => (x.status === 'selesai' ? 'Stock opname selesai. Semua cocok.' : 'Hasil hitungan diajukan.'));
  };
  const batal = async () => { if (await ui.confirm({ title: 'Batalkan stock opname ini?', message: `${dihitung.length} hasil hitungan tidak dipakai, dan stok tidak berubah.`, confirmLabel: 'Batalkan stock opname', danger: true })) void kirim('cancel', {}, 'Stock opname dibatalkan.'); };
  const setuju = async () => { if (await ui.confirm({ title: 'Setujui hasil hitungan ini?', message: <><p><strong>{ringkas(d)}</strong></p><p>Stok langsung disesuaikan dengan hasil hitungan.</p></>, confirmLabel: 'Setujui' })) void kirim('decide', { decision: 'approve' }, 'Disetujui. Stok sudah disesuaikan.'); };
  const kembalikan = async () => { const reason = await ui.ask({ title: 'Kembalikan untuk dihitung ulang?', label: 'Yang perlu dihitung ulang', required: true, confirmLabel: 'Kembalikan' }); if (reason) void kirim('decide', { decision: 'reject', reason }, 'Dikembalikan untuk dihitung ulang.'); };
  const cocok = (x: Item) => `${x.judul} ${x.level ?? ''}`.toLowerCase().includes(q.trim().toLowerCase());
  const tampil = d.items.filter((x) => cocok(x) && (saring === 'semua' || (saring === 'belum' ? x.selisih === null : !!x.selisih)));
  return (
    <div className="stack">
      <div className="panel stack">
        <div><h2 style={{ margin: 0 }}>Stock opname {d.program} <Lencana s={d.status} /></h2>
          <span className="muted">Dimulai {d.dibuat_oleh_nama ?? '-'}, {tglJam(d.created_at)}{d.diajukan_at && `. Diajukan ${d.diajukan_oleh_nama ?? '-'}, ${tglJam(d.diajukan_at)}`}{d.diputus_at && d.status !== 'draft' && `. ${d.status === 'batal' ? 'Dibatalkan' : 'Disetujui'} ${d.diputus_oleh_nama ?? '-'}, ${tglJam(d.diputus_at)}`}</span></div>
        {d.status === 'draft' && d.alasan && <p className="notice" style={{ margin: 0 }}>Dikembalikan{d.diputus_oleh_nama && ` ${d.diputus_oleh_nama}`}: {d.alasan}</p>}
        {d.pembelian_ditunggu > 0 && <p className="notice" style={{ margin: 0 }}>Ada {d.pembelian_ditunggu} pembelian yang bukunya belum dicatat datang. Bila bukunya sudah ada di rak, catat dulu di tab Pembelian supaya tidak terhitung dua kali.</p>}
        {d.boleh_hitung ? <p style={{ margin: 0 }}>Hitung buku di rak, lalu ketik jumlahnya. Setiap angka langsung tersimpan, jadi boleh dilanjutkan nanti atau dikerjakan berdua.</p>
          : <p style={{ margin: 0 }}><strong>{ringkas(d)}</strong> dari {d.dihitung} judul yang dihitung.</p>}
        {(d.boleh_putus || (d.boleh_batal && !d.boleh_hitung)) && <div className="actions">
          {d.boleh_putus && <><button className="primary" disabled={busy} onClick={setuju}>Setujui</button><button disabled={busy} onClick={kembalikan}>Kembalikan</button></>}
          {d.boleh_batal && !d.boleh_hitung && <button className="danger" disabled={busy} onClick={batal}>Batalkan</button>}
        </div>}
      </div>
      <div className="toolbar"><SearchBox value={q} onChange={setQ} placeholder="Cari judul atau level…" />
        <select aria-label="Tampilkan" value={saring} onChange={(e) => setSaring(e.target.value as keyof typeof SARING)}>{Object.entries(SARING).filter(([k]) => d.boleh_hitung || k !== 'belum').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {d.boleh_hitung ? <>
        <div className="panel">{tampil.length ? <ul className="hitung">{tampil.map((x) => <BarisHitung key={x.buku_id} opname={id} x={x} onUbah={ubah} />)}</ul> : <Kosong judul="Tidak ada judul yang cocok">Ubah pencarian atau pilihannya.</Kosong>}</div>
        <div className="panel stack">
          <span><strong>{dihitung.length} dari {d.items.length} judul dihitung</strong>{beda.length > 0 && `, ${beda.length} berbeda`}</span>
          {tanpa > 0 && <div className="field"><label>Alasan untuk {tanpa} judul berbeda yang belum diisi</label><PilihAlasan label="Alasan untuk semua yang belum diisi" nilai={umum} onSimpan={setUmum} /></div>}
          {kurangAlasan && tanpa > 0 && !umum && <p className="error" role="alert" style={{ margin: 0 }}>{tanpa} judul yang berbeda belum ada alasannya.</p>}
          <div className="actions"><button className="primary" disabled={busy || !dihitung.length} onClick={ajukan}>{beda.length || !dihitung.length ? 'Ajukan hasil' : 'Selesaikan'}</button><button className="danger" disabled={busy} onClick={batal}>Batalkan</button></div>
        </div>
      </> : <div className="panel"><Potong rows={[...tampil].sort((a, b) => Number(!!b.selisih) - Number(!!a.selisih))} kunci={q + saring}>{(isi, pager) => <><table data-kartu="Buku,Selisih">
        <thead><tr><th>Buku</th><th>Di aplikasi</th><th>Hasil hitung</th><th>Selisih</th><th>Alasan</th><th>Dihitung oleh</th></tr></thead>
        <tbody>{!tampil.length && <BarisKosong kolom={6} judul="Tidak ada judul yang cocok" />}
          {isi.map((x) => <tr key={x.buku_id}><td>{x.judul}<br /><small className="muted">{x.level ?? '-'}</small></td><td>{x.stok_sistem}</td><td>{x.stok_fisik}</td><td>{x.selisih ? <strong className="error-teks">{selisih(x.selisih)}</strong> : 'Cocok'}</td><td>{x.alasan ?? '-'}</td><td>{x.dihitung_oleh ?? '-'}</td></tr>)}</tbody>
      </table>{pager}</>}</Potong></div>}
    </div>
  );
}

/** Isi tab Stock opname di halaman Persetujuan. */
export function OpnameMenunggu() {
  const list = usePaged<O>('/opname-buku', { status: 'pending', pageSize: '50' });
  const [sel, setSel] = useState<string | null>(null);
  const rows = list.items.filter((x) => x.boleh_putus);
  return (
    <section className="panel stack">
      <SetujuiSemua dasar="/opname-buku" benda="stock opname" akibat="Stok langsung disesuaikan dengan hasil hitungan." topik={['opname-buku']} versi={list.data} onSelesai={list.reload} />
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {!list.data ? <Loading /> : !rows.length && <Kosong judul="Tidak ada stock opname yang menunggu Anda">Hasil hitungan buku yang jumlahnya berbeda muncul di sini.</Kosong>}
      <Potong rows={rows}>{(isi, pager) => <>{isi.map((x) => <div key={x.id} className="klaim-row"><div className="toolbar"><span><strong>{x.program}</strong>, {ringkas(x)}<br /><small className="muted">Diajukan {x.diajukan_oleh_nama ?? '-'}, {tglJam(x.diajukan_at)}</small></span><button onClick={() => setSel(x.id)}>Periksa</button></div></div>)}{pager}</>}</Potong>
      {sel && <Drawer onClose={() => setSel(null)}><RincianOpname id={sel} onChanged={() => { setSel(null); list.reload(); }} /></Drawer>}
    </section>
  );
}

function FormMulai({ onDone, onBatal }: { onDone: (id: string) => void; onBatal: () => void }) {
  const fm = useForm(), lk = useLookups();
  const [program, setProgram] = useState('');
  const pilih = program || (lk.programs.length === 1 ? String(lk.programs[0]!.value) : '');
  return (
    <form className="panel stack" noValidate onSubmit={fm.submit(async () => onDone((await api<{ id: string }>('/opname-buku', { method: 'POST', body: JSON.stringify({ program_id: Number(pilih) }) })).id))}>
      <h2 style={{ margin: 0 }}>Mulai stock opname</h2>
      <p style={{ margin: 0 }}>Catat dulu buku yang sudah datang dan yang sudah terjual, supaya selisihnya benar.</p>
      <Field label="Program *" name="program_id" error={fm.errors.program_id}><select required value={pilih} onChange={(e) => setProgram(e.target.value)}><option value="">Pilih program</option>{lk.programs.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select></Field>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Mulai menghitung</button><button type="button" onClick={onBatal}>Batal</button></div>
    </form>
  );
}

export default function StockOpname() {
  const [sp, setSp] = useSearchParams();
  const id = sp.get('id');
  const list = usePaged<O, { canCreate: boolean }>('/opname-buku');
  const [form, setForm] = useState(false);
  const lihat = (x: string | null) => { setForm(false); setSp(x ? { tab: 'opname', id: x } : { tab: 'opname' }); list.reload(); };
  if (id) return <div className="stack"><div><button onClick={() => lihat(null)}>‹ Semua stock opname</button></div><RincianOpname key={id} id={id} onChanged={list.reload} /></div>;
  const tulis = !!list.data?.canCreate;
  return (
    <section className="stack">
      <AdaPersetujuan jenis="opname" isi="stock opname" />
      {list.error && <p className="error" role="alert">{list.error}</p>}
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari program…" />{tulis && <button className="primary" onClick={() => setForm(true)}>Mulai stock opname</button>}</div>
      <div className="panel"><table data-kartu="Program,Hasil,Status">
        <thead><tr><th>Program</th><th>Dimulai</th><th>Dihitung</th><th>Hasil</th><th>Status</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>
          {list.data && !list.items.length && <BarisKosong kolom={6} judul={list.q ? 'Tidak ada yang cocok' : 'Belum ada stock opname'} {...(tulis && !list.q ? { tombol: 'Mulai stock opname', onClick: () => setForm(true) } : {})}>{list.q ? 'Ubah kata pencariannya.' : 'Mencocokkan jumlah buku di rak dengan stok di aplikasi. Bisa juga untuk mengisi stok awal.'}</BarisKosong>}
          {list.items.map((o) => <tr key={o.id} className={o.status === 'batal' ? 'dim' : ''}><td>{o.program}</td><td>{o.dibuat_oleh_nama ?? '-'}<br /><small className="muted">{tglJam(o.created_at)}</small></td><td>{o.dihitung} judul{['draft', 'pending'].includes(o.status) && ` dari ${o.judul}`}</td><td>{o.dihitung ? ringkas(o) : 'Belum ada hitungan'}</td><td><Lencana s={o.status} /></td><td><div className="actions"><Aksi ikon={Eye} label={o.boleh_hitung ? 'Lanjut menghitung' : 'Lihat rincian'} onClick={() => lihat(o.id)} /></div></td></tr>)}
        </tbody></table><Pager data={list.data} onPage={list.setPage} /></div>
      {form && <Drawer isian onClose={() => setForm(false)}><FormMulai onDone={lihat} onBatal={() => setForm(false)} /></Drawer>}
    </section>
  );
}
