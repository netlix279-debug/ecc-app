import { useEffect, useState } from 'react';
import { hariIniWib, InputRupiah } from '@ecc/ui';
import { PRIVAT } from '@ecc/shared';
import { api } from '../api';
import { useForm } from '../form';
import Field from './Field';
import GantiLevel from './GantiLevel';
import Loading from './Loading';
import { ui } from './Ui';

interface Item {
  id: string; program: string; level: string; level_id: string; placement: boolean; gratis: boolean; masa_gratis: boolean; pertemuan_gratis: number | null; hadir: number; diskon: number; alasan: string | null;
  privat: boolean; privat_dibeli: number; privat_terpakai: number; privat_sisa: number; /** sisa uang paket yang belum lunas */ privat_belum_lunas: number | null; tarif_privat: number | null;
  tarif: number | null; bayar_per_bulan: number | null; levels: { id: string; nama: string }[];
  buku: { id: string; judul: string; harga: number; ditagih: boolean }[];
}
const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');

/** Biaya per siswa: diskon course fee (melekat ke program siswa, berlaku seterusnya) dan penetapan / kenaikan level beserta pilihan bukunya. */
export default function BiayaSiswa({ siswaId, version, onChanged }: { siswaId: string; version: number; onChanged: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [canDiskon, setCanDiskon] = useState(false);
  const [error, setError] = useState('');
  const load = () => api<{ items: Item[]; canDiskon: boolean }>(`/keuangan/siswa/${siswaId}/biaya`).then((r) => { setItems(r.items); setCanDiskon(r.canDiskon); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [siswaId, version]);
  if (!items) return error ? <p className="error" role="alert">{error}</p> : <Loading />;
  if (!items.length) return null;
  return (
    <div className="stack">
      <h3>Biaya siswa</h3>
      {error && <p className="error" role="alert">{error}</p>}
      {items.map((it) => <Kartu key={it.id} siswaId={siswaId} it={it} canDiskon={canDiskon} reload={async () => { await load(); onChanged(); }} />)}
    </div>
  );
}

function Kartu({ siswaId, it, canDiskon, reload }: { siswaId: string; it: Item; canDiskon: boolean; reload: () => Promise<void> }) {
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ diskon: String(it.diskon), alasan: it.alasan ?? '' });
  const [level, setLevel] = useState(it.level_id);
  const [ganti, setGanti] = useState(false);
  const [periode, setPeriode] = useState(hariIniWib().slice(0, 7));
  const [lanjut, setLanjut] = useState(false);
  const fm = useForm(), fl = useForm();
  const berbayar = fl.submit(async () => {
    await api(`/keuangan/enrollment/${it.id}/berbayar`, { method: 'POST', body: JSON.stringify({ periode }) });
    ui.toast('Tagihan pertama dibuat.'); setLanjut(false); await reload();
  });
  const simpan = fm.submit(async () => {
    await api(`/keuangan/enrollment/${it.id}/biaya`, { method: 'PUT', body: JSON.stringify({ diskon: Number(f.diskon) || 0, alasan: f.alasan || undefined }) });
    ui.toast('Diskon disimpan. Berlaku untuk tagihan bulanan berikutnya.'); setEdit(false); await reload();
  });
  const jalan = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); ui.toast(ok); await reload(); } catch (e) { ui.toast((e as Error).message, 'error'); } };
  const harga = it.gratis ? 'gratis' : rp(it.tarif_privat ?? 0);
  const beli = async () => {
    if (await ui.confirm({ title: 'Tagihkan paket berikutnya?', message: `${it.program} - ${it.level}, 8 pertemuan, ${harga}.`, confirmLabel: 'Buat tagihan' }))
      jalan(() => api('/keuangan/tagihan', { method: 'POST', body: JSON.stringify({ jenis: 'course_fee', siswa_id: siswaId, enrollment_id: it.id, tipe: PRIVAT }) }), 'Tagihan paket berikutnya dibuat.');
  };
  const ubahPrivat = async () => {
    const isi = it.privat ? `Berikutnya ditagih per bulan.${it.privat_sisa > 0 ? ` Sisa ${it.privat_sisa} pertemuan tetap tersimpan bila nanti kembali privat.` : ''}`
      : it.privat_sisa > 0 ? `Sisa paket lama ${it.privat_sisa} pertemuan dipakai dulu.` : `Paket 8 pertemuan (${harga}) langsung ditagihkan.`;
    if (await ui.confirm({ title: it.privat ? 'Jadikan kelas biasa?' : 'Jadikan kelas privat?', message: `${it.program} - ${it.level}. ${isi} Tagihan yang sudah ada tidak berubah. Jadwalnya dilepas, jadi pilih jadwal baru di tab Program dan jadwal.`, confirmLabel: it.privat ? 'Jadikan biasa' : 'Jadikan privat' }))
      jalan(() => api(`/keuangan/enrollment/${it.id}/privat`, { method: 'POST', body: JSON.stringify({ privat: !it.privat }) }), it.privat ? 'Sekarang kelas biasa. Pilih jadwalnya.' : 'Sekarang kelas privat. Pilih jadwalnya.');
  };
  return (
    <div className="card-lite">
      <p><strong>{it.program}</strong> - {it.level}{it.privat && <span className="badge">privat</span>}{it.gratis && <span className="badge">gratis</span>}</p>
      {it.masa_gratis && !it.privat && <div className="stack">
        <p style={{ margin: 0 }}>Pertemuan gratis terpakai <strong>{Math.min(it.hadir, it.pertemuan_gratis!)} dari {it.pertemuan_gratis}</strong>. {it.hadir >= it.pertemuan_gratis! ? 'Jatahnya sudah habis. Lanjutkan berbayar, atau hentikan programnya di tab Program dan jadwal.' : 'Biaya kursus belum ditagih.'}</p>
        {lanjut ? <form className="stack" onSubmit={berbayar} noValidate>
          <Field label="Mulai ditagih bulan" name="periode" error={fl.errors.periode} hint="Dibuat sebagai tagihan bulanan. Untuk membayar paket, batalkan tagihan ini lalu buat tagihan paket."><input type="month" required value={periode} onChange={(e) => setPeriode(e.target.value)} /></Field>
          {fl.error && <p className="error" role="alert">{fl.error}</p>}
          <div className="actions"><button className="primary" disabled={fl.busy}>Buat tagihan pertama</button><button type="button" onClick={() => { fl.clear(); setLanjut(false); }}>Batal</button></div>
        </form> : <div className="actions"><button onClick={() => setLanjut(true)}>Lanjut berbayar</button></div>}
      </div>}
      {it.placement ? <p className="muted">Level masih Placement Test. Tetapkan level setelah tes untuk menagih biaya kursus dan buku.</p> : (
        <dl className="kv">
          {it.privat && <>
            <div><dt>Sisa pertemuan</dt><dd><strong>{it.privat_sisa}</strong> (dibeli {it.privat_dibeli}, sudah hadir {it.privat_terpakai})</dd></div>
            <div><dt>Harga per 8 pertemuan</dt><dd>{it.tarif_privat === null ? 'Belum diatur' : harga}</dd></div>
            <div><dt>Belum dibayar</dt><dd>{it.privat_belum_lunas === null ? '-' : rp(it.privat_belum_lunas)}</dd></div>
          </>}
          {!it.privat && <><div><dt>Tarif bulanan</dt><dd>{it.tarif === null ? 'Belum diatur' : rp(it.tarif)}</dd></div>
          <div><dt>Diskon per bulan</dt><dd>{it.diskon > 0 ? `${rp(it.diskon)} (${it.alasan ?? '-'})` : '-'}</dd></div>
          <div><dt>Dibayar per bulan</dt><dd>{it.bayar_per_bulan === null ? '-' : rp(it.bayar_per_bulan)}</dd></div></>}
          <div><dt>Buku level ini</dt><dd>{it.buku.length ? it.buku.map((b) => `${b.judul}${b.ditagih ? ' (sudah ditagihkan)' : ''}`).join(', ') : '-'}</dd></div>
        </dl>
      )}
      {!it.placement && !it.gratis && !it.privat && canDiskon && (edit ? (
        <form className="stack" onSubmit={simpan} noValidate>
          <Field label="Diskon biaya kursus (Rp per bulan)" name="diskon" error={fm.errors.diskon} hint="0 untuk menghapus diskon. Hanya memotong tagihan bulanan, tidak untuk paket. Tidak mengubah tagihan yang sudah dibuat.">
            <InputRupiah max={it.tarif ?? undefined} value={f.diskon} onChange={(diskon) => setF({ ...f, diskon })} />
          </Field>
          <Field label="Alasan diskon" name="alasan" hint="Hanya terlihat oleh staf, tidak oleh siswa." error={fm.errors.alasan}>
            <input maxLength={200} required={Number(f.diskon) > 0} value={f.alasan} onChange={(e) => setF({ ...f, alasan: e.target.value })} />
          </Field>
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <div className="actions"><button className="primary" disabled={fm.busy}>Simpan</button><button type="button" onClick={() => { fm.clear(); setEdit(false); }}>Batal</button></div>
        </form>
      ) : <div className="actions"><button onClick={() => setEdit(true)}>Atur diskon</button></div>)}
      {it.privat && it.privat_belum_lunas !== null && <p className="muted">Paket berikutnya bisa ditagihkan setelah paket ini lunas.</p>}
      {(it.privat || it.tarif_privat !== null) && <div className="actions">
        {it.privat && it.privat_belum_lunas === null && it.tarif_privat !== null && <button className={it.privat_sisa <= 2 ? 'primary' : ''} onClick={beli}>Tagihkan paket berikutnya</button>}
        <button onClick={ubahPrivat}>{it.privat ? 'Jadikan kelas biasa' : 'Jadikan kelas privat'}</button>
      </div>}
      <div className="actions">
        <select aria-label={`Level ${it.program}`} value={level} onChange={(e) => setLevel(e.target.value)}>{it.levels.map((l) => <option key={l.id} value={l.id}>{l.nama}</option>)}</select>
        <button disabled={level === it.level_id} onClick={() => setGanti(true)}>{it.placement ? 'Tetapkan level' : 'Naik / ubah level'}</button>
      </div>
      {ganti && <GantiLevel enrollmentId={it.id} levelId={level} levelNama={it.levels.find((l) => l.id === level)?.nama ?? ''} onClose={() => setGanti(false)} onDone={async () => { setGanti(false); await reload(); }} />}
    </div>
  );
}
