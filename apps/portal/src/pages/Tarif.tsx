import { Trash2 } from 'lucide-react';
import { JENIS_TARIF_LABEL } from '@ecc/shared';
import { tglJam, useRealtime } from '@ecc/ui';
import SetujuiSemua from '../components/SetujuiSemua';
import Aksi from '../components/Aksi';
import { ui } from '../components/Ui';
import { useState } from 'react';
import { api } from '../api';
import { InputRupiah } from '@ecc/ui';
import AdaPersetujuan from '../components/AdaPersetujuan';
import Kosong, { BarisKosong } from '../components/Kosong';
import Field from '../components/Field';
import { useForm } from '../form';
import { useLookups } from './Lookups';
import { useEffect } from 'react';
import { rp } from './Tagihan';

interface Row { id: string; program_id: number; program: string; level_id: string | null; level: string | null; tipe: string; harga: number }
const TIPE: Record<string, string> = JENIS_TARIF_LABEL;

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
  const nama = (u: Usulan) => `${u.program}, ${u.level ?? 'semua level'}, ${TIPE[u.tipe]}`;
  const setuju = async (u: Usulan) => { if (await ui.confirm({ title: 'Setujui usulan tarif ini?', message: <><p><strong>{nama(u)}</strong></p><p>{harga(u.harga_lama)} menjadi {harga(u.harga)}. Berlaku untuk tagihan berikutnya, bukan tagihan yang sudah dibuat.</p></>, confirmLabel: 'Setujui' })) kirim(u, 'decide', { decision: 'approve' }, 'Tarif baru berlaku.'); };
  const tolak = async (u: Usulan) => { const reason = await ui.ask({ title: 'Tolak usulan tarif ini?', message: nama(u), label: 'Alasan penolakan', required: true, confirmLabel: 'Tolak', danger: true }); if (reason) kirim(u, 'decide', { decision: 'reject', reason }, 'Usulan ditolak.'); };
  if (menunggu && rows && !rows.length) return <div className="panel"><Kosong judul="Tidak ada usulan yang menunggu">Koordinator Program mengusulkan tarif dari menu Tarif.</Kosong></div>;
  if (!rows?.length) return null;
  return (
    <section className="panel stack">
      {!menunggu && <h3 style={{ margin: 0 }}>Usulan tarif</h3>}
      {menunggu && <SetujuiSemua dasar="/keuangan/tarif/usulan" benda="usulan tarif" akibat="Berlaku untuk tagihan berikutnya, bukan tagihan yang sudah dibuat." topik={['keuangan']} versi={rows} onSelesai={onChanged} />}
      {rows.map((u) => { const [l, c] = STATUS[u.status] ?? [u.status, '']; return (
        <div key={u.id} className="klaim-row">
          <div className="toolbar"><span><strong>{nama(u)}</strong><br />{u.harga === null ? <>Dihapus, sebelumnya {harga(u.harga_lama)}</> : <>{harga(u.harga_lama)} menjadi <strong>{rp(u.harga)}</strong></>}</span><span className={`status ${c}`}>{l}</span></div>
          <small className="muted">Diusulkan {u.requested_by_name ?? '-'}, {tglJam(u.created_at)}{u.decided_by_name && `. Diputuskan ${u.decided_by_name}`}{u.reason && `. Alasan: ${u.reason}`}</small>
          {(u.boleh || (u.milik && u.status === 'pending')) && <div className="actions">
            {u.boleh && <><button className="primary" disabled={busy} onClick={() => setuju(u)}>Setujui</button><button className="danger" disabled={busy} onClick={() => tolak(u)}>Tolak</button></>}
            {u.milik && u.status === 'pending' && <button disabled={busy} onClick={() => kirim(u, 'cancel', undefined, 'Usulan dibatalkan.')}>Batalkan usulan</button>}
          </div>}
        </div>); })}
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
  const [f, setF] = useState({ program_id: '', level_id: '', tipe: 'bulanan', harga: '' });
  const fm = useForm();
  useEffect(() => { api<{ items: Row[] } & typeof hak>('/keuangan/tarif').then((d) => { setRows(d.items); setHak(d); }).catch((e) => ui.toast((e as Error).message, 'error')); }, [tick]);
  useRealtime(['keuangan'], () => setTick((t) => t + 1));
  const levels = lk.levels.filter((l) => String(l.group) === f.program_id);
  return (
    <div className="stack">
      {msg && <p className="notice" role="status">{msg}</p>}
      <p className="muted" style={{ margin: 0 }}>Tarif level tertentu didahulukan; jika tidak ada dipakai tarif umum program. Harga paket adalah harga total untuk semua bulannya. Tarif ujian / try out terisi otomatis saat ujian baru dibuat.</p>
      <AdaPersetujuan jenis="tarif" isi="usulan tarif" />
      {(canDecide || canPropose) && <DaftarUsulan tick={tick} onChanged={() => setTick((t) => t + 1)} />}
      {(canWrite || canPropose) && (
        <form className="panel stack" noValidate onSubmit={fm.submit(async () => {
          await api(canWrite ? '/keuangan/tarif' : '/keuangan/tarif/usulan', { method: canWrite ? 'PUT' : 'POST', body: JSON.stringify({ program_id: Number(f.program_id), level_id: f.level_id || null, tipe: f.tipe, harga: f.harga === '' ? undefined : Number(f.harga) }) });
          setMsg(canWrite ? 'Tarif disimpan.' : 'Usulan terkirim. Tarif lama tetap berlaku sampai disetujui Principal.'); setTick((t) => t + 1);
        })}>
          <h3 style={{ margin: 0 }}>{canWrite ? 'Atur tarif' : 'Usulkan tarif'}</h3>
          {!canWrite && <p className="muted" style={{ margin: 0 }}>Harga baru berlaku setelah disetujui Principal, Admin, atau SA.</p>}
          <div className="grid2 empat">
            <Field label="Program *" name="program_id" error={fm.errors.program_id}><select required value={f.program_id} onChange={(e) => setF({ ...f, program_id: e.target.value, level_id: '' })}><option value="">Pilih program</option>{lk.programs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></Field>
            <Field label="Level" name="level_id" hint="Kosongkan untuk semua level" error={fm.errors.level_id}><select value={f.level_id} onChange={(e) => setF({ ...f, level_id: e.target.value })}><option value="">Semua level</option>{levels.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></Field>
            <Field label="Jenis tarif *" name="tipe" error={fm.errors.tipe}><select value={f.tipe} onChange={(e) => setF({ ...f, tipe: e.target.value })}>{Object.entries(TIPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Harga (Rp) *" name="harga" error={fm.errors.harga}><InputRupiah required value={f.harga} onChange={(harga) => setF({ ...f, harga })} /></Field>
          </div>
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <div><button className="primary" disabled={fm.busy}>{canWrite ? 'Simpan tarif' : 'Kirim usulan'}</button></div>
        </form>
      )}
      <div className="panel">
        <table data-kartu="Program,Level,Jenis,Harga">
          <thead><tr><th>Program</th><th>Level</th><th>Jenis</th><th>Harga</th>{(canWrite || canPropose) && <th className="kol-aksi">Aksi</th>}</tr></thead>
          <tbody>
            {rows && rows.length === 0 && <BarisKosong kolom={5} judul="Belum ada tarif">Tagihan biaya kursus baru bisa dibuat setelah tarifnya ada.{canWrite && ' Isi formulir Atur tarif di atas.'}{canPropose && ' Kirim usulannya di atas.'}</BarisKosong>}
            {!rows && <tr><td colSpan={5} className="muted">Memuat…</td></tr>}
            {rows?.map((r) => (
              <tr key={r.id}><td>{r.program}</td><td>{r.level ?? 'Semua level'}</td><td>{TIPE[r.tipe]}</td><td>{rp(r.harga)}</td>
                {canPropose && <td><div className="actions"><Aksi ikon={Trash2} label="Usulkan hapus" bahaya tanya={{ judul: 'Usulkan menghapus tarif ini?', isi: <strong>{r.program}, {r.level ?? 'semua level'}, {TIPE[r.tipe]}: {rp(r.harga)}</strong>, tombol: 'Kirim usulan' }} onClick={async () => { try { await api('/keuangan/tarif/usulan', { method: 'POST', body: JSON.stringify({ program_id: r.program_id, level_id: r.level_id, tipe: r.tipe, harga: null }) }); ui.toast('Usulan terkirim.'); setTick((t) => t + 1); } catch (e) { ui.toast((e as Error).message, 'error'); } }} /></div></td>}
                {canWrite && <td><div className="actions"><Aksi ikon={Trash2} label="Hapus" bahaya tanya={{ judul: 'Hapus tarif ini?', isi: <strong>{r.program}, {r.level ?? 'semua level'}, {TIPE[r.tipe]}: {rp(r.harga)}</strong>, tombol: 'Hapus tarif' }} onClick={async () => { try { await api(`/keuangan/tarif/${r.id}`, { method: 'DELETE' }); setTick((t) => t + 1); } catch (e) { ui.toast((e as Error).message, 'error'); } }} /></div></td>}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
