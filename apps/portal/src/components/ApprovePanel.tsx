import { useEffect, useState } from 'react';
import { hargaCourseFee, RingkasanBiaya, totalBiaya, type BiayaResp, type PilihanBuku, type TipeBayar } from '@ecc/ui';
import { api } from '../api';
import Field from './Field';
import Loading from './Loading';
import PilihJadwal, { type OpsiJadwal } from './PilihJadwal';

interface Ringkasan extends BiayaResp {
  dibebaskan: boolean; ada_bukti: boolean; buku_pilihan: Record<string, PilihanBuku>;
  items: (BiayaResp['items'][number] & { tipe: TipeBayar; jadwal: OpsiJadwal[] })[];
}
const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');

/**
 * Persetujuan pendaftaran = memilih jadwal sesuai level + verifikasi satu pembayaran: staf melihat rincian (registrasi, course fee, buku), bisa mengubah bulan course fee pertama,
 * memberi diskon course fee per program, menentukan buku dibeli / gratis / tidak dibeli, dan mengisi jumlah yang benar-benar diterima. Kurang bayar menjadi tagihan terbuka; lebih bayar ditolak server.
 */
export default function ApprovePanel({ id, waive, onCancel, onSubmit }: {
  id: string; waive: boolean; onCancel: () => void; onSubmit: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [d, setD] = useState<Ringkasan | null>(null);
  const [error, setError] = useState('');
  const [periode, setPeriode] = useState('');
  const [diskon, setDiskon] = useState<Record<number, { nominal: string; alasan: string }>>({});
  const [buku, setBuku] = useState<Record<string, PilihanBuku>>({});
  const [alasanBuku, setAlasanBuku] = useState('');
  const [jadwal, setJadwal] = useState<Record<number, string[]>>({});
  const [nanti, setNanti] = useState<Record<number, boolean>>({});
  const [dibayar, setDibayar] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Ringkasan>(`/registrasi/${id}/ringkasan`).then((r) => { setD(r); setBuku(r.buku_pilihan); setPeriode(r.periode.slice(0, 7)); }).catch((e) => setError(e.message)); }, [id]);
  if (!d) return error ? <p className="error" role="alert">{error}</p> : <Loading />;
  const picks = d.items.map((i) => ({ program_id: i.program_id, level_id: i.level_id, tipe: i.tipe }));
  const adaGratis = d.items.some((i) => i.buku.some((b) => buku[b.id] === 'gratis'));
  const registrasi = d.dibebaskan || waive ? 0 : d.biaya_registrasi;
  const potongan = d.items.reduce((s, i) => s + (i.placement || i.tipe !== 'bulanan' ? 0 : Math.min(hargaCourseFee(i, i.tipe) ?? 0, Number(diskon[i.program_id]?.nominal) || 0)), 0);
  const total = totalBiaya(d, picks, buku, registrasi) - potongan;
  const nilaiDibayar = dibayar ?? String(d.ada_bukti ? total : 0);

  const kirim = async () => {
    const belum = d.items.find((i) => i.jadwal.length > 0 && !nanti[i.program_id] && !jadwal[i.program_id]?.length);
    if (belum) return setError(`Pilih jadwal ${belum.program} ${belum.level}, atau centang "Tentukan nanti".`);
    if (adaGratis && !alasanBuku.trim()) return setError('Isi alasan buku digratiskan.');
    setBusy(true); setError('');
    try {
      await onSubmit({
        periode,
        jadwal: d.items.map((i) => ({ program_id: i.program_id, jadwal_ids: nanti[i.program_id] ? [] : jadwal[i.program_id] ?? [] })),
        buku: Object.entries(buku).filter(([id]) => d.items.some((i) => i.buku.some((b) => b.id === id))).map(([buku_id, pilihan]) => ({ buku_id, pilihan })),
        buku_alasan: adaGratis ? alasanBuku.trim() : undefined,
        dibayar: Number(nilaiDibayar) || 0,
        diskon: d.items.filter((i) => !i.placement && i.tipe === 'bulanan' && Number(diskon[i.program_id]?.nominal) > 0).map((i) => ({ program_id: i.program_id, nominal: Number(diskon[i.program_id]!.nominal), alasan: diskon[i.program_id]!.alasan })),
      });
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <div className="panel stack" role="group" aria-label="Setujui pendaftaran">
      <h3>Jadwal</h3>
      {d.items.map((i) => (
        <div key={i.program_id} className="card-lite stack" role="group" aria-label={`Jadwal ${i.program}`}>
          <strong>{i.program} - {i.level}</strong>
          {i.jadwal.length === 0 ? <p className="muted">Belum ada jadwal aktif untuk level ini. Jadwal bisa dipilih nanti di data siswa.</p> : (
            <>
              {!nanti[i.program_id] && <PilihJadwal opsi={i.jadwal} dipilih={jadwal[i.program_id] ?? []} onChange={(ids) => setJadwal({ ...jadwal, [i.program_id]: ids })} />}
              <label className="check"><input type="checkbox" checked={!!nanti[i.program_id]} onChange={(e) => setNanti({ ...nanti, [i.program_id]: e.target.checked })} />Tentukan nanti</label>
            </>
          )}
        </div>
      ))}
      <h3>Verifikasi pembayaran</h3>
      <RingkasanBiaya key={`${registrasi}-${periode}`} picks={picks} loadBiaya={async () => ({ ...d, biaya_registrasi: registrasi, periode: periode ? `${periode}-01` : d.periode })} buku={buku} onBuku={(id, p) => setBuku({ ...buku, [id]: p })} bolehGratis />
      {adaGratis && (
        <Field label="Alasan buku digratiskan" name="buku_alasan"><input maxLength={200} required value={alasanBuku} onChange={(e) => setAlasanBuku(e.target.value)} /></Field>
      )}
      <Field label="Bulan course fee pertama" name="periode" hint="Otomatis: lewat tanggal 25 berarti bulan depan. Ubah bila perlu.">
        <input type="month" required value={periode} onChange={(e) => setPeriode(e.target.value)} />
      </Field>
      {d.items.some((i) => i.tipe !== 'bulanan') && <p className="muted">Harga paket sudah termasuk diskon, jadi tidak ada diskon manual.</p>}
      {d.items.filter((i) => !i.placement && i.tipe === 'bulanan').map((i) => (
        <div key={i.program_id} className="grid2">
          <Field label={`Diskon course fee ${i.program} (Rp per bulan)`} name={`diskon${i.program_id}`} hint="Berlaku untuk semua tagihan bulanan berikutnya, tidak untuk paket">
            <input type="number" min={0} max={hargaCourseFee(i, i.tipe) ?? undefined} value={diskon[i.program_id]?.nominal ?? ''} onChange={(e) => setDiskon({ ...diskon, [i.program_id]: { nominal: e.target.value, alasan: diskon[i.program_id]?.alasan ?? '' } })} />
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
