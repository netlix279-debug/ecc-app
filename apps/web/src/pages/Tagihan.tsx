import { useEffect, useState } from 'react';
import { prepareBukti, printKwitansi, type Upload } from '@ecc/ui';
import { api } from '../api';
import Field from '../Field';
import { useForm } from '../form';
import Loading from '../Loading';
import { usePublicInfo } from '../contact';

interface T { id: string; nomor: string; jenis: string; deskripsi: string; jumlah: number; dibayar: number; sisa: number; status: string; jatuh_tempo: string; diskon: number; diskon_alasan: string | null; klaim_status: string | null; klaim_alasan: string | null }
interface Res { items: T[]; total: number; page: number; pageSize: number; total_sisa: number }
interface Detail extends T { siswa_nama: string; no_induk: string; pembayaran: { id: string; jumlah: number; metode: string; tanggal: string; dicatat_oleh: string | null }[] }
const rp = (n: number) => 'Rp ' + Math.round(n).toLocaleString('id-ID');
const LABEL: Record<string, string> = { belum_bayar: 'Belum bayar', sebagian: 'Dibayar sebagian', lunas: 'Lunas', batal: 'Dibatalkan' };
const today = () => new Date().toISOString().slice(0, 10);

function BayarForm({ t, onDone, onCancel }: { t: T; onDone: () => void; onCancel: () => void }) {
  const info = usePublicInfo();
  const fm = useForm();
  const [f, setF] = useState({ jumlah: String(t.sisa), metode: 'transfer', tanggal: today(), catatan: '' });
  const [file, setFile] = useState<Upload | null>(null);
  const [fileErr, setFileErr] = useState('');
  const pick = async (x: File | undefined) => {
    setFileErr(''); setFile(null); if (!x) return;
    try { setFile(await prepareBukti(x)); } catch (e) { setFileErr((e as Error).message); }
  };
  return (
    <form className="bayar-form" noValidate onSubmit={fm.submit(async () => {
      if (!file) { fm.setErrors({ bukti: 'Unggah foto atau PDF bukti pembayaran' }); return; }
      await api(`/keuangan/tagihan/${t.id}/klaim`, { method: 'POST', body: JSON.stringify({ jumlah: Number(f.jumlah), metode: f.metode, tanggal: f.tanggal, catatan: f.catatan || undefined, bukti: file }) });
      onDone();
    })}>
      <strong>Kirim bukti pembayaran</strong>
      {info?.info_pembayaran && <pre className="pay">{info.info_pembayaran}</pre>}
      <div className="grid">
        <Field label="Jumlah dibayar (Rp)" name="jumlah" hint={`Sisa tagihan ${rp(t.sisa)}`} error={fm.errors.jumlah}><input type="number" inputMode="numeric" min={1} max={t.sisa} required value={f.jumlah} onChange={(e) => setF({ ...f, jumlah: e.target.value })} /></Field>
        <Field label="Metode" name="metode" error={fm.errors.metode}><select value={f.metode} onChange={(e) => setF({ ...f, metode: e.target.value })}><option value="transfer">Transfer bank</option><option value="qris">QRIS</option></select></Field>
        <Field label="Tanggal bayar" name="tanggal" error={fm.errors.tanggal}><input type="date" max={today()} value={f.tanggal} onChange={(e) => setF({ ...f, tanggal: e.target.value })} /></Field>
        <Field label="Catatan (opsional)" name="catatan" error={fm.errors.catatan}><input value={f.catatan} maxLength={300} onChange={(e) => setF({ ...f, catatan: e.target.value })} /></Field>
      </div>
      <Field label="Bukti pembayaran (JPG, PNG, atau PDF)" name="bukti" error={fm.errors.bukti || fileErr}>
        <input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => pick(e.target.files?.[0])} />
      </Field>
      {file && <p className="hint">Siap dikirim: {file.nama}</p>}
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="row-actions"><button className="primary" disabled={fm.busy}>{fm.busy ? 'Mengirim…' : 'Kirim bukti'}</button><button type="button" onClick={onCancel}>Batal</button></div>
    </form>
  );
}

export default function Tagihan() {
  const [page, setPage] = useState(1);
  const [d, setD] = useState<Res | null>(null);
  const [err, setErr] = useState('');
  const [bayar, setBayar] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => { api<Res>(`/keuangan/tagihan?page=${page}`).then((r) => { setD(r); setErr(''); }).catch((e) => setErr(e.message)); }, [page, tick]);
  const kwitansi = async (id: string) => {
    try {
      const x = await api<Detail>(`/keuangan/tagihan/${id}`);
      let kum = 0;
      const last = x.pembayaran[x.pembayaran.length - 1];
      if (!last) return;
      x.pembayaran.forEach((p) => { kum += p.jumlah; });
      printKwitansi({ nomorTagihan: x.nomor, urut: x.pembayaran.length, siswa: x.siswa_nama, noInduk: x.no_induk, deskripsi: x.deskripsi, tanggal: last.tanggal, jumlah: last.jumlah, metode: last.metode, dicatatOleh: last.dicatat_oleh, totalTagihan: x.jumlah, sisa: x.jumlah - kum });
    } catch (e) { setMsg((e as Error).message); }
  };
  if (err && !d) return <p className="error" role="alert">{err}</p>;
  if (!d) return <Loading />;
  const pages = Math.max(1, Math.ceil(d.total / d.pageSize));
  return (
    <section>
      <h3>Tagihan &amp; course fee</h3>
      <p>Total yang belum dibayar: <strong>{rp(d.total_sisa)}</strong></p>
      {msg && <p className="ok" role="status">{msg}</p>}
      {d.items.length === 0 && <p className="muted">Belum ada tagihan.</p>}
      <ul className="bills">
        {d.items.map((t) => {
          const bisaBayar = t.status !== 'batal' && t.status !== 'lunas' && t.sisa > 0 && t.klaim_status !== 'pending';
          return (
            <li key={t.id} className={'bill ' + t.status}>
              <div className="bill-head"><strong>{t.deskripsi}</strong><span className={'pill ' + t.status}>{LABEL[t.status] ?? t.status}</span></div>
              <div className="bill-meta"><span>{t.nomor}</span><span>Jatuh tempo {t.jatuh_tempo}</span></div>
              <div className="bill-amt">
                <span>Total <strong>{rp(t.jumlah)}</strong>{t.diskon > 0 && <small className="muted"> (diskon {rp(t.diskon)}{t.diskon_alasan ? `: ${t.diskon_alasan}` : ''})</small>}</span>
                {t.status !== 'batal' && t.status !== 'lunas' && <span>Sisa <strong>{rp(t.sisa)}</strong></span>}
              </div>
              {t.klaim_status === 'pending' && <p className="hint">Bukti pembayaran Anda sedang diverifikasi admin.</p>}
              {t.klaim_status === 'ditolak' && t.status !== 'lunas' && t.status !== 'batal' && <p className="error">Bukti bayar terakhir ditolak{t.klaim_alasan ? `: ${t.klaim_alasan}` : ''}. Silakan kirim ulang.</p>}
              <div className="row-actions">
                {bisaBayar && bayar !== t.id && <button className="primary" onClick={() => { setBayar(t.id); setMsg(''); }}>Saya sudah bayar</button>}
                {t.dibayar > 0 && <button onClick={() => kwitansi(t.id)}>Kwitansi</button>}
              </div>
              {bayar === t.id && <BayarForm t={t} onCancel={() => setBayar(null)} onDone={() => { setBayar(null); setMsg('Bukti pembayaran terkirim. Admin akan memverifikasinya.'); setTick((x) => x + 1); }} />}
            </li>
          );
        })}
      </ul>
      {d.total > 0 && (
        <div className="pager">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Sebelumnya</button>
          <span className="muted">Hal. {d.page} / {pages}</span>
          <button disabled={page >= pages} onClick={() => setPage(page + 1)}>Berikutnya</button>
        </div>
      )}
      <p className="muted">Sudah transfer atau bayar lewat QRIS? Tekan &ldquo;Saya sudah bayar&rdquo; dan unggah bukti. Status tagihan berubah menjadi lunas setelah admin memverifikasi. Pembayaran tunai dicatat langsung oleh admin.</p>
    </section>
  );
}
