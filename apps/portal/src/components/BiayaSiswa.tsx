import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useForm } from '../form';
import Field from './Field';
import Loading from './Loading';
import { ui } from './Ui';

interface Item {
  id: string; program: string; level: string; level_id: string; placement: boolean; gratis: boolean; diskon: number; alasan: string | null;
  tarif: number | null; bayar_per_bulan: number | null; levels: { id: string; nama: string }[];
  buku: { id: string; judul: string; harga: number; wajib: boolean; ditagih: boolean }[];
}
const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');

/** Biaya per siswa: diskon course fee (melekat ke program siswa, berlaku seterusnya) dan penetapan / kenaikan level yang menagih buku wajib. */
export default function BiayaSiswa({ siswaId, version, onChanged }: { siswaId: string; version: number; onChanged: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState('');
  const load = () => api<{ items: Item[] }>(`/keuangan/siswa/${siswaId}/biaya`).then((r) => setItems(r.items)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [siswaId, version]);
  if (!items) return error ? <p className="error" role="alert">{error}</p> : <Loading />;
  if (!items.length) return null;
  return (
    <div className="stack">
      <h3>Biaya siswa</h3>
      {error && <p className="error" role="alert">{error}</p>}
      {items.map((it) => <Kartu key={it.id} it={it} reload={async () => { await load(); onChanged(); }} />)}
    </div>
  );
}

function Kartu({ it, reload }: { it: Item; reload: () => Promise<void> }) {
  const { hasRole } = useAuth();
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ diskon: String(it.diskon), alasan: it.alasan ?? '' });
  const [level, setLevel] = useState(it.level_id);
  const fm = useForm();
  const simpan = fm.submit(async () => {
    await api(`/keuangan/enrollment/${it.id}/biaya`, { method: 'PUT', body: JSON.stringify({ diskon: Number(f.diskon) || 0, alasan: f.alasan || undefined }) });
    ui.toast('Diskon disimpan. Berlaku untuk tagihan bulanan berikutnya.'); setEdit(false); await reload();
  });
  const ganti = async () => {
    const nama = it.levels.find((l) => l.id === level)?.nama ?? '';
    if (!(await ui.confirm({ title: `Ubah level ke ${nama}?`, message: it.placement ? 'Course fee bulan pertama dan buku wajib level ini akan ditagihkan.' : 'Buku wajib level baru akan ditagihkan. Course fee berikutnya memakai tarif level baru dikurangi diskon.', confirmLabel: 'Ubah level' }))) return;
    try {
      const r = await api<{ tagihan_baru: number; peringatan: string[] }>(`/keuangan/enrollment/${it.id}/level`, { method: 'POST', body: JSON.stringify({ level_id: level }) });
      ui.toast(`${r.tagihan_baru} tagihan baru dibuat.${r.peringatan.length ? ' ' + r.peringatan.join(' ') : ''}`);
      await reload();
    } catch (e) { ui.toast((e as Error).message); }
  };
  return (
    <div className="card-lite">
      <p><strong>{it.program}</strong> - {it.level}{it.gratis && <span className="badge">gratis</span>}</p>
      {it.placement ? <p className="muted">Level masih Placement Test. Tetapkan level setelah tes untuk menagih course fee dan buku.</p> : (
        <dl className="kv">
          <div><dt>Tarif bulanan</dt><dd>{it.tarif === null ? 'Belum diatur' : rp(it.tarif)}</dd></div>
          <div><dt>Diskon per bulan</dt><dd>{it.diskon > 0 ? `${rp(it.diskon)} (${it.alasan ?? '-'})` : '-'}</dd></div>
          <div><dt>Dibayar per bulan</dt><dd>{it.bayar_per_bulan === null ? '-' : rp(it.bayar_per_bulan)}</dd></div>
          <div><dt>Buku level ini</dt><dd>{it.buku.length ? it.buku.map((b) => `${b.judul}${b.wajib ? ' (wajib)' : ''}${b.ditagih ? ' ✓' : ''}`).join(', ') : '-'}</dd></div>
        </dl>
      )}
      {!it.placement && !it.gratis && hasRole('SA', 'Admin') && (edit ? (
        <form className="stack" onSubmit={simpan} noValidate>
          <Field label="Diskon course fee (Rp per bulan)" name="diskon" error={fm.errors.diskon} hint="0 untuk menghapus diskon. Hanya memotong tagihan bulanan, tidak untuk paket. Tidak mengubah tagihan yang sudah dibuat.">
            <input type="number" min={0} max={it.tarif ?? undefined} value={f.diskon} onChange={(e) => setF({ ...f, diskon: e.target.value })} />
          </Field>
          <Field label="Alasan diskon" name="alasan" error={fm.errors.alasan}>
            <input maxLength={200} required={Number(f.diskon) > 0} value={f.alasan} onChange={(e) => setF({ ...f, alasan: e.target.value })} />
          </Field>
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <div className="actions"><button className="primary" disabled={fm.busy}>Simpan</button><button type="button" onClick={() => { fm.clear(); setEdit(false); }}>Batal</button></div>
        </form>
      ) : <div className="actions"><button onClick={() => setEdit(true)}>Atur diskon</button></div>)}
      <div className="actions">
        <select aria-label={`Level ${it.program}`} value={level} onChange={(e) => setLevel(e.target.value)}>{it.levels.map((l) => <option key={l.id} value={l.id}>{l.nama}</option>)}</select>
        <button disabled={level === it.level_id} onClick={ganti}>{it.placement ? 'Tetapkan level' : 'Naik / ubah level'}</button>
      </div>
    </div>
  );
}
