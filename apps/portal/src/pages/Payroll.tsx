import { konfirmasiUang } from '../components/konfirmasiUang';
import { BARIS_GAJI, MAKS_POTONGAN_PERSEN, ROLE_LABEL, TARIF_GAJI, TUGAS_UJIAN, type JenisTarifGaji, type Role, type TugasUjian } from '@ecc/shared';
import { bulanLabel, hariIniWib, InputRupiah, RingkasUang, rupiah as rp, tgl, tglJam, useRealtime } from '@ecc/ui';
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
import SlipKertas, { type BarisSlip, type Slip } from '../components/SlipKertas';
import { Drawer, ui } from '../components/Ui';
import { useForm } from '../form';
import { Pager, Potong, SearchBox, usePaged } from '../paging';
import { useLookups } from './Lookups';
import HitunganThr, { RincianThr, type ThrRingkas } from './Thr';

type Status = 'disiapkan' | 'diajukan' | 'disetujui';
interface PB { id: string; bulan: string; status: Status; catatan: string | null; diajukan_nama: string | null; diajukan_at: string | null; umum_nama: string | null; umum_at: string | null; principal_nama: string | null; principal_at: string | null; pengeluaran_id: string | null; status_bayar: string | null; nomor_pengeluaran: string | null; pegawai: number }
interface SlipRingkas { id: string; nama: string; jabatan: string; tambah: number; kurang: number; bersih: number; perusahaan: number; tanda: boolean; saya: boolean; oleh_sa: boolean; lewat_batas: boolean }
interface Jml { nama: string; n: number }
interface Peringatan { honor_berubah: { nama: string; untuk: string; jumlah: number; sekarang: string }[]; belum_absensi: { tanggal: string; guru: string; kelas: string }[]; guru_tanpa_data: Jml[]; tanpa_tarif: Jml[]; jam_tertinggal: Jml[]; petugas_tanpa_data: Jml[]; insentif_belum_diisi: string[]; tengah_bulan: string[]; perlu_berhenti: string[]; rekening_berubah: string[]; tanpa_rekening: string[] }
interface Rinci extends PB { slip: SlipRingkas[]; total: number; peringatan: Peringatan | null; boleh_ubah: boolean; boleh_ajukan: boolean; ajukan_mulai: string; boleh_putus: boolean; tunggu_sa: boolean; boleh_bayar: boolean }

/** Kuning = masih ada yang harus dikerjakan, hijau = selesai. */
function statusPayroll(p: PB): [string, string] {
  if (p.status === 'disiapkan') return [p.catatan ? 'Dikembalikan' : 'Disiapkan', 'pending'];
  if (p.status === 'diajukan') return [p.umum_at ? 'Menunggu SA' : 'Menunggu persetujuan', 'pending'];
  return p.status_bayar === 'paid' || !p.pengeluaran_id ? ['Sudah dibayar', 'approved'] : ['Disetujui, belum dibayar', 'pending'];
}
const Lencana = ({ p }: { p: PB }) => { const [l, c] = statusPayroll(p); return <span className={`status ${c}`}>{l}</span>; };

/* ===================== BULANAN ===================== */
function PeriksaDulu({ p }: { p: Peringatan }) {
  const jml = (x: Jml[], satuan: string) => x.map((y) => `${y.nama} (${y.n} ${satuan})`).join(', ');
  const isi: [string, ReactNode][] = ([
    ['berubah', p.honor_berubah.length > 0 && <details><summary>{p.honor_berubah.length} honor di slip bulan lalu dasarnya berubah setelah diajukan. Tambahkan selisihnya sebagai Koreksi bulan lalu</summary><ul>{p.honor_berubah.map((x) => <li key={x.nama + x.untuk}>{x.nama}, {x.untuk}, {rp(x.jumlah)}. Sekarang {x.sekarang}.</li>)}</ul></details>],
    ['absensi', p.belum_absensi.length > 0 && <details><summary>{p.belum_absensi.length} pertemuan belum ada absensinya, jadi honornya belum dihitung</summary><ul>{p.belum_absensi.map((x) => <li key={x.guru + x.tanggal + x.kelas}>{x.guru}, {x.kelas}, {tgl(x.tanggal)}</li>)}</ul></details>],
    ['guru', p.guru_tanpa_data.length > 0 && <>Mengajar, tetapi belum punya data gaji: {jml(p.guru_tanpa_data, 'pertemuan')}.</>],
    ['tarif', p.tanpa_tarif.length > 0 && <>Belum ada tarif honornya: {jml(p.tanpa_tarif, 'pertemuan')}.</>],
    ['sisa', p.jam_tertinggal.length > 0 && <>Ada pertemuan yang belum masuk hitungan: {jml(p.jam_tertinggal, 'pertemuan')}. Klik Hitung ulang, atau periksa bulan mulai tarifnya.</>],
    ['petugas', p.petugas_tanpa_data.length > 0 && <>Bertugas di ujian, tetapi belum punya data gaji: {jml(p.petugas_tanpa_data, 'tugas')}.</>],
    ['insentif', p.insentif_belum_diisi.length > 0 && <>Insentif {p.insentif_belum_diisi.join(', ').toLowerCase()} masih 0. Isi di tab Pengaturan bila memang dibayar.</>],
    ['tengah', p.tengah_bulan.length > 0 && <>Masuk atau berhenti di tengah bulan: {p.tengah_bulan.join(', ')}. Gaji pokoknya dihitung penuh, jadi sesuaikan bila perlu.</>],
    ['berhenti', p.perlu_berhenti.length > 0 && <>Akunnya sudah nonaktif, tetapi tanggal berhentinya kosong: {p.perlu_berhenti.join(', ')}. Gajinya tetap dihitung sampai tanggal itu diisi di tab Data gaji.</>],
    ['ganti', p.rekening_berubah.length > 0 && <>Rekeningnya berbeda dari slip terakhir: {p.rekening_berubah.join(', ')}. Pastikan langsung ke orangnya sebelum uangnya dikirim.</>],
    ['rekening', p.tanpa_rekening.length > 0 && <>Belum ada nomor rekening: {p.tanpa_rekening.join(', ')}.</>],
  ] as [string, ReactNode][]).filter(([, x]) => x);
  if (!isi.length) return null;
  return <div className="peringatan"><strong>Periksa dulu</strong><ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>{isi.map(([k, x]) => <li key={k}>{x}</li>)}</ul></div>;
}

function FormBaris({ slipId, onDone }: { slipId: string; onDone: () => void }) {
  const fm = useForm(), awal = { jenis: '', arah: '', keterangan: '', jumlah: '' };
  const [f, setF] = useState(awal);
  return (
    <form className="card-lite stack" noValidate onSubmit={fm.submit(async () => {
      const kurang = ['pajak', 'potongan'].includes(f.jenis) || f.arah === 'kurang';
      if (!(await konfirmasiUang({ title: kurang ? 'Tambahkan potongan ini?' : 'Tambahkan ke gaji ini?', untuk: f.keterangan, baris: [['Jenis', BARIS_GAJI[f.jenis as keyof typeof BARIS_GAJI]], [kurang ? 'Mengurangi gaji' : 'Menambah gaji', rp(Number(f.jumlah)), true]], confirmLabel: 'Tambahkan' }))) return;
      await api(`/payroll/slip/${slipId}/baris`, { method: 'POST', body: JSON.stringify({ ...f, arah: f.jenis === 'koreksi' && f.arah ? f.arah : undefined, jumlah: Number(f.jumlah) }) });
      setF(awal); onDone();
    })}>
      <h4 style={{ margin: 0 }}>Tambahan atau potongan bulan ini</h4>
      <div className="grid2">
        <Field label="Jenis *" name="jenis" error={fm.errors.jenis}><select required value={f.jenis} onChange={(e) => setF({ ...f, jenis: e.target.value })}><option value="">Pilih jenis</option>{Object.entries(BARIS_GAJI).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        {f.jenis === 'koreksi' && <Field label="Koreksinya *" name="arah" error={fm.errors.arah}><select required value={f.arah} onChange={(e) => setF({ ...f, arah: e.target.value })}><option value="">Pilih</option><option value="tambah">Menambah gaji</option><option value="kurang">Mengurangi gaji</option></select></Field>}
        <Field label="Jumlah (Rp) *" name="jumlah" hint={['pajak', 'potongan'].includes(f.jenis) || f.arah === 'kurang' ? `Total potongan paling banyak ${MAKS_POTONGAN_PERSEN}% dari gaji bulan ini` : undefined} error={fm.errors.jumlah}><InputRupiah min={1} required value={f.jumlah} onChange={(jumlah) => setF({ ...f, jumlah })} /></Field>
      </div>
      <Field label="Keterangan *" name="keterangan" hint="Dibaca pegawainya di slip" error={fm.errors.keterangan}><input required minLength={3} maxLength={150} value={f.keterangan} onChange={(e) => setF({ ...f, keterangan: e.target.value })} /></Field>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Tambahkan</button></div>
    </form>
  );
}

function RinciSlip({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [s, setS] = useState<(Slip & { canWrite: boolean }) | null>(null);
  const [error, setError] = useState('');
  const muat = useCallback(() => { api<Slip & { canWrite: boolean }>(`/payroll/slip/${id}`).then((x) => { setS(x); setError(''); }).catch((e) => setError(e.message)); }, [id]);
  useEffect(muat, [muat]);
  useRealtime(['payroll'], muat);
  const segar = () => { muat(); onChanged(); };
  const hapus = async (b: BarisSlip) => { try { await api(`/payroll/slip/${id}/baris/${b.id}`, { method: 'DELETE' }); segar(); } catch (e) { ui.toast((e as Error).message, 'error'); } };
  return (
    <div className="panel stack">
      {error && <p className="error" role="alert">{error}</p>}
      {!s ? !error && <Loading /> : <>
        <SlipKertas s={s} aksi={s.canWrite ? (b) => !b.otomatis && <Aksi ikon={Trash2} label="Hapus" bahaya tanya={{ judul: 'Hapus baris ini?', isi: `${b.keterangan}, ${rp(b.jumlah)}` }} onClick={() => hapus(b)} /> : undefined} />
        {s.canWrite && <FormBaris slipId={id} onDone={segar} />}
      </>}
    </div>
  );
}

/** Satu bulan payroll: dipakai HR & Keuangan menyiapkan, serta Principal dan SA memeriksa lalu memutuskan. */
export function RincianPayroll({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { hasRole } = useAuth();
  const [d, setD] = useState<Rinci | null>(null);
  const [error, setError] = useState('');
  const [buka, setBuka] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const urut = useRef(0);
  const muat = useCallback(() => { const no = ++urut.current; api<Rinci>(`/payroll/${id}`).then((x) => { if (no === urut.current) { setD(x); setError(''); } }).catch((e) => { if (no === urut.current) setError(e.message); }); }, [id]);
  useEffect(muat, [muat]);
  useRealtime(['payroll', 'pengeluaran', 'absensi', 'ujian'], muat);
  if (!d) return error ? <p className="error" role="alert">{error}</p> : <Loading />;
  const kirim = async (path: string, body: object | null, ok: string, method = 'POST') => {
    setBusy(true);
    try { await api(`/payroll/${id}${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); if (ok) ui.toast(ok); if (method !== 'DELETE') muat(); onChanged(); } catch (e) { ui.toast((e as Error).message, 'error'); muat(); } finally { setBusy(false); }
  };
  const bulan = bulanLabel(d.bulan), terima = d.slip.reduce((n, x) => n + x.bersih, 0), lewat = d.slip.filter((x) => x.lewat_batas);
  const ringkas = <RingkasUang baris={[['Pegawai', `${d.slip.length} orang`], ['Diterima pegawai', rp(terima)], ['Uang yang dikeluarkan', rp(d.total), true]]} />;
  const ajukan = async () => { if (await ui.confirm({ title: `Ajukan payroll ${bulan}?`, message: <>{ringkas}<p>Setelah diajukan, angkanya tidak bisa diubah kecuali dikembalikan.</p></>, confirmLabel: 'Ajukan' })) kirim('/ajukan', { total: d.total }, `Payroll ${bulan} diajukan.`); };
  const setuju = async () => { if (await ui.confirm({ title: `Setujui payroll ${bulan}?`, message: <>{ringkas}<p>{d.tunggu_sa && !d.umum_at ? 'Gaji Principal disetujui SA. ' : ''}Setelah semuanya disetujui, slip langsung bisa dibuka pegawai dan tidak bisa diubah lagi.</p></>, confirmLabel: 'Setujui' })) kirim('/putus', { decision: 'approve' }, d.tunggu_sa && !d.umum_at && !hasRole('SA') ? 'Disetujui. Gaji Principal menunggu SA, lalu slip terbit.' : `Payroll ${bulan} disetujui dan slipnya terbit.`); };
  const kembali = async () => { const reason = await ui.ask({ title: `Kembalikan payroll ${bulan}?`, message: 'HR & Keuangan memperbaikinya, lalu mengajukan lagi.', label: 'Yang perlu diperbaiki', required: true, confirmLabel: 'Kembalikan' }); if (reason) kirim('/putus', { decision: 'reject', reason }, 'Payroll dikembalikan ke HR & Keuangan.'); };
  const hapus = async () => { if (await ui.confirm({ title: `Hapus payroll ${bulan}?`, message: 'Tambahan dan potongan yang sudah ditulis bulan ini ikut terhapus. Data gaji, tarif, dan kasbon tetap ada.', confirmLabel: 'Hapus', danger: true })) kirim('', null, `Payroll ${bulan} dihapus.`, 'DELETE'); };
  return (
    <div className="stack">
      {error && <p className="error" role="alert">{error}</p>}
      <div className="panel stack">
        <div className="toolbar"><h2 style={{ margin: 0 }}>Payroll {bulan} <Lencana p={d} /></h2>
          <div className="actions">
            {d.boleh_ubah && <button disabled={busy} onClick={() => kirim('/hitung', null, 'Sudah dihitung ulang.')}>Hitung ulang</button>}
            {d.boleh_ajukan && <button className="primary" disabled={busy || lewat.length > 0 || !d.slip.length} onClick={ajukan}>Ajukan ke Principal</button>}
            {d.boleh_putus && <><button className="primary" disabled={busy} onClick={setuju}>Setujui</button><button disabled={busy} onClick={kembali}>Kembalikan</button></>}
            {d.boleh_bayar && <Link className="btn-buka" to={`/pengeluaran?q=${encodeURIComponent(d.nomor_pengeluaran!)}`}>Catat pembayaran</Link>}
          </div></div>
        {d.catatan && <p className="peringatan" style={{ margin: 0 }}><strong>Dikembalikan:</strong> {d.catatan}</p>}
        <div className="stats rapat"><Stat label="Uang yang dikeluarkan" value={rp(d.total)} hint="Termasuk pajak dan BPJS" /><Stat label="Diterima pegawai" value={rp(terima)} hint={`${d.slip.length} orang`} /></div>
        {d.status === 'disiapkan' && !d.boleh_ajukan && d.boleh_ubah && <p className="muted" style={{ margin: 0 }}>Bisa diajukan mulai {tgl(d.ajukan_mulai)}, setelah bulannya berakhir.</p>}
        {d.diajukan_at && d.status !== 'disiapkan' && <small className="muted">Diajukan {d.diajukan_nama ?? '-'}, {tglJam(d.diajukan_at)}{d.umum_at && `. Disetujui ${d.umum_nama ?? '-'}, ${tglJam(d.umum_at)}`}{d.principal_at && d.principal_at !== d.umum_at && `. Gaji Principal disetujui ${d.principal_nama ?? '-'}, ${tglJam(d.principal_at)}`}{d.tunggu_sa && '. Gaji Principal menunggu persetujuan SA'}.</small>}
      </div>
      {d.peringatan && <PeriksaDulu p={d.peringatan} />}
      {lewat.length > 0 && <p className="error" role="alert">Potongan {lewat.map((x) => x.nama).join(', ')} lebih dari {MAKS_POTONGAN_PERSEN}% gajinya. Kurangi potongan atau cicilannya sebelum diajukan.</p>}
      <div className="panel scroll"><Potong rows={d.slip}>{(isi, pager) => <><table data-kartu="Nama,Penghasilan,Potongan,Diterima">
        <thead><tr><th>Nama</th><th>Penghasilan</th><th>Potongan</th><th>Diterima</th><th>BPJS dari ECC</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>
          {!d.slip.length && <BarisKosong kolom={6} judul="Belum ada pegawai">Isi data gajinya di tab Data gaji.</BarisKosong>}
          {isi.map((x) => <tr key={x.id}><td>{x.nama}<br /><small className="muted">{x.jabatan}{x.oleh_sa && ', disetujui SA'}{x.tanda && ', ada yang perlu dilihat'}</small></td><td className="nw">{rp(x.tambah)}</td><td className="nw">{x.kurang ? rp(x.kurang) : '-'}</td><td className="nw"><strong>{rp(x.bersih)}</strong></td><td className="nw">{x.perusahaan ? rp(x.perusahaan) : '-'}</td>
            <td><div className="actions"><Aksi ikon={d.boleh_ubah ? Pencil : Eye} label={d.boleh_ubah ? 'Buka slip dan tambahan' : 'Lihat slip'} onClick={() => setBuka(x.id)} /></div></td></tr>)}
        </tbody>
      </table>{pager}</>}</Potong></div>
      {d.boleh_ubah && <div className="actions"><button className="danger" disabled={busy} onClick={hapus}>Hapus payroll ini</button></div>}
      {buka && <Drawer isian={d.boleh_ubah} onClose={() => setBuka(null)}><RinciSlip id={buka} onChanged={muat} /></Drawer>}
    </div>
  );
}

function BukaPertama({ onDone }: { onDone: (id: string) => void }) {
  const fm = useForm(), ini = hariIniWib().slice(0, 7);
  const [bulan, setBulan] = useState(ini);
  return (
    <form className="panel stack narrow" noValidate onSubmit={fm.submit(async () => onDone((await api<{ id: string }>('/payroll', { method: 'POST', body: JSON.stringify({ bulan }) })).id))}>
      <h2 style={{ margin: 0 }}>Mulai payroll pertama</h2>
      <p className="muted" style={{ margin: 0 }}>Isi data gaji dan tarif semua pegawai dulu di tab Data gaji. Pertemuan sebelum bulan ini dianggap sudah dibayar di luar portal.</p>
      <Field label="Bulan pertama *" name="bulan" error={fm.errors.bulan}><input type="month" required max={ini} value={bulan} onChange={(e) => setBulan(e.target.value)} /></Field>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Hitung gaji bulan ini</button></div>
    </form>
  );
}

function Bulanan() {
  const [sp, setSp] = useSearchParams();
  const id = sp.get('id');
  const list = usePaged<PB, { canWrite: boolean; pertama: boolean; bisa_dibuka: string | null }>('/payroll');
  const [busy, setBusy] = useState(false);
  const lihat = (x: string | null) => { setSp(x ? { id: x } : {}); if (!x) list.reload(); };
  if (id) return <div className="stack"><div><button onClick={() => lihat(null)}>‹ Semua bulan</button></div><RincianPayroll key={id} id={id} onChanged={() => { api(`/payroll/${id}`, { diam: true }).catch(() => lihat(null)); }} /></div>;
  const d = list.data;
  const siapkan = async (bulan: string) => { setBusy(true); try { lihat((await api<{ id: string }>('/payroll', { method: 'POST', body: JSON.stringify({ bulan }) })).id); } catch (e) { ui.toast((e as Error).message, 'error'); list.reload(); } finally { setBusy(false); } };
  return (
    <div className="stack">
      <AdaPersetujuan jenis="payroll" isi="payroll atau THR" />
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {!d ? !list.error && <Loading /> : d.pertama ? d.canWrite ? <BukaPertama onDone={lihat} /> : <div className="panel"><Kosong judul="Belum ada payroll">Disiapkan HR & Keuangan setiap bulan, lalu masuk ke menu Persetujuan.</Kosong></div> : <>
        {d.bisa_dibuka && <div className="jenis-bar ada-setuju"><span>Payroll {bulanLabel(`${d.bisa_dibuka}-01`)} belum disiapkan.</span><button className="primary" disabled={busy} onClick={() => siapkan(d.bisa_dibuka!)}>Siapkan sekarang</button></div>}
        <div className="panel"><table data-kartu="Bulan,Status">
          <thead><tr><th>Bulan</th><th>Pegawai</th><th>Status</th><th>Diajukan</th><th className="kol-aksi">Aksi</th></tr></thead>
          <tbody>{list.items.map((p) => <tr key={p.id}><td>{bulanLabel(p.bulan)}</td><td>{p.pegawai} orang</td><td><Lencana p={p} /></td><td>{p.diajukan_nama ?? '-'}{p.diajukan_at && <><br /><small className="muted">{tglJam(p.diajukan_at)}</small></>}</td><td><div className="actions"><Aksi ikon={Eye} label="Buka" onClick={() => lihat(p.id)} /></div></td></tr>)}</tbody>
        </table><Pager data={d} onPage={list.setPage} /></div>
      </>}
    </div>
  );
}

/** Isi tab Payroll di halaman Persetujuan. Paling banyak satu bulan dan satu THR yang menunggu. */
export function PayrollMenunggu() {
  const list = usePaged<PB>('/payroll'), thr = usePaged<ThrRingkas>('/payroll/thr');
  const p = list.items.find((x) => x.status === 'diajukan'), t = thr.items.find((x) => x.status === 'diajukan'), error = list.error || thr.error;
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!list.data || !thr.data) return <Loading />;
  return p || t ? <div className="stack">{p && <RincianPayroll key={p.id} id={p.id} onChanged={list.reload} />}{t && <RincianThr key={t.id} id={t.id} onChanged={thr.reload} />}</div> : <div className="panel"><Kosong judul="Tidak ada payroll yang menunggu">Gaji diajukan HR & Keuangan setelah bulannya berakhir, dan THR sebelum hari raya.</Kosong></div>;
}

/* ===================== DATA GAJI ===================== */
interface Pegawai { /** kosong = data gajinya belum diisi */ id: string | null; user_id: string; nama: string; email: string; akun_dihapus: boolean; status_akun: string; jabatan: string | null; mulai: string | null; selesai: string | null; guru: boolean; roles: Role[]; slip_terkunci: boolean; ganti_password: boolean; slip_dibuka_at: string | null; slip_dibuka_oleh: string | null; ada_tarif: boolean; ada_rekening: boolean; perlu_berhenti: boolean }
interface Tarif { id: string; jenis: JenisTarifGaji; program_id: number | null; program: string | null; nominal: number; berlaku: string }
interface Pinjaman { id: string; jumlah: number; cicilan: number; mulai: string; keterangan: string; batal: boolean; dibayar: number }
interface RinciPegawai extends Pegawai { id: string; mulai: string; nik: string | null; npwp: string | null; bank: string | null; no_rekening: string | null; atas_nama: string | null; bpjs_kesehatan: boolean; bpjs_tk: boolean; bpjs_jp: boolean; bpjs_dasar: number | null; tarif: Tarif[]; pinjaman: Pinjaman[]; tarif_mulai_min: string | null; canWrite: boolean }
interface Calon { id: string; nama: string; roles: Role[] }
const peran = (r: Role[]) => r.map((x) => ROLE_LABEL[x]).join(', ');

function FormPegawai({ d, untuk, onDone, onBatal }: { d?: RinciPegawai; /** orang yang data gajinya baru diisi */ untuk?: Pegawai; onDone: (id: string) => void; onBatal: () => void }) {
  const fm = useForm();
  const pilihAkun = !!d?.akun_dihapus;
  const [calon, setCalon] = useState<Calon[]>([]);
  useEffect(() => { if (pilihAkun) api<{ items: Calon[] }>('/payroll/pegawai/calon').then((x) => setCalon(x.items)).catch(fm.fail); }, [pilihAkun]);
  const [f, setF] = useState({ user_id: untuk?.user_id ?? '', jabatan: d?.jabatan ?? '', mulai: d?.mulai ?? '', selesai: d?.selesai ?? '', nik: d?.nik ?? '', npwp: d?.npwp ?? '', bank: d?.bank ?? '', no_rekening: d?.no_rekening ?? '', atas_nama: d?.atas_nama ?? '', bpjs_kesehatan: d?.bpjs_kesehatan ?? false, bpjs_tk: d?.bpjs_tk ?? false, bpjs_jp: d?.bpjs_jp ?? false, bpjs_dasar: d?.bpjs_dasar == null ? '' : String(d.bpjs_dasar) });
  const set = (k: 'user_id' | 'jabatan' | 'mulai' | 'selesai' | 'nik' | 'npwp' | 'bank' | 'no_rekening' | 'atas_nama') => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const centang = (k: 'bpjs_kesehatan' | 'bpjs_tk' | 'bpjs_jp', l: string) => <label className="check"><input type="checkbox" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />{l}</label>;
  return (
    <form className="panel stack" noValidate onSubmit={fm.submit(async () => {
      const body = JSON.stringify({ ...f, user_id: f.user_id || undefined, bpjs_dasar: f.bpjs_dasar === '' ? null : Number(f.bpjs_dasar) });
      const r = d ? (await api(`/payroll/pegawai/${d.id}`, { method: 'PUT', body }), d) : await api<{ id: string }>('/payroll/pegawai', { method: 'POST', body });
      ui.toast(d ? 'Data gaji disimpan.' : 'Data gaji dibuat. Isi tarifnya sekarang.'); onDone(r.id);
    })}>
      <h2 style={{ margin: 0 }}>{d ? `Ubah data ${d.nama}` : `Isi data gaji ${untuk?.nama ?? ''}`}</h2>
      {pilihAkun && <Field label="Ganti ke akun" name="user_id" hint="Akun lamanya sudah dihapus. Slip lama ikut pindah ke akun yang dipilih." error={fm.errors.user_id}><select value={f.user_id} onChange={set('user_id')}><option value="">Pilih orangnya</option>{calon.map((x) => <option key={x.id} value={x.id}>{x.nama} ({peran(x.roles)})</option>)}</select></Field>}
      <div className="grid2">
        <Field label="Jabatan di slip" name="jabatan" hint="Kosong = memakai nama perannya" error={fm.errors.jabatan}><input maxLength={80} value={f.jabatan} onChange={set('jabatan')} /></Field>
        <Field label="Mulai bekerja *" name="mulai" error={fm.errors.mulai}><input type="date" required value={f.mulai} onChange={set('mulai')} /></Field>
        <Field label="Berhenti bekerja" name="selesai" hint="Kosong bila masih bekerja" error={fm.errors.selesai}><input type="date" value={f.selesai} onChange={set('selesai')} /></Field>
        <Field label="Bank" name="bank" error={fm.errors.bank}><input maxLength={60} placeholder="mis. BCA" value={f.bank} onChange={set('bank')} /></Field>
        <Field label="Nomor rekening" name="no_rekening" error={fm.errors.no_rekening}><input inputMode="numeric" maxLength={40} value={f.no_rekening} onChange={set('no_rekening')} /></Field>
        <Field label="Atas nama" name="atas_nama" error={fm.errors.atas_nama}><input maxLength={100} value={f.atas_nama} onChange={set('atas_nama')} /></Field>
        <Field label="NIK" name="nik" hint="16 angka, untuk pajak dan BPJS" error={fm.errors.nik}><input inputMode="numeric" maxLength={24} value={f.nik} onChange={set('nik')} /></Field>
        <Field label="NPWP" name="npwp" error={fm.errors.npwp}><input inputMode="numeric" maxLength={24} value={f.npwp} onChange={set('npwp')} /></Field>
      </div>
      <fieldset className="pilihan"><legend>BPJS yang diikuti lewat ECC</legend>{centang('bpjs_kesehatan', 'Kesehatan')}{centang('bpjs_tk', 'Ketenagakerjaan (hari tua, kecelakaan kerja, kematian)')}{centang('bpjs_jp', 'Jaminan pensiun')}</fieldset>
      {(f.bpjs_kesehatan || f.bpjs_tk || f.bpjs_jp) && <Field label="Upah yang dilaporkan ke BPJS (Rp)" name="bpjs_dasar" hint="Kosong = gaji pokok ditambah tunjangan tetap" error={fm.errors.bpjs_dasar}><InputRupiah value={f.bpjs_dasar} onChange={(bpjs_dasar) => setF({ ...f, bpjs_dasar })} /></Field>}
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Simpan</button><button type="button" onClick={onBatal}>Batal</button></div>
    </form>
  );
}

const nilaiTarif = (t: Tarif) => (t.jenis === 'jatah_jam' ? `${t.nominal} jam` : rp(t.nominal));
function FormTarif({ d, onDone }: { d: RinciPegawai; onDone: () => void }) {
  const fm = useForm(), lk = useLookups(), awal = { jenis: '', program_id: '', nominal: '', berlaku: d.tarif_mulai_min && d.tarif_mulai_min > hariIniWib().slice(0, 7) ? d.tarif_mulai_min : hariIniWib().slice(0, 7) };
  const [f, setF] = useState(awal);
  return (
    <form className="card-lite stack" noValidate onSubmit={fm.submit(async () => {
      if (!(await konfirmasiUang({ title: 'Simpan tarif gaji ini?', untuk: d.nama, baris: [['Jenis', TARIF_GAJI[f.jenis as JenisTarifGaji]], f.jenis === 'honor_jam' && ['Program', lk.programs.find((p) => String(p.value) === f.program_id)?.label ?? 'Semua program'], ['Tarif baru', f.jenis === 'jatah_jam' ? `${f.nominal} jam` : rp(Number(f.nominal)), true], ['Berlaku mulai', bulanLabel(`${f.berlaku}-01`)]], catatan: 'Bulan sebelumnya tetap memakai tarif lama.', confirmLabel: 'Simpan tarif' }))) return;
      await api(`/payroll/pegawai/${d.id}/tarif`, { method: 'POST', body: JSON.stringify({ jenis: f.jenis, program_id: f.program_id ? Number(f.program_id) : null, nominal: Number(f.nominal), berlaku: f.berlaku }) });
      ui.toast('Tarif disimpan.'); setF({ ...awal, berlaku: f.berlaku }); onDone();
    })}>
      <h4 style={{ margin: 0 }}>Isi tarif baru</h4>
      <div className="grid2">
        <Field label="Jenis *" name="jenis" error={fm.errors.jenis}><select required value={f.jenis} onChange={(e) => setF({ ...f, jenis: e.target.value, program_id: '' })}><option value="">Pilih jenis</option>{Object.entries(TARIF_GAJI).filter(([k]) => d.guru || !['honor_jam', 'jatah_jam'].includes(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        {f.jenis === 'honor_jam' && <Field label="Program" name="program_id" error={fm.errors.program_id}><select value={f.program_id} onChange={(e) => setF({ ...f, program_id: e.target.value })}><option value="">Semua program</option>{lk.programs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></Field>}
        <Field label={f.jenis === 'jatah_jam' ? 'Jumlah jam sebulan *' : 'Jumlah (Rp) *'} name="nominal" hint={f.jenis === 'jatah_jam' ? 'Jam pertama sebanyak ini tidak mendapat honor lagi' : f.jenis.startsWith('insentif') ? 'Hanya bila berbeda dari yang di tab Pengaturan' : undefined} error={fm.errors.nominal}>{f.jenis === 'jatah_jam' ? <input type="number" required min={0} max={300} step={1} value={f.nominal} onChange={(e) => setF({ ...f, nominal: e.target.value })} /> : <InputRupiah required value={f.nominal} onChange={(nominal) => setF({ ...f, nominal })} />}</Field>
        <Field label="Berlaku mulai bulan *" name="berlaku" hint="Bulan sebelumnya tetap memakai tarif lama" error={fm.errors.berlaku}><input type="month" required value={f.berlaku} onChange={(e) => setF({ ...f, berlaku: e.target.value })} /></Field>
      </div>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Simpan tarif</button></div>
    </form>
  );
}

function FormKasbon({ d, onDone, onBatal }: { d: RinciPegawai; onDone: () => void; onBatal: () => void }) {
  const fm = useForm();
  const [f, setF] = useState({ jumlah: '', cicilan: '', mulai: hariIniWib().slice(0, 7), keterangan: '', perjanjian: false });
  const kali = Number(f.cicilan) > 0 ? Math.ceil(Number(f.jumlah) / Number(f.cicilan)) : 0;
  return (
    <form className="card-lite stack" noValidate onSubmit={fm.submit(async () => { if (!(await konfirmasiUang({ title: 'Catat kasbon ini?', untuk: `${d.nama}, ${f.keterangan}`, baris: [['Jumlah kasbon', rp(Number(f.jumlah)), true], ['Cicilan per bulan', rp(Number(f.cicilan))], ['Lunas dalam', `${kali} kali`], ['Dipotong mulai gaji', bulanLabel(`${f.mulai}-01`)]], confirmLabel: 'Simpan kasbon' }))) return; await api(`/payroll/pegawai/${d.id}/pinjaman`, { method: 'POST', body: JSON.stringify({ ...f, jumlah: Number(f.jumlah), cicilan: Number(f.cicilan) }) }); ui.toast('Kasbon dicatat.'); onDone(); })}>
      <h4 style={{ margin: 0 }}>Catat kasbon</h4>
      <div className="grid2">
        <Field label="Jumlah kasbon (Rp) *" name="jumlah" error={fm.errors.jumlah}><InputRupiah required min={1} value={f.jumlah} onChange={(jumlah) => setF({ ...f, jumlah })} /></Field>
        <Field label="Cicilan per bulan (Rp) *" name="cicilan" hint={kali > 0 ? `Lunas dalam ${kali} kali` : undefined} error={fm.errors.cicilan}><InputRupiah required min={1} value={f.cicilan} onChange={(cicilan) => setF({ ...f, cicilan })} /></Field>
        <Field label="Dipotong mulai gaji bulan *" name="mulai" error={fm.errors.mulai}><input type="month" required value={f.mulai} onChange={(e) => setF({ ...f, mulai: e.target.value })} /></Field>
        <Field label="Keterangan *" name="keterangan" error={fm.errors.keterangan}><input required minLength={3} maxLength={120} value={f.keterangan} onChange={(e) => setF({ ...f, keterangan: e.target.value })} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={f.perjanjian} onChange={(e) => setF({ ...f, perjanjian: e.target.checked })} />Pegawainya sudah menyetujui cicilan ini secara tertulis</label>
      {fm.errors.perjanjian && <small className="field-error" role="alert">{fm.errors.perjanjian}</small>}
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Simpan kasbon</button><button type="button" onClick={onBatal}>Batal</button></div>
    </form>
  );
}

function RincianPegawai({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [d, setD] = useState<RinciPegawai | null>(null);
  const [error, setError] = useState('');
  const [buka, setBuka] = useState<'ubah' | 'kasbon' | null>(null);
  const muat = useCallback(() => { api<RinciPegawai>(`/payroll/pegawai/${id}`).then((x) => { setD(x); setError(''); }).catch((e) => setError(e.message)); }, [id]);
  useEffect(muat, [muat]);
  if (!d) return <div className="panel">{error ? <p className="error" role="alert">{error}</p> : <Loading />}</div>;
  const segar = () => { setBuka(null); muat(); onChanged(); };
  const kirim = async (path: string, method: string, body: object | null, ok: string) => { try { await api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); ui.toast(ok); segar(); } catch (e) { ui.toast((e as Error).message, 'error'); } };
  if (buka === 'ubah') return <FormPegawai d={d} onDone={segar} onBatal={() => setBuka(null)} />;
  const bukaKunci = async () => { if (await ui.confirm({ title: `Buka slip untuk ${d.nama}?`, message: <><p>Pastikan langsung, bertatap muka atau lewat telepon, bahwa {d.nama} sendiri yang memegang akun {d.email} dan sudah mengganti passwordnya.</p><p>Setelah dibuka, pemegang akun ini bisa melihat semua slipnya.</p></>, confirmLabel: 'Sudah dipastikan, buka' })) kirim(`/payroll/pegawai/${id}/buka-slip`, 'POST', {}, 'Slip dibuka.'); };
  const aturCicilan = async (p: Pinjaman) => {
    const v = await ui.ask({ title: 'Ubah cicilan per bulan', message: `${p.keterangan}. Isi 0 untuk menunda cicilan.`, label: 'Cicilan per bulan (angka saja)', required: true, confirmLabel: 'Simpan' });
    if (v === null) return;
    const n = Number(v.replace(/[.\s]/g, ''));
    if (!Number.isInteger(n) || n < 0) return ui.toast('Isi dengan angka, misalnya 250000.', 'error');
    if (!(await konfirmasiUang({ title: n ? 'Ubah cicilan ini?' : 'Tunda cicilan ini?', untuk: `${d.nama}, ${p.keterangan}`, baris: [['Sisa kasbon', rp(p.jumlah - p.dibayar)], ['Cicilan lama', p.cicilan ? rp(p.cicilan) : 'Ditunda'], ['Cicilan baru', n ? rp(n) : 'Ditunda', true]], confirmLabel: 'Simpan' }))) return;
    kirim(`/payroll/pinjaman/${p.id}`, 'PATCH', { cicilan: n }, 'Cicilan diubah.');
  };
  const kunci = d.tarif_mulai_min;
  return (
    <div className="panel stack">
      <div className="toolbar"><div><h2 style={{ margin: 0 }}>{d.nama}</h2><span className="muted">{d.jabatan || peran(d.roles) || 'Tanpa peran'}</span></div>{d.canWrite && <button onClick={() => setBuka('ubah')}>Ubah data</button>}</div>
      {d.perlu_berhenti && <p className="peringatan" style={{ margin: 0 }}>Akunnya sudah nonaktif, tetapi gajinya masih dihitung. Bila sudah berhenti, klik Ubah data dan isi Berhenti bekerja.</p>}
      {d.akun_dihapus && <p className="peringatan" style={{ margin: 0 }}>Akunnya sudah dihapus. Bila orangnya punya akun baru, klik Ubah data untuk memindahkannya.</p>}
      <div className="card-lite">
        <span>Bekerja sejak {tgl(d.mulai)}{d.selesai && ` sampai ${tgl(d.selesai)}`}</span>
        <span>{d.no_rekening ? `${d.bank ?? 'Rekening'} ${d.no_rekening}${d.atas_nama ? `, atas nama ${d.atas_nama}` : ''}` : 'Nomor rekening belum diisi'}</span>
        <small className="muted">NIK {d.nik ?? 'belum diisi'}, NPWP {d.npwp ?? 'belum diisi'}. BPJS: {[d.bpjs_kesehatan && 'Kesehatan', d.bpjs_tk && 'Ketenagakerjaan', d.bpjs_jp && 'Pensiun'].filter(Boolean).join(', ') || 'tidak ikut'}{d.bpjs_dasar !== null && `, upah dilaporkan ${rp(d.bpjs_dasar)}`}.</small>
      </div>
      <div className="card-lite"><div className="toolbar"><span><strong>{d.slip_terkunci ? 'Slip masih terkunci' : 'Slip bisa dibuka pegawainya'}</strong><br /><small className="muted">{d.slip_terkunci ? d.ganti_password ? 'Orangnya belum mengganti password sementara. Minta ia masuk dan membuat passwordnya sendiri dulu.' : 'Pastikan dulu bahwa orangnya sendiri yang memegang akun ini.' : `Dibuka ${d.slip_dibuka_oleh ?? '-'}, ${tglJam(d.slip_dibuka_at)}. Terkunci lagi bila passwordnya diatur lewat orang lain.`}</small></span>
        {d.canWrite && d.slip_terkunci && !d.akun_dihapus && <button disabled={d.ganti_password} onClick={bukaKunci}>Buka slip</button>}</div></div>
      <h3 style={{ margin: 0 }}>Tarif</h3>
      {!d.tarif.length && <p className="muted" style={{ margin: 0 }}>Belum ada tarif, jadi gajinya masih 0.</p>}
      {(Object.keys(TARIF_GAJI) as JenisTarifGaji[]).filter((j) => d.tarif.some((t) => t.jenis === j)).map((j) => <div key={j} className="klaim-row"><strong>{TARIF_GAJI[j]}</strong>
        {d.tarif.filter((t) => t.jenis === j).map((t) => <div key={t.id} className="toolbar"><span>{nilaiTarif(t)}{t.program && `, ${t.program}`} <small className="muted">mulai {bulanLabel(t.berlaku)}</small></span>
          {d.canWrite && (!kunci || t.berlaku.slice(0, 7) >= kunci) && <Aksi ikon={Trash2} label="Hapus tarif" bahaya tanya={{ judul: 'Hapus tarif ini?', isi: `${TARIF_GAJI[j]}, ${nilaiTarif(t)}` }} onClick={() => kirim(`/payroll/pegawai/${id}/tarif/${t.id}`, 'DELETE', null, 'Tarif dihapus.')} />}</div>)}</div>)}
      {d.canWrite && <FormTarif d={d} onDone={segar} />}
      <div className="toolbar"><h3 style={{ margin: 0 }}>Kasbon</h3>{d.canWrite && buka !== 'kasbon' && <button onClick={() => setBuka('kasbon')}>Catat kasbon</button>}</div>
      {buka === 'kasbon' && <FormKasbon d={d} onDone={segar} onBatal={() => setBuka(null)} />}
      {!d.pinjaman.length && buka !== 'kasbon' && <p className="muted" style={{ margin: 0 }}>Tidak ada kasbon.</p>}
      {d.pinjaman.map((p) => { const sisa = p.jumlah - p.dibayar, jalan = !p.batal && sisa > 0; return <div key={p.id} className="klaim-row"><div className="toolbar"><span><strong>{rp(p.jumlah)}</strong>, {p.keterangan} <span className={`status ${jalan ? 'pending' : p.batal ? 'cancelled' : 'approved'}`}>{jalan ? `Sisa ${rp(sisa)}` : p.batal ? 'Dihentikan' : 'Lunas'}</span><br /><small className="muted">{p.cicilan ? `Dicicil ${rp(p.cicilan)} per bulan` : 'Cicilan ditunda'}, mulai {bulanLabel(p.mulai)}</small></span>
        {d.canWrite && jalan && <div className="actions"><button onClick={() => aturCicilan(p)}>Ubah cicilan</button><Aksi ikon={Trash2} label="Hentikan" bahaya tanya={{ judul: 'Hentikan kasbon ini?', isi: `Sisa ${rp(sisa)} tidak dipotong lagi dari gaji.`, tombol: 'Hentikan' }} onClick={() => kirim(`/payroll/pinjaman/${p.id}`, 'PATCH', { batal: true }, 'Kasbon dihentikan.')} /></div>}</div></div>; })}
    </div>
  );
}

function DataGaji() {
  const [belum, setBelum] = useState(false);
  const list = usePaged<Pegawai, { canWrite: boolean; belum_ada_data: number }>('/payroll/pegawai', belum ? { isi: 'belum' } : undefined);
  const [sel, setSel] = useState<string | null>(null);
  const [baru, setBaru] = useState<Pegawai | null>(null);
  const d = list.data;
  return (
    <div className="stack">
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {d && d.canWrite && d.belum_ada_data > 0 && <p className="notice">{d.belum_ada_data} orang belum diisi data gajinya. Isi hanya yang digaji ECC, dan biarkan yang lain.</p>}
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari nama atau email…" /><label className="check"><input type="checkbox" checked={belum} onChange={(e) => setBelum(e.target.checked)} />Belum diisi saja</label></div>
      <div className="panel"><table data-kartu="Nama,Kelengkapan,Slip">
        <thead><tr><th>Nama</th><th>Mulai bekerja</th><th>Kelengkapan</th><th>Slip</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>
          {d && !list.items.length && <BarisKosong kolom={5} judul={list.q ? 'Tidak ada yang cocok' : belum ? 'Semua sudah diisi' : 'Belum ada pegawai'}>{list.q ? 'Ubah kata pencariannya.' : 'Setiap orang yang punya akun portal muncul di sini.'}</BarisKosong>}
          {list.items.map((x) => { const id = x.id, kurang = [!x.ada_tarif && 'tarif', !x.ada_rekening && 'rekening'].filter(Boolean); return <tr key={x.user_id} className={x.selesai && x.selesai < hariIniWib() ? 'dim' : ''}>
            <td>{x.nama}<br /><small className="muted">{x.jabatan || peran(x.roles)}</small></td><td>{x.mulai ? tgl(x.mulai) : '-'}{x.selesai && <><br /><small className="muted">berhenti {tgl(x.selesai)}</small></>}</td>
            <td>{!id ? <span className="status">Belum diisi</span> : x.perlu_berhenti ? <span className="status pending">Isi tanggal berhenti</span> : kurang.length ? <span className="status pending">Belum ada {kurang.join(' dan ')}</span> : <span className="status approved">Lengkap</span>}</td>
            <td>{id ? <span className={`status ${x.slip_terkunci ? 'pending' : 'approved'}`}>{x.slip_terkunci ? 'Terkunci' : 'Terbuka'}</span> : '-'}</td>
            <td><div className="actions">{id ? <Aksi ikon={d?.canWrite ? Pencil : Eye} label={d?.canWrite ? 'Buka dan ubah' : 'Lihat'} onClick={() => setSel(id)} /> : d?.canWrite && <Aksi ikon={Pencil} label="Isi data gaji" onClick={() => setBaru(x)} />}</div></td></tr>; })}
        </tbody>
      </table><Pager data={d} onPage={list.setPage} /></div>
      {baru && <Drawer isian onClose={() => setBaru(null)}><FormPegawai untuk={baru} onDone={(id) => { setBaru(null); setSel(id); list.reload(); }} onBatal={() => setBaru(null)} /></Drawer>}
      {sel && <Drawer isian={d?.canWrite} onClose={() => setSel(null)}><RincianPegawai key={sel} id={sel} onChanged={list.reload} /></Drawer>}
    </div>
  );
}

/* ===================== PENGATURAN ===================== */
interface Iuran { ecc: number | ''; pekerja: number | ''; batas: number | null }
interface Atur { insentif: Record<TugasUjian, number>; bpjs: Record<string, Iuran>; canWrite: boolean }
const BPJS: [string, string][] = [['kesehatan', 'Kesehatan'], ['jht', 'Jaminan hari tua'], ['jp', 'Jaminan pensiun'], ['jkk', 'Kecelakaan kerja'], ['jkm', 'Kematian']];
const PER: Record<TugasUjian, string> = { soal: 'per naskah', penguji: 'per siswa', pengawas: 'per ujian' };
function PengaturanGaji() {
  const fm = useForm();
  const [d, setD] = useState<Atur | null>(null);
  useEffect(() => { api<Atur>('/payroll/pengaturan').then(setD).catch(fm.fail); }, []);
  if (!d) return fm.error ? <p className="error" role="alert">{fm.error}</p> : <Loading />;
  const iuran = (k: string, x: Partial<Iuran>) => setD({ ...d, bpjs: { ...d.bpjs, [k]: { ...d.bpjs[k]!, ...x } } });
  const angka = (e: { target: { value: string } }) => (e.target.value === '' ? '' as const : Number(e.target.value));
  return (
    <form className="stack" noValidate onSubmit={fm.submit(async () => { const { canWrite: _, ...isi } = d; if (!(await konfirmasiUang({ title: 'Simpan pengaturan payroll?', baris: (Object.keys(TUGAS_UJIAN) as TugasUjian[]).map((k) => [`${TUGAS_UJIAN[k]}, ${PER[k]}`, rp(Number(d.insentif[k]))] as const), catatan: 'Insentif dan iuran BPJS ini dipakai untuk hitungan gaji berikutnya.', confirmLabel: 'Simpan pengaturan' }))) return; await api('/payroll/pengaturan', { method: 'PUT', body: JSON.stringify(isi) }); ui.toast('Pengaturan payroll disimpan.'); })}>
      <fieldset disabled={!d.canWrite} className="stack" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="panel stack"><h2 style={{ margin: 0 }}>Insentif ujian</h2>
          <p className="muted" style={{ margin: 0 }}>Berlaku untuk semua orang, kecuali yang punya nominal sendiri di Data gaji. Petugasnya ditunjuk di menu Ujian.</p>
          <div className="grid2">{(Object.keys(TUGAS_UJIAN) as TugasUjian[]).map((k) => <Field key={k} label={`${TUGAS_UJIAN[k]}, ${PER[k]} (Rp)`} name={`insentif.${k}`} error={fm.errors[`insentif.${k}`]}><InputRupiah required value={d.insentif[k]} onChange={(v) => setD({ ...d, insentif: { ...d.insentif, [k]: Number(v) } })} /></Field>)}</div></div>
        <div className="panel stack"><h2 style={{ margin: 0 }}>Iuran BPJS</h2>
          <p className="muted" style={{ margin: 0 }}>Persen dari upah yang dilaporkan. Cocokkan dengan tagihan BPJS ECC setiap kali aturannya berubah.</p>
          <table data-kartu="Program,Dibayar ECC (%),Dipotong dari gaji (%),Upah tertinggi yang dihitung"><thead><tr><th>Program</th><th>Dibayar ECC (%)</th><th>Dipotong dari gaji (%)</th><th>Upah tertinggi yang dihitung</th></tr></thead><tbody>
            {BPJS.map(([k, l]) => { const x = d.bpjs[k]!; return <tr key={k}><td>{l}</td>
              <td><input className="num" type="number" required min={0} max={20} step="0.01" aria-label={`${l}, dibayar ECC`} value={x.ecc} onChange={(e) => iuran(k, { ecc: angka(e) })} /></td>
              <td><input className="num" type="number" required min={0} max={20} step="0.01" aria-label={`${l}, dipotong dari gaji`} value={x.pekerja} onChange={(e) => iuran(k, { pekerja: angka(e) })} /></td>
              <td>{x.batas === null ? 'Tanpa batas' : <InputRupiah aria-label={`${l}, upah tertinggi`} min={1} required value={x.batas} onChange={(v) => iuran(k, { batas: Number(v) })} />}</td></tr>; })}</tbody></table></div>
      </fieldset>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      {Object.keys(fm.errors).length > 0 && <p className="error" role="alert">Ada angka yang belum benar. Persen diisi 0 sampai 20.</p>}
      {d.canWrite && <div className="actions"><button className="primary" disabled={fm.busy}>Simpan pengaturan</button></div>}
    </form>
  );
}

const TAB: [string, string][] = [['bulanan', 'Bulanan'], ['thr', 'THR'], ['data', 'Data gaji'], ['pengaturan', 'Pengaturan']];
export default function Payroll() {
  const [sp, setSp] = useSearchParams();
  const tab = TAB.some(([k]) => k === sp.get('tab')) ? sp.get('tab')! : 'bulanan';
  return (
    <section className="stack">
      <div className="tabs" role="tablist" aria-label="Payroll">{TAB.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setSp(k === 'bulanan' ? {} : { tab: k })}>{l}</button>)}</div>
      {tab === 'thr' ? <HitunganThr /> : tab === 'data' ? <DataGaji /> : tab === 'pengaturan' ? <PengaturanGaji /> : <Bulanan />}
    </section>
  );
}
