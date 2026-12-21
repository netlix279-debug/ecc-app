import { useEffect, useState } from 'react';
import { RingkasanBiaya, totalBiaya, type BiayaResp } from '@ecc/ui';
import { api } from '../api';
import Field from './Field';
import Loading from './Loading';

interface Ringkasan extends BiayaResp { dibebaskan: boolean; ada_bukti: boolean; buku_dipilih: string[] }
const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');

/**
 * Persetujuan pendaftaran = verifikasi satu pembayaran: staf melihat rincian (registrasi, course fee, buku), bisa mengubah bulan course fee pertama,
 * memberi diskon course fee per program, dan mengisi jumlah yang benar-benar diterima. Kurang bayar menjadi tagihan terbuka; lebih bayar ditolak server.
 */
export default function ApprovePanel({ id, waive, onCancel, onSubmit }: {
  id: string; waive: boolean; onCancel: () => void; onSubmit: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [d, setD] = useState<Ringkasan | null>(null);
  const [error, setError] = useState('');
  const [periode, setPeriode] = useState('');
  const [diskon, setDiskon] = useState<Record<number, { nominal: string; alasan: string }>>({});
  const [dibayar, setDibayar] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Ringkasan>(`/registrasi/${id}/ringkasan`).then((r) => { setD(r); setPeriode(r.periode.slice(0, 7)); }).catch((e) => setError(e.message)); }, [id]);
  if (!d) return error ? <p className="error" role="alert">{error}</p> : <Loading />;
  const pilih = new Set(d.buku_dipilih);
  const registrasi = d.dibebaskan || waive ? 0 : d.biaya_registrasi;
  const potongan = d.items.reduce((s, i) => s + (i.placement ? 0 : Math.min(i.course_fee ?? 0, Number(diskon[i.program_id]?.nominal) || 0)), 0);
  const total = totalBiaya(d, pilih, registrasi) - potongan;
  const nilaiDibayar = dibayar ?? String(d.ada_bukti ? total : 0);

  const kirim = async () => {
    setBusy(true); setError('');
    try {
      await onSubmit({
        periode,
        dibayar: Number(nilaiDibayar) || 0,
        diskon: d.items.filter((i) => !i.placement && Number(diskon[i.program_id]?.nominal) > 0).map((i) => ({ program_id: i.program_id, nominal: Number(diskon[i.program_id]!.nominal), alasan: diskon[i.program_id]!.alasan })),
      });
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <div className="panel stack" role="group" aria-label="Setujui pendaftaran">
      <h3>Verifikasi pembayaran</h3>
      <RingkasanBiaya picks={d.items.map((i) => ({ program_id: i.program_id, level_id: i.level_id }))} loadBiaya={async () => ({ ...d, biaya_registrasi: registrasi })} opsional={pilih} onToggle={() => undefined} />
      <Field label="Bulan course fee pertama" name="periode" hint="Otomatis: lewat tanggal 25 berarti bulan depan. Ubah bila perlu.">
        <input type="month" required value={periode} onChange={(e) => setPeriode(e.target.value)} />
      </Field>
      {d.items.filter((i) => !i.placement).map((i) => (
        <div key={i.program_id} className="grid2">
          <Field label={`Diskon course fee ${i.program} (Rp per bulan)`} name={`diskon${i.program_id}`} hint="Berlaku untuk semua tagihan course fee berikutnya">
            <input type="number" min={0} max={i.course_fee ?? undefined} value={diskon[i.program_id]?.nominal ?? ''} onChange={(e) => setDiskon({ ...diskon, [i.program_id]: { nominal: e.target.value, alasan: diskon[i.program_id]?.alasan ?? '' } })} />
          </Field>
          <Field label="Alasan diskon" name={`alasan${i.program_id}`}>
            <input maxLength={200} required={Number(diskon[i.program_id]?.nominal) > 0} value={diskon[i.program_id]?.alasan ?? ''} onChange={(e) => setDiskon({ ...diskon, [i.program_id]: { nominal: diskon[i.program_id]?.nominal ?? '', alasan: e.target.value } })} />
          </Field>
        </div>
      ))}
      <Field label={`Jumlah yang diterima (Rp). Total tagihan ${rp(total)}`} name="dibayar" hint="Kurang dari total: sisanya menjadi tagihan terbuka. Lebih dari total: tolak atau minta bukti ulang.">
        <input type="number" min={0} required value={nilaiDibayar} onChange={(e) => setDibayar(e.target.value)} />
      </Field>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="primary" disabled={busy} onClick={kirim}>{busy ? 'Menyimpan…' : 'Setujui dan buat tagihan'}</button>
        <button onClick={onCancel} disabled={busy}>Batal</button>
      </div>
    </div>
  );
}
