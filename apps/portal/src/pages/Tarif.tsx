import { konfirmasiUang } from '../components/konfirmasiUang';
import { Pencil } from 'lucide-react';
import { JENIS_TARIF, JENIS_TARIF_LABEL, labelTarif, type JenisTarif } from '@ecc/shared';
import { tglJam, useRealtime } from '@ecc/ui';
import SetujuiSemua from '../components/SetujuiSemua';
import Aksi from '../components/Aksi';
import { ui } from '../components/Ui';
import { useRef, useState } from 'react';
import { api } from '../api';
import { InputRupiah } from '@ecc/ui';
import AdaPersetujuan from '../components/AdaPersetujuan';
import Kosong, { BarisKosong } from '../components/Kosong';
import Field from '../components/Field';
import { useForm } from '../form';
import { useLookups } from './Lookups';
import { useEffect } from 'react';
import { rp } from './Tagihan';
import { Potong } from '../paging';

interface Row { id: string; program_id: number; program: string; level_id: string | null; level: string | null; tipe: string; harga: number }
type Harga = Record<JenisTarif, string>;
const KOSONG: Harga = { bulanan: '', paket23: '', paket4plus: '', privat8: '', ujian: '' };
/** Satu baris per level: harga per bulan menurut lamanya, dan biaya ujian. */
interface Baris { kunci: string; program_id: number; program: string; level_id: string | null; level: string | null; harga: Partial<Record<JenisTarif, number>> }
function perLevel(rows: Row[]): Baris[] {
  const m = new Map<string, Baris>();
  for (const r of rows) {
    const kunci = `${r.program_id}:${r.level_id ?? ''}`;
    const b = m.get(kunci) ?? { kunci, program_id: r.program_id, program: r.program, level_id: r.level_id, level: r.level, harga: {} };
    b.harga[r.tipe as JenisTarif] = r.harga;
    m.set(kunci, b);
  }
  return [...m.values()];
}

interface Usulan { id: string; program: string; level: string | null; tipe: string; harga: number | null; harga_lama: number | null; status: string; reason: string | null; requested_by_name: string | null; decided_by_name: string | null; created_at: string; milik: boolean; boleh: boolean }
const STATUS: Record<string, [string, string]> = { pending: ['Menunggu', 'pending'], approved: ['Disetujui', 'approved'], rejected: ['Ditolak', 'rejected'], cancelled: ['Dibatalkan', 'cancelled'] };
const harga = (n: number | null) => (n === null ? 'tidak ada' : rp(n));

/** Usulan tarif: diajukan Koordinator Program, diputuskan Principal, Admin, atau SA. */
function DaftarUsulan({ menunggu = false, tick, onChanged }: { menunggu?: boolean; tick: number; onChanged: () => void }) {
  const [rows, setRows] = useState<Usulan[] | null>(null);
  const [busy, setBusy] = useState(false);
  const muat = () => { api<{ items: Usulan[] }>('/keuangan/tarif/usulan').then((d) => setRows(menunggu ? d.items.filter((u) => u.status === 'pending') : d.items)).catch(() => {}); };
  useEffect(muat, [tick]);
  const kirim = async (u: Usulan, path: string, body: object | undefined, ok: string) => {
    setBusy(true);
    try { await api(`/keuangan/tarif/usulan/${u.id}/${path}`, { method: 'POST', body: body && JSON.stringify(body) }); ui.toast(ok); onChanged(); }
    catch (e) { ui.toast((e as Error).message, 'error'); muat(); } finally { setBusy(false); }
  };
  const nama = (u: Usulan) => `${u.program}, ${u.level ?? 'semua level'}, ${labelTarif(u.tipe)}`;
  const setuju = async (u: Usulan) => { if (await ui.confirm({ title: 'Setujui usulan tarif ini?', message: <><p><strong>{nama(u)}</strong></p><p>{harga(u.harga_lama)} menjadi {harga(u.harga)}. Berlaku untuk tagihan berikutnya, bukan tagihan yang sudah dibuat.</p></>, confirmLabel: 'Setujui' })) kirim(u, 'decide', { decision: 'approve' }, 'Tarif baru berlaku.'); };
  const tolak = async (u: Usulan) => { const reason = await ui.ask({ title: 'Tolak usulan tarif ini?', message: nama(u), label: 'Alasan penolakan', required: true, confirmLabel: 'Tolak', danger: true }); if (reason) kirim(u, 'decide', { decision: 'reject', reason }, 'Usulan ditolak.'); };
  if (menunggu && rows && !rows.length) return <div className="panel"><Kosong judul="Tidak ada usulan yang menunggu">Koordinator Program mengusulkan tarif dari menu Tarif.</Kosong></div>;
  if (!rows?.length) return null;
  return (
    <section className="panel stack">
      {!menunggu && <h3 style={{ margin: 0 }}>Usulan tarif</h3>}
      {menunggu && <SetujuiSemua dasar="/keuangan/tarif/usulan" benda="usulan tarif" akibat="Berlaku untuk tagihan berikutnya, bukan tagihan yang sudah dibuat." topik={['keuangan']} versi={rows} onSelesai={onChanged} />}
      <Potong rows={rows}>{(isi, pager) => <>{isi.map((u) => { const [l, c] = STATUS[u.status] ?? [u.status, '']; return (
        <div key={u.id} className="klaim-row">
          <div className="toolbar"><span><strong>{nama(u)}</strong><br />{u.harga === null ? <>Dihapus, sebelumnya {harga(u.harga_lama)}</> : <>{harga(u.harga_lama)} menjadi <strong>{rp(u.harga)}</strong></>}</span><span className={`status ${c}`}>{l}</span></div>
          <small className="muted">Diusulkan {u.requested_by_name ?? '-'}, {tglJam(u.created_at)}{u.decided_by_name && `. Diputuskan ${u.decided_by_name}`}{u.reason && `. Alasan: ${u.reason}`}</small>
          {(u.boleh || (u.milik && u.status === 'pending')) && <div className="actions">
            {u.boleh && <><button className="primary" disabled={busy} onClick={() => setuju(u)}>Setujui</button><button className="danger" disabled={busy} onClick={() => tolak(u)}>Tolak</button></>}
            {u.milik && u.status === 'pending' && <button disabled={busy} onClick={() => kirim(u, 'cancel', undefined, 'Usulan dibatalkan.')}>Batalkan usulan</button>}
          </div>}
        </div>); })}{pager}</>}</Potong>
    </section>
  );
}

/** Isi tab Usulan tarif di halaman Persetujuan. */
export function UsulanMenunggu() {
  const [tick, setTick] = useState(0);
  const segarkan = () => setTick((t) => t + 1);
  useRealtime(['keuangan'], segarkan);
  return <DaftarUsulan menunggu tick={tick} onChanged={segarkan} />;
}

export default function Tarif() {
  const lk = useLookups();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [hak, setHak] = useState({ canWrite: false, canPropose: false, canDecide: false });
  const { canWrite, canPropose, canDecide } = hak;
  const [tick, setTick] = useState(0);
  const [msg, setMsg] = useState('');
  const [f, setF] = useState({ program_id: '', level_id: '' });
  const [isi, setIsi] = useState<Harga>(KOSONG);
  const form = useRef<HTMLFormElement>(null);
  const fm = useForm();
  useEffect(() => { api<{ items: Row[] } & typeof hak>('/keuangan/tarif').then((d) => { setRows(d.items); setHak(d); }).catch((e) => ui.toast((e as Error).message, 'error')); }, [tick]);
  useRealtime(['keuangan'], () => setTick((t) => t + 1));
  const levels = lk.levels.filter((l) => String(l.group) === f.program_id);
  const baris = rows && perLevel(rows);
  const berlaku = (program: string, level: string) => rows?.filter((r) => String(r.program_id) === program && (r.level_id ?? '') === level) ?? [];
  /** Memilih program atau level mengisi formulir dengan harga yang berlaku sekarang. */
  const pilih = (program_id: string, level_id: string) => {
    setF({ program_id, level_id }); setMsg(''); fm.clear();
    setIsi({ ...KOSONG, ...Object.fromEntries(berlaku(program_id, level_id).map((r) => [r.tipe, String(r.harga)])) });
  };
  const simpan = async () => {
    const kini = berlaku(f.program_id, f.level_id);
    const lama = (j: JenisTarif) => kini.find((r) => r.tipe === j);
    const ubah = JENIS_TARIF.filter((j) => isi[j] !== String(lama(j)?.harga ?? ''));
    if (!ubah.length) { setMsg('Tidak ada perubahan.'); return; }
    const hapus = ubah.some((j) => isi[j] === '');
    if (!(await konfirmasiUang({
      title: canWrite ? 'Simpan tarif ini?' : 'Kirim usulan tarif ini?', untuk: `${lk.programs.find((p) => String(p.value) === f.program_id)?.label ?? ''}, ${levels.find((l) => String(l.value) === f.level_id)?.label ?? 'semua level'}`,
      baris: ubah.map((j) => [JENIS_TARIF_LABEL[j], `${harga(lama(j)?.harga ?? null)} menjadi ${isi[j] === '' ? 'dihapus' : rp(Number(isi[j]))}`] as const),
      catatan: `${hapus ? 'Harga yang dihapus tidak lagi dipakai. ' : ''}Berlaku untuk tagihan berikutnya, bukan tagihan yang sudah dibuat.`, confirmLabel: canWrite ? 'Simpan tarif' : 'Kirim usulan', danger: hapus,
    }))) return;
    try {
      for (const j of ubah) {
        const body = { program_id: Number(f.program_id), level_id: f.level_id || null, tipe: j, harga: isi[j] === '' ? null : Number(isi[j]) };
        if (!canWrite) await api('/keuangan/tarif/usulan', { method: 'POST', body: JSON.stringify(body) });
        else if (body.harga === null) await api(`/keuangan/tarif/${lama(j)!.id}`, { method: 'DELETE' });
        else await api('/keuangan/tarif', { method: 'PUT', body: JSON.stringify(body) });
      }
      setMsg(canWrite ? 'Tarif disimpan.' : 'Usulan terkirim. Tarif lama tetap berlaku sampai disetujui Principal.');
    } finally { setTick((t) => t + 1); }
  };
  return (
    <div className="stack">
      {msg && <p className="notice" role="status">{msg}</p>}
      <p className="muted" style={{ margin: 0 }}>Harga biaya kursus adalah harga per bulan. Untuk pembayaran 2 sampai 6 bulan, totalnya dihitung sendiri: harga per bulan dikali jumlah bulannya. Level Private dibayar per 8 pertemuan, dan hanya bisa dipilih bila tarif privatnya diisi. Tarif level didahulukan; jika tidak ada dipakai tarif umum program.</p>
      <AdaPersetujuan jenis="tarif" isi="usulan tarif" />
      {(canDecide || canPropose) && <DaftarUsulan tick={tick} onChanged={() => setTick((t) => t + 1)} />}
      {(canWrite || canPropose) && (
        <form ref={form} className="panel stack" noValidate onSubmit={fm.submit(simpan)}>
          <h3 style={{ margin: 0 }}>{canWrite ? 'Atur tarif' : 'Usulkan tarif'}</h3>
          {!canWrite && <p className="muted" style={{ margin: 0 }}>Harga baru berlaku setelah disetujui Principal, Admin, atau SA.</p>}
          <div className="grid2">
            <Field label="Program *" name="program_id" error={fm.errors.program_id}><select required value={f.program_id} onChange={(e) => pilih(e.target.value, '')}><option value="">Pilih program</option>{lk.programs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></Field>
            <Field label="Level" name="level_id" hint="Kosongkan untuk semua level" error={fm.errors.level_id}><select value={f.level_id} onChange={(e) => pilih(f.program_id, e.target.value)}><option value="">Semua level</option>{levels.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></Field>
          </div>
          <div className="grid2 empat">
            {JENIS_TARIF.map((j) => <Field key={j} label={`${JENIS_TARIF_LABEL[j]} (Rp)`} name={j} hint={j === 'ujian' ? 'Sekali ikut, terisi saat ujian baru dibuat' : j === 'privat8' ? 'Sekali bayar untuk 8 pertemuan' : 'Per bulan'} error={fm.errors[j]}><InputRupiah value={isi[j]} onChange={(v) => setIsi({ ...isi, [j]: v })} /></Field>)}
          </div>
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <div><button className="primary" disabled={fm.busy || !rows}>{canWrite ? 'Simpan tarif' : 'Kirim usulan'}</button></div>
        </form>
      )}
      <div className="panel">
        <Potong rows={baris ?? []}>{(isi, pager) => <><table data-kartu="Program,Level,1 bulan">
          <thead><tr><th>Program</th><th>Level</th>{JENIS_TARIF.map((j) => <th key={j}>{JENIS_TARIF_LABEL[j]}</th>)}{(canWrite || canPropose) && <th className="kol-aksi">Aksi</th>}</tr></thead>
          <tbody>
            {baris && baris.length === 0 && <BarisKosong kolom={8} judul="Belum ada tarif">Tagihan biaya kursus baru bisa dibuat setelah tarifnya ada.{canWrite && ' Isi formulir Atur tarif di atas.'}{canPropose && ' Kirim usulannya di atas.'}</BarisKosong>}
            {!baris && <tr><td colSpan={8} className="muted">Memuat…</td></tr>}
            {isi.map((r) => (
              <tr key={r.kunci}><td>{r.program}</td><td>{r.level ?? 'Semua level'}</td>{JENIS_TARIF.map((j) => <td key={j} className="nw">{r.harga[j] === undefined ? '-' : rp(r.harga[j])}</td>)}
                {(canWrite || canPropose) && <td><div className="actions"><Aksi ikon={Pencil} label={canWrite ? 'Ubah' : 'Usulkan perubahan'} onClick={() => { pilih(String(r.program_id), r.level_id ?? ''); form.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }} /></div></td>}</tr>
            ))}
          </tbody>
        </table>{pager}</>}</Potong>
      </div>
    </div>
  );
}
