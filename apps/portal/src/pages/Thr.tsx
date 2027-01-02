import { konfirmasiUang } from '../components/konfirmasiUang';
import { BARIS_THR, HARI_RAYA, MAKS_POTONGAN_PERSEN, type HariRaya } from '@ecc/shared';
import { hariIniWib, InputRupiah, RingkasUang, rupiah as rp, tgl, tglJam, useRealtime } from '@ecc/ui';
import { Eye, Pencil, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import AdaPersetujuan from '../components/AdaPersetujuan';
import Aksi from '../components/Aksi';
import Field from '../components/Field';
import { Stat } from '../components/Grafik';
import Kosong, { BarisKosong } from '../components/Kosong';
import Loading from '../components/Loading';
import SlipThrKertas, { type BarisThr, type SlipThr } from '../components/SlipThrKertas';
import { Drawer, ui } from '../components/Ui';
import { useForm } from '../form';
import { Pager, Potong, usePaged } from '../paging';

export interface ThrRingkas { id: string; hari_raya: HariRaya; nama: string; tanggal: string; tenggat: string; status: 'disiapkan' | 'diajukan' | 'disetujui'; catatan: string | null; diajukan_nama: string | null; diajukan_at: string | null; umum_nama: string | null; umum_at: string | null; principal_nama: string | null; principal_at: string | null; status_bayar: string | null; nomor_pengeluaran: string | null; pegawai: number }
interface Orang { id: string; nama: string; jabatan: string; oleh_sa: boolean; ikut: boolean; sebab: string | null; alasan: string | null; masa: number; upah: number; upah_manual: number | null; tambah: number; kurang: number; bersih: number; tanda: string | null; lewat_batas: boolean }
interface Rinci extends ThrRingkas { slip: Orang[]; total: number; peringatan: { tanpa_upah: string[]; kurang_data: { nama: string; n: number }[]; baru_berhenti: string[]; rekening_berubah: string[]; tanpa_rekening: string[] } | null; boleh_ubah: boolean; boleh_putus: boolean; tunggu_sa: boolean; boleh_bayar: boolean }
interface SlipHr extends SlipThr { ikut: boolean; ikut_manual: boolean | null; sebab: string | null; alasan: string | null; tanda: string | null; canWrite: boolean }

const lunas = (t: ThrRingkas) => t.status === 'disetujui' && t.status_bayar === 'paid';
/** Kuning = masih ada yang harus dikerjakan, hijau = selesai. */
function statusThr(t: ThrRingkas): [string, string] {
  if (t.status === 'disiapkan') return [t.catatan ? 'Dikembalikan' : 'Disiapkan', 'pending'];
  if (t.status === 'diajukan') return [t.umum_at ? 'Menunggu SA' : 'Menunggu persetujuan', 'pending'];
  return lunas(t) ? ['Sudah dibayar', 'approved'] : ['Disetujui, belum dibayar', 'pending'];
}
const Lencana = ({ t }: { t: ThrRingkas }) => { const [l, c] = statusThr(t); return <span className={`status ${c}`}>{l}</span>; };
const masaTeks = (n: number) => (n >= 12 ? '12 bulan atau lebih' : n ? `${n} bulan` : 'Belum sebulan');

/* ===================== SATU ORANG ===================== */
function FormDasar({ s, onDone }: { s: SlipHr; onDone: () => void }) {
  const fm = useForm();
  const [f, setF] = useState({ ikut: s.ikut_manual === null ? '' : s.ikut_manual ? 'ya' : 'tidak', upah: s.upah_manual === null ? '' : String(s.upah_manual), alasan: s.alasan ?? '' });
  const diubah = f.ikut !== '' || f.upah !== '';
  return (
    <form className="card-lite stack" noValidate onSubmit={fm.submit(async () => {
      if (!(await konfirmasiUang({ title: 'Simpan dasar hitungan THR?', untuk: s.nama, baris: [['Ikut THR ini', f.ikut === '' ? 'Menurut portal' : f.ikut === 'ya' ? 'Ikut' : 'Tidak ikut'], ['Upah sebulan', f.upah === '' ? `${rp(s.upah)}, hitungan portal` : rp(Number(f.upah)), true]], catatan: 'THR-nya langsung dihitung ulang.', confirmLabel: 'Simpan' }))) return;
      await api(`/payroll/thr/slip/${s.id}`, { method: 'PUT', body: JSON.stringify({ ikut: f.ikut === '' ? null : f.ikut === 'ya', upah: f.upah === '' ? null : Number(f.upah), alasan: diubah ? f.alasan : '' }) });
      ui.toast('Perubahan disimpan dan THR dihitung ulang.'); onDone();
    })}>
      <h4 style={{ margin: 0 }}>Ubah dasar hitungan</h4>
      <div className="grid2">
        <Field label="Ikut THR ini" name="ikut" error={fm.errors.ikut}><select value={f.ikut} onChange={(e) => setF({ ...f, ikut: e.target.value })}><option value="">Menurut portal: {s.sebab ? 'tidak ikut' : 'ikut'}</option><option value="ya">Ikut</option><option value="tidak">Tidak ikut</option></select></Field>
        <Field label="Upah sebulan yang dipakai (Rp)" name="upah" hint={`Kosong = hitungan portal, ${rp(s.upah)}`} error={fm.errors.upah}><InputRupiah min={1} value={f.upah} onChange={(upah) => setF({ ...f, upah })} /></Field>
      </div>
      {diubah && <Field label="Alasan *" name="alasan" hint="Dibaca Principal dan SA, tidak tampil di slip" error={fm.errors.alasan}><input required minLength={3} maxLength={200} value={f.alasan} onChange={(e) => setF({ ...f, alasan: e.target.value })} /></Field>}
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Simpan</button></div>
    </form>
  );
}
function FormBaris({ slipId, onDone }: { slipId: string; onDone: () => void }) {
  const fm = useForm(), awal = { jenis: '', keterangan: '', jumlah: '' };
  const [f, setF] = useState(awal);
  return (
    <form className="card-lite stack" noValidate onSubmit={fm.submit(async () => { const kurang = ['pajak', 'potongan'].includes(f.jenis); if (!(await konfirmasiUang({ title: kurang ? 'Tambahkan potongan ini?' : 'Tambahkan ke THR ini?', untuk: f.keterangan, baris: [['Jenis', BARIS_THR[f.jenis as keyof typeof BARIS_THR]], [kurang ? 'Mengurangi THR' : 'Menambah THR', rp(Number(f.jumlah)), true]], confirmLabel: 'Tambahkan' }))) return; await api(`/payroll/thr/slip/${slipId}/baris`, { method: 'POST', body: JSON.stringify({ ...f, jumlah: Number(f.jumlah) }) }); setF(awal); onDone(); })}>
      <h4 style={{ margin: 0 }}>Tambahan atau potongan</h4>
      <div className="grid2">
        <Field label="Jenis *" name="jenis" error={fm.errors.jenis}><select required value={f.jenis} onChange={(e) => setF({ ...f, jenis: e.target.value })}><option value="">Pilih jenis</option>{Object.entries(BARIS_THR).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Jumlah (Rp) *" name="jumlah" hint={['pajak', 'potongan'].includes(f.jenis) ? `Total potongan paling banyak ${MAKS_POTONGAN_PERSEN}% dari THR-nya` : undefined} error={fm.errors.jumlah}><InputRupiah min={1} required value={f.jumlah} onChange={(jumlah) => setF({ ...f, jumlah })} /></Field>
      </div>
      <Field label="Keterangan *" name="keterangan" hint="Dibaca pegawainya di slip" error={fm.errors.keterangan}><input required minLength={3} maxLength={150} value={f.keterangan} onChange={(e) => setF({ ...f, keterangan: e.target.value })} /></Field>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Tambahkan</button></div>
    </form>
  );
}
function RinciSlip({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [s, setS] = useState<SlipHr | null>(null);
  const [error, setError] = useState('');
  const muat = useCallback(() => { api<SlipHr>(`/payroll/thr/slip/${id}`).then((x) => { setS(x); setError(''); }).catch((e) => setError(e.message)); }, [id]);
  useEffect(muat, [muat]);
  useRealtime(['payroll'], muat);
  const segar = () => { muat(); onChanged(); };
  const hapus = async (b: BarisThr) => { try { await api(`/payroll/thr/slip/${id}/baris/${b.id}`, { method: 'DELETE' }); segar(); } catch (e) { ui.toast((e as Error).message, 'error'); } };
  return (
    <div className="panel stack">
      {error && <p className="error" role="alert">{error}</p>}
      {!s ? !error && <Loading /> : <>
        {s.ikut ? <SlipThrKertas s={s} aksi={s.canWrite ? (b) => <Aksi ikon={Trash2} label="Hapus" bahaya tanya={{ judul: 'Hapus baris ini?', isi: `${b.keterangan}, ${rp(b.jumlah)}` }} onClick={() => hapus(b)} /> : undefined} />
          : <div><h2 style={{ margin: 0 }}>{s.nama}</h2><p className="muted" style={{ margin: 0 }}>Tidak ikut {s.judul}: {s.ikut_manual === false ? s.alasan : s.sebab}.</p></div>}
        {s.ikut && s.tanda && <p className="peringatan" style={{ margin: 0 }}>{s.tanda}.</p>}
        {s.ikut && s.alasan && <p className="muted" style={{ margin: 0 }}>{s.upah_manual !== null ? `Upahnya diisi HR & Keuangan; hitungan portal ${rp(s.upah)}.` : 'Diikutkan HR & Keuangan.'} Alasan: {s.alasan}</p>}
        {s.canWrite && <FormDasar key={`${s.ikut_manual}|${s.upah_manual}|${s.alasan}`} s={s} onDone={segar} />}
        {s.canWrite && s.ikut && <FormBaris slipId={id} onDone={segar} />}
      </>}
    </div>
  );
}

/* ===================== SATU HARI RAYA ===================== */
function PeriksaDulu({ p }: { p: NonNullable<Rinci['peringatan']> }) {
  const isi: [string, ReactNode][] = ([
    ['upah', p.tanpa_upah.length > 0 && <>THR-nya masih 0 karena upahnya belum diketahui: {p.tanpa_upah.join(', ')}. Isi upah sebulannya, atau tandai tidak ikut.</>],
    ['data', p.kurang_data.length > 0 && <>Rata-rata upahnya belum mencakup seluruh masa kerja di 12 bulan terakhir: {p.kurang_data.map((x) => `${x.nama} (baru ${x.n} bulan)`).join(', ')}. Bila bulan sebelum memakai portal berbeda jauh, isi upah sebulannya sendiri.</>],
    ['berhenti', p.baru_berhenti.length > 0 && <>Berhenti kurang dari 30 hari sebelum hari raya: {p.baru_berhenti.join(', ')}. Pegawai tetap yang di-PHK masih berhak, jadi ikutkan bila begitu.</>],
    ['ganti', p.rekening_berubah.length > 0 && <>Rekeningnya berbeda dari slip terakhir: {p.rekening_berubah.join(', ')}. Pastikan langsung ke orangnya sebelum uangnya dikirim.</>],
    ['rekening', p.tanpa_rekening.length > 0 && <>Belum ada nomor rekening: {p.tanpa_rekening.join(', ')}.</>],
  ] as [string, ReactNode][]).filter(([, x]) => x);
  if (!isi.length) return null;
  return <div className="peringatan"><strong>Periksa dulu</strong><ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>{isi.map(([k, x]) => <li key={k}>{x}</li>)}</ul></div>;
}
function FormTanggal({ d, onDone, onBatal }: { d: Rinci; onDone: () => void; onBatal: () => void }) {
  const fm = useForm();
  const [tanggal, setTanggal] = useState(d.tanggal);
  return (
    <form className="card-lite stack" noValidate onSubmit={fm.submit(async () => { await api(`/payroll/thr/${d.id}`, { method: 'PATCH', body: JSON.stringify({ tanggal }) }); ui.toast('Tanggal diubah dan THR dihitung ulang.'); onDone(); })}>
      <Field label="Tanggal hari raya *" name="tanggal" error={fm.errors.tanggal}><input type="date" required value={tanggal} onChange={(e) => setTanggal(e.target.value)} /></Field>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Simpan tanggal</button><button type="button" onClick={onBatal}>Batal</button></div>
    </form>
  );
}
/** THR satu hari raya: dipakai HR & Keuangan menyiapkan, serta Principal dan SA memeriksa lalu memutuskan. */
export function RincianThr({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { hasRole } = useAuth();
  const [d, setD] = useState<Rinci | null>(null);
  const [error, setError] = useState('');
  const [buka, setBuka] = useState<string | null>(null);
  const [ubahTanggal, setUbahTanggal] = useState(false);
  const [busy, setBusy] = useState(false);
  const urut = useRef(0);
  const muat = useCallback(() => { const no = ++urut.current; api<Rinci>(`/payroll/thr/${id}`).then((x) => { if (no === urut.current) { setD(x); setError(''); } }).catch((e) => { if (no === urut.current) setError(e.message); }); }, [id]);
  useEffect(muat, [muat]);
  useRealtime(['payroll', 'pengeluaran'], muat);
  if (!d) return error ? <p className="error" role="alert">{error}</p> : <Loading />;
  const kirim = async (path: string, body: object | null, ok: string, method = 'POST') => {
    setBusy(true);
    try { await api(`/payroll/thr/${id}${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); ui.toast(ok); if (method !== 'DELETE') muat(); onChanged(); } catch (e) { ui.toast((e as Error).message, 'error'); muat(); } finally { setBusy(false); }
  };
  const ikut = d.slip.filter((x) => x.ikut), tidak = d.slip.filter((x) => !x.ikut), lewat = d.slip.filter((x) => x.lewat_batas);
  const terlambat = !lunas(d) && hariIniWib() > d.tenggat;
  const ringkas = <RingkasUang baris={[['Penerima', `${ikut.length} orang`], ['Diterima pegawai', rp(ikut.reduce((n, x) => n + x.bersih, 0))], ['Uang yang dikeluarkan', rp(d.total), true]]} />;
  const ajukan = async () => { if (await ui.confirm({ title: `Ajukan ${d.nama}?`, message: <>{ringkas}<p>Setelah diajukan, angkanya tidak bisa diubah kecuali dikembalikan.</p></>, confirmLabel: 'Ajukan' })) kirim('/ajukan', { total: d.total }, `${d.nama} diajukan.`); };
  const setuju = async () => { if (await ui.confirm({ title: `Setujui ${d.nama}?`, message: <>{ringkas}<p>{d.tunggu_sa && !d.umum_at ? 'THR Principal disetujui SA. ' : ''}Setelah semuanya disetujui, slip langsung bisa dibuka pegawai dan tidak bisa diubah lagi.</p></>, confirmLabel: 'Setujui' })) kirim('/putus', { decision: 'approve' }, d.tunggu_sa && !d.umum_at && !hasRole('SA') ? 'Disetujui. THR Principal menunggu SA, lalu slip terbit.' : `${d.nama} disetujui dan slipnya terbit.`); };
  const kembali = async () => { const reason = await ui.ask({ title: `Kembalikan ${d.nama}?`, message: 'HR & Keuangan memperbaikinya, lalu mengajukan lagi.', label: 'Yang perlu diperbaiki', required: true, confirmLabel: 'Kembalikan' }); if (reason) kirim('/putus', { decision: 'reject', reason }, 'THR dikembalikan ke HR & Keuangan.'); };
  const hapus = async () => { if (await ui.confirm({ title: `Hapus ${d.nama}?`, message: 'Upah, pilihan ikut, tambahan, dan potongan yang sudah ditulis di sini ikut terhapus. Data gaji tetap ada.', confirmLabel: 'Hapus', danger: true })) kirim('', null, `${d.nama} dihapus.`, 'DELETE'); };
  const tombol = (x: Orang) => <div className="actions"><Aksi ikon={d.boleh_ubah ? Pencil : Eye} label={d.boleh_ubah ? 'Buka dan ubah' : 'Lihat'} onClick={() => setBuka(x.id)} /></div>;
  return (
    <div className="stack">
      {error && <p className="error" role="alert">{error}</p>}
      <div className="panel stack">
        <div className="toolbar"><h2 style={{ margin: 0 }}>{d.nama} <Lencana t={d} /></h2>
          <div className="actions">
            {d.boleh_ubah && <button className="primary" disabled={busy || lewat.length > 0 || !ikut.length} onClick={ajukan}>Ajukan ke Principal</button>}
            {d.boleh_putus && <><button className="primary" disabled={busy} onClick={setuju}>Setujui</button><button disabled={busy} onClick={kembali}>Kembalikan</button></>}
            {d.boleh_bayar && <Link className="btn-buka" to={`/pengeluaran?q=${encodeURIComponent(d.nomor_pengeluaran!)}`}>Catat pembayaran</Link>}
          </div></div>
        {d.catatan && <p className="peringatan" style={{ margin: 0 }}><strong>Dikembalikan:</strong> {d.catatan}</p>}
        <div className="stats rapat"><Stat label="Uang yang dikeluarkan" value={rp(d.total)} hint="Termasuk pajak" /><Stat label="Diterima pegawai" value={rp(ikut.reduce((n, x) => n + x.bersih, 0))} hint={`${ikut.length} orang`} /><Stat label="Dibayar paling lambat" value={tgl(d.tenggat)} hint={`7 hari sebelum ${tgl(d.tanggal)}`} /></div>
        {terlambat && <p className="error" role="alert" style={{ margin: 0 }}>Batas bayarnya sudah lewat. THR yang terlambat dikenai denda 5%.</p>}
        {d.boleh_ubah && (ubahTanggal ? <FormTanggal d={d} onDone={() => { setUbahTanggal(false); muat(); onChanged(); }} onBatal={() => setUbahTanggal(false)} /> : <div><button onClick={() => setUbahTanggal(true)}>Ubah tanggal hari raya</button></div>)}
        {d.diajukan_at && d.status !== 'disiapkan' && <small className="muted">Diajukan {d.diajukan_nama ?? '-'}, {tglJam(d.diajukan_at)}{d.umum_at && `. Disetujui ${d.umum_nama ?? '-'}, ${tglJam(d.umum_at)}`}{d.principal_at && d.principal_at !== d.umum_at && `. THR Principal disetujui ${d.principal_nama ?? '-'}, ${tglJam(d.principal_at)}`}{d.tunggu_sa && '. THR Principal menunggu persetujuan SA'}.</small>}
      </div>
      {d.peringatan && <PeriksaDulu p={d.peringatan} />}
      {lewat.length > 0 && <p className="error" role="alert">Potongan {lewat.map((x) => x.nama).join(', ')} lebih dari {MAKS_POTONGAN_PERSEN}% THR-nya. Kurangi potongannya sebelum diajukan.</p>}
      <div className="panel scroll"><Potong rows={ikut}>{(isi, pager) => <><table data-kartu="Nama,Masa kerja,Upah sebulan,Diterima">
        <thead><tr><th>Nama</th><th>Masa kerja</th><th>Upah sebulan</th><th>THR dan tambahan</th><th>Potongan</th><th>Diterima</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>
          {!ikut.length && <BarisKosong kolom={7} judul="Belum ada yang menerima">Isi data gajinya di tab Data gaji.</BarisKosong>}
          {isi.map((x) => <tr key={x.id}><td>{x.nama}<br /><small className="muted">{x.jabatan}{x.oleh_sa && ', disetujui SA'}{(x.tanda || x.alasan) && ', ada yang perlu dilihat'}</small></td><td>{masaTeks(x.masa)}</td><td className="nw">{rp(x.upah_manual ?? x.upah)}{x.upah_manual !== null && <><br /><small className="muted">diisi HR & Keuangan</small></>}</td><td className="nw">{rp(x.tambah)}</td><td className="nw">{x.kurang ? rp(x.kurang) : '-'}</td><td className="nw"><strong>{rp(x.bersih)}</strong></td><td>{tombol(x)}</td></tr>)}
        </tbody>
      </table>{pager}</>}</Potong></div>
      {tidak.length > 0 && <div className="panel scroll"><h3 style={{ marginTop: 0 }}>Tidak ikut THR ini</h3><Potong rows={tidak}>{(isi, pager) => <><table data-kartu="Nama,Sebab">
        <thead><tr><th>Nama</th><th>Sebab</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>{isi.map((x) => <tr key={x.id}><td>{x.nama}<br /><small className="muted">{x.jabatan}</small></td><td>{x.alasan ? `Dikeluarkan HR & Keuangan: ${x.alasan}` : x.sebab}</td><td>{tombol(x)}</td></tr>)}</tbody>
      </table>{pager}</>}</Potong></div>}
      {d.boleh_ubah && <div className="actions"><button className="danger" disabled={busy} onClick={hapus}>Hapus THR ini</button></div>}
      {buka && <Drawer isian={d.boleh_ubah} onClose={() => setBuka(null)}><RinciSlip id={buka} onChanged={muat} /></Drawer>}
    </div>
  );
}

function FormSiapkan({ onDone, onBatal }: { onDone: (id: string) => void; onBatal?: () => void }) {
  const fm = useForm();
  const [f, setF] = useState<{ hari_raya: HariRaya; tanggal: string }>({ hari_raya: 'idul_fitri', tanggal: '' });
  return (
    <form className="panel stack narrow" noValidate onSubmit={fm.submit(async () => onDone((await api<{ id: string }>('/payroll/thr', { method: 'POST', body: JSON.stringify(f) })).id))}>
      <h2 style={{ margin: 0 }}>Siapkan THR</h2>
      <p className="muted" style={{ margin: 0 }}>Portal menghitung THR semua orang yang punya data gaji. Yang menerimanya di hari raya lain bisa dikeluarkan sesudahnya.</p>
      <div className="grid2">
        <Field label="Hari raya *" name="hari_raya" error={fm.errors.hari_raya}><select value={f.hari_raya} onChange={(e) => setF({ ...f, hari_raya: e.target.value as HariRaya })}>{Object.entries(HARI_RAYA).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Tanggal hari raya *" name="tanggal" hint="Hari pertamanya, menurut kalender pemerintah" error={fm.errors.tanggal}><input type="date" required value={f.tanggal} onChange={(e) => setF({ ...f, tanggal: e.target.value })} /></Field>
      </div>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Hitung THR</button>{onBatal && <button type="button" onClick={onBatal}>Batal</button>}</div>
    </form>
  );
}

/** Tab THR di Payroll. */
export default function HitunganThr() {
  const [sp, setSp] = useSearchParams();
  const id = sp.get('id');
  const list = usePaged<ThrRingkas, { canWrite: boolean; bisa_dibuka: boolean }>('/payroll/thr');
  const [baru, setBaru] = useState(false);
  const lihat = (x: string | null) => { setBaru(false); setSp(x ? { tab: 'thr', id: x } : { tab: 'thr' }); if (!x) list.reload(); };
  if (id) return <div className="stack"><div><button onClick={() => lihat(null)}>‹ Semua THR</button></div><RincianThr key={id} id={id} onChanged={() => { api(`/payroll/thr/${id}`, { diam: true }).catch(() => lihat(null)); }} /></div>;
  const d = list.data;
  return (
    <div className="stack">
      <AdaPersetujuan jenis="payroll" isi="payroll atau THR" />
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {!d ? !list.error && <Loading /> : <>
        {baru ? <FormSiapkan onDone={lihat} onBatal={() => setBaru(false)} /> : d.bisa_dibuka && list.items.length > 0 && <div className="actions"><button className="primary" onClick={() => setBaru(true)}>Siapkan THR</button></div>}
        {!list.items.length ? !baru && (d.canWrite ? <FormSiapkan onDone={lihat} /> : <div className="panel"><Kosong judul="Belum ada THR">Disiapkan HR & Keuangan sebelum hari raya, lalu masuk ke menu Persetujuan.</Kosong></div>)
          : <div className="panel"><table data-kartu="Hari raya,Paling lambat dibayar,Status">
            <thead><tr><th>Hari raya</th><th>Paling lambat dibayar</th><th>Penerima</th><th>Status</th><th className="kol-aksi">Aksi</th></tr></thead>
            <tbody>{list.items.map((t) => <tr key={t.id}><td>{t.nama}<br /><small className="muted">{tgl(t.tanggal)}</small></td><td>{tgl(t.tenggat)}</td><td>{t.pegawai} orang</td><td><Lencana t={t} /></td><td><div className="actions"><Aksi ikon={Eye} label="Buka" onClick={() => lihat(t.id)} /></div></td></tr>)}</tbody>
          </table><Pager data={d} onPage={list.setPage} /></div>}
      </>}
    </div>
  );
}
