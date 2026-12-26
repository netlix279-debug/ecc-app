import { useEffect, useRef, useState, type ReactNode } from 'react';
import { hargaCourseFee, InputRupiah, PilihMetode, RingkasanBiaya, rupiah as rp, totalBiaya, type BiayaResp, type PilihanBuku, type TipeDaftar } from '@ecc/ui';
import { PRIVAT, tandaPrivat } from '@ecc/shared';
import { api } from '../api';
import Field from './Field';
import Loading from './Loading';
import PilihJadwal, { type OpsiJadwal } from './PilihJadwal';

interface Ringkasan extends BiayaResp {
  dibebaskan: boolean; ada_bukti: boolean; buku_pilihan: Record<string, PilihanBuku>;
  items: (BiayaResp['items'][number] & { tipe: TipeDaftar; jadwal: OpsiJadwal[] })[];
}

const LANGKAH = ['Data dan pembayaran', 'Jadwal', 'Biaya'];

/**
 * Persetujuan pendaftaran dalam tiga langkah: periksa data dan bukti bayar, pilih jadwal, lalu pastikan biayanya. Total dan tombolnya selalu terlihat di bawah.
 * Staf bisa mengubah bulan biaya kursus pertama, memberi diskon per program, menentukan buku dibeli / gratis / tidak dibeli, dan mengisi jumlah yang benar-benar diterima.
 * Kurang bayar menjadi tagihan terbuka; lebih bayar ditolak server.
 */
export default function ApprovePanel({ id, canDiskon, waive, adaBukti, tanpaBukti, metode: metodeAwal, periksa, tombolLain, onSubmit }: {
  id: string; /** boleh memberi diskon dan buku gratis */ canDiskon: boolean; waive: boolean; adaBukti: boolean;
  /** Biaya registrasi belum punya bukti dan belum dibebaskan, jadi jumlah yang diterima wajib diisi staf. */
  tanpaBukti: boolean;
  /** Cara bayar pilihan pendaftar. */
  metode: string | null;
  /** Isi langkah pertama. */
  periksa: ReactNode;
  /** Minta revisi, Tolak, dan sejenisnya; tampil di langkah pertama. */
  tombolLain: ReactNode;
  onSubmit: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [step, setStep] = useState(0);
  const atas = useRef<HTMLOListElement>(null);
  const [d, setD] = useState<Ringkasan | null>(null);
  const [error, setError] = useState('');
  const [periode, setPeriode] = useState('');
  const [diskon, setDiskon] = useState<Record<number, { nominal: string; alasan: string }>>({});
  const [buku, setBuku] = useState<Record<string, PilihanBuku>>({});
  const [alasanBuku, setAlasanBuku] = useState('');
  const [jadwal, setJadwal] = useState<Record<number, string[]>>({});
  const [nanti, setNanti] = useState<Record<number, boolean>>({});
  const [dibayar, setDibayar] = useState<string | null>(null);
  const [metode, setMetode] = useState(metodeAwal ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Ringkasan>(`/registrasi/${id}/ringkasan`).then((r) => { setD(r); setBuku(r.buku_pilihan); setPeriode(r.periode.slice(0, 7)); }).catch((e) => setError(e.message)); }, [id]);
  if (!d) return <>{periksa}{error ? <p className="error" role="alert">{error}</p> : <Loading />}</>;
  const picks = d.items.map((i) => ({ program_id: i.program_id, level_id: i.level_id, tipe: i.tipe }));
  const adaGratis = d.items.some((i) => i.buku.some((b) => buku[b.id] === 'gratis'));
  const registrasi = d.dibebaskan || waive ? 0 : d.biaya_registrasi;
  const potongan = d.items.reduce((s, i) => s + (i.placement || i.tipe !== 'bulanan' ? 0 : Math.min(hargaCourseFee(i, i.tipe) ?? 0, Number(diskon[i.program_id]?.nominal) || 0)), 0);
  const total = totalBiaya(d, picks, buku, registrasi) - potongan;
  const nilaiDibayar = dibayar ?? (adaBukti ? String(total) : tanpaBukti ? '' : '0');

  const ke = (n: number) => { setError(''); setStep(n); queueMicrotask(() => atas.current?.scrollIntoView({ block: 'nearest' })); };
  const lanjut = () => {
    const belum = step === 1 && d.items.find((i) => i.jadwal.length > 0 && !nanti[i.program_id] && !jadwal[i.program_id]?.length);
    if (belum) return setError(`Pilih jadwal ${belum.program} ${belum.level}, atau centang "Tentukan nanti".`);
    ke(step + 1);
  };
  const kirim = async () => {
    if (adaGratis && !alasanBuku.trim()) return setError('Isi alasan buku digratiskan.');
    if (tanpaBukti && (Number(nilaiDibayar) || 0) < registrasi) return setError(`Isi jumlah yang sudah diterima, minimal biaya registrasi ${rp(registrasi)}.`);
    if (Number(nilaiDibayar) > 0 && !metode) return setError('Pilih cara bayarnya.');
    setBusy(true); setError('');
    try {
      await onSubmit({
        periode,
        jadwal: d.items.map((i) => ({ program_id: i.program_id, jadwal_ids: nanti[i.program_id] ? [] : jadwal[i.program_id] ?? [] })),
        buku: Object.entries(buku).filter(([id]) => d.items.some((i) => i.buku.some((b) => b.id === id))).map(([buku_id, pilihan]) => ({ buku_id, pilihan })),
        buku_alasan: adaGratis ? alasanBuku.trim() : undefined,
        dibayar: Number(nilaiDibayar) || 0,
        ...(metode ? { metode } : {}),
        diskon: d.items.filter((i) => !i.placement && i.tipe === 'bulanan' && Number(diskon[i.program_id]?.nominal) > 0).map((i) => ({ program_id: i.program_id, nominal: Number(diskon[i.program_id]!.nominal), alasan: diskon[i.program_id]!.alasan })),
      });
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <div className="stack" role="group" aria-label="Setujui pendaftaran">
      <ol className="langkah" ref={atas} aria-label={`Langkah ${step + 1} dari ${LANGKAH.length}`}>
        {LANGKAH.map((l, i) => <li key={l} className={i === step ? 'kini' : i < step ? 'beres' : ''} aria-current={i === step ? 'step' : undefined}><span>{i < step ? '✓' : i + 1}</span>{l}</li>)}
      </ol>
      {step === 0 && periksa}
      {step === 1 && <h3>Pilih jadwal</h3>}
      {step === 1 && d.items.map((i) => (
        <div key={i.program_id} className="card-lite stack" role="group" aria-label={`Jadwal ${i.program}`}>
          <strong>{i.program} - {i.level}{tandaPrivat(i.tipe === PRIVAT, i.level) && ' (kelas privat)'}</strong>
          {i.jadwal.length === 0 ? <p className="muted">{i.tipe === PRIVAT ? 'Belum ada jadwal untuk level ini. Buat jadwalnya di menu Jadwal sesuai kesepakatan, lalu pilih di data siswa.' : 'Belum ada jadwal aktif untuk level ini. Jadwal bisa dipilih nanti di data siswa.'}</p> : (
            <>
              {!nanti[i.program_id] && <PilihJadwal opsi={i.jadwal} dipilih={jadwal[i.program_id] ?? []} onChange={(ids) => setJadwal({ ...jadwal, [i.program_id]: ids })} />}
              <label className="check"><input type="checkbox" checked={!!nanti[i.program_id]} onChange={(e) => setNanti({ ...nanti, [i.program_id]: e.target.checked })} />Tentukan nanti</label>
            </>
          )}
        </div>
      ))}
      {step === 2 && <>
      <h3>Pastikan biayanya</h3>
      <RingkasanBiaya key={`${registrasi}-${periode}`} picks={picks} loadBiaya={async () => ({ ...d, biaya_registrasi: registrasi, periode: periode ? `${periode}-01` : d.periode })} buku={buku} onBuku={(id, p) => setBuku({ ...buku, [id]: p })} bolehGratis={canDiskon} />
      {adaGratis && (
        <Field label="Alasan buku digratiskan" name="buku_alasan" hint="Hanya terlihat oleh staf, tidak oleh siswa."><input maxLength={200} required value={alasanBuku} onChange={(e) => setAlasanBuku(e.target.value)} /></Field>
      )}
      {d.items.some((i) => i.tipe !== PRIVAT) && <Field label="Bulan biaya kursus pertama" name="periode" hint="Otomatis: lewat tanggal 25 berarti bulan depan. Ubah bila perlu.">
        <input type="month" required value={periode} onChange={(e) => setPeriode(e.target.value)} />
      </Field>}
      {canDiskon && d.items.some((i) => i.tipe !== 'bulanan') && <p className="muted">Harga paket dan kelas privat tidak mendapat diskon manual.</p>}
      {canDiskon && d.items.filter((i) => !i.placement && !i.pertemuan_gratis && i.tipe === 'bulanan').map((i) => (
        <div key={i.program_id} className="grid2">
          <Field label={`Diskon biaya kursus ${i.program} (Rp per bulan)`} name={`diskon${i.program_id}`} hint="Berlaku untuk semua tagihan bulanan berikutnya, tidak untuk paket">
            <InputRupiah max={hargaCourseFee(i, i.tipe) ?? undefined} value={diskon[i.program_id]?.nominal ?? ''} onChange={(nominal) => setDiskon({ ...diskon, [i.program_id]: { nominal, alasan: diskon[i.program_id]?.alasan ?? '' } })} />
          </Field>
          <Field label="Alasan diskon" name={`alasan${i.program_id}`} hint="Hanya terlihat oleh staf, tidak oleh siswa.">
            <input maxLength={200} required={Number(diskon[i.program_id]?.nominal) > 0} value={diskon[i.program_id]?.alasan ?? ''} onChange={(e) => setDiskon({ ...diskon, [i.program_id]: { nominal: diskon[i.program_id]?.nominal ?? '', alasan: e.target.value } })} />
          </Field>
        </div>
      ))}
      <Field label={`Jumlah yang diterima (Rp). Total tagihan ${rp(total)}`} name="dibayar" hint="Kurang dari total: sisanya menjadi tagihan terbuka. Lebih dari total: tidak bisa disetujui.">
        <InputRupiah required value={nilaiDibayar} onChange={setDibayar} />
      </Field>
      {nilaiDibayar !== String(total) && total > 0 && <div><button type="button" onClick={() => setDibayar(String(total))}>Isi sesuai total</button></div>}
      <PilihMetode value={metode} onChange={setMetode} required={Number(nilaiDibayar) > 0} label="Diterima lewat" />
      </>}
      <div className="setuju-bawah">
        {error && <p className="error" role="alert" style={{ flexBasis: '100%', margin: 0 }}>{error}</p>}
        <div><span className="muted">Total</span> <strong>{rp(total)}</strong></div>
        <div className="actions">
          {step > 0 && <button disabled={busy} onClick={() => ke(step - 1)}>Kembali</button>}
          {step < 2 ? <button className="primary" onClick={lanjut}>Lanjut: {step === 0 ? 'pilih jadwal' : 'periksa biaya'}</button>
            : <button className="primary" disabled={busy} onClick={kirim}>{busy ? 'Menyimpan…' : 'Setujui dan buat tagihan'}</button>}
        </div>
        {step === 0 && <div className="actions">{tombolLain}</div>}
      </div>
    </div>
  );
}
