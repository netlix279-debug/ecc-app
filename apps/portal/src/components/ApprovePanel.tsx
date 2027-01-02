import { useEffect, useRef, useState, type ReactNode } from 'react';
import { InputRupiah, PilihMetode, RingkasanBiaya, rupiah as rp, type PilihanBuku, type TipeDaftar } from '@ecc/ui';
import { PRIVAT } from '@ecc/shared';
import { api } from '../api';
import Field from './Field';
import { barisBayar, konfirmasiUang } from './konfirmasiUang';
import Loading from './Loading';
import { barisTagihan, hitung, isiKeputusan, JadwalProgram, jadwalKurang, KEPUTUSAN_KOSONG, PutusanBiaya, type DataDaftar, type ItemDaftar, type Keputusan } from './KeputusanDaftar';

interface Ringkasan extends DataDaftar {
  dibebaskan: boolean; ada_bukti: boolean; buku_pilihan: Record<string, PilihanBuku>;
  items: (ItemDaftar & { tipe: TipeDaftar })[];
}

const LANGKAH = ['Data dan pembayaran', 'Jadwal', 'Biaya'];

/**
 * Persetujuan pendaftaran dari web dalam tiga langkah: periksa data dan bukti bayar, pilih jadwal, lalu pastikan biayanya. Total dan tombolnya selalu terlihat di bawah.
 * Staf bisa mengubah bulan biaya kursus pertama, memberi diskon per program, menentukan buku dibeli / gratis / tidak dibeli, dan mengisi jumlah yang benar-benar diterima.
 * Kurang bayar menjadi tagihan terbuka; lebih bayar ditolak server.
 */
export default function ApprovePanel({ id, nama, canDiskon, canGratis, waive, adaBukti, tanpaBukti, metode: metodeAwal, periksa, tombolLain, onSubmit }: {
  id: string; nama: string; /** boleh memberi diskon biaya kursus */ canDiskon: boolean; /** boleh menggratiskan buku */ canGratis: boolean; waive: boolean; adaBukti: boolean;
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
  const [k, setK] = useState<Keputusan>(KEPUTUSAN_KOSONG);
  const ubah = (x: Partial<Keputusan>) => setK((y) => ({ ...y, ...x }));
  const [buku, setBuku] = useState<Record<string, PilihanBuku>>({});
  const [metode, setMetode] = useState(metodeAwal ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Ringkasan>(`/registrasi/${id}/ringkasan`).then((r) => { setD(r); setBuku(r.buku_pilihan); }).catch((e) => setError(e.message)); }, [id]);
  if (!d) return <>{periksa}{error ? <p className="error" role="alert">{error}</p> : <Loading />}</>;
  const picks = d.items.map((i) => ({ program_id: i.program_id, level_id: i.level_id, tipe: i.tipe }));
  const registrasi = d.dibebaskan || waive ? 0 : d.biaya_registrasi;
  const { total, adaGratis } = hitung(d, picks, buku, k, registrasi);
  const nilaiDibayar = k.dibayar === 'total' ? String(total) : k.dibayar ?? (adaBukti ? String(total) : tanpaBukti ? '' : '0');

  const ke = (n: number) => { setError(''); setStep(n); queueMicrotask(() => atas.current?.scrollIntoView({ block: 'nearest' })); };
  const lanjut = () => {
    const belum = step === 1 && jadwalKurang(d, k);
    if (belum) return setError(belum);
    ke(step + 1);
  };
  const kirim = async () => {
    if (adaGratis && !k.alasanBuku.trim()) return setError('Isi alasan buku digratiskan.');
    if (tanpaBukti && (Number(nilaiDibayar) || 0) < registrasi) return setError(`Isi jumlah yang sudah diterima, minimal biaya registrasi ${rp(registrasi)}.`);
    if (Number(nilaiDibayar) > 0 && !metode) return setError('Pilih cara bayarnya.');
    setError('');
    if (!(await konfirmasiUang({ title: 'Setujui pendaftaran ini?', untuk: nama, baris: [...barisTagihan(d, picks, buku, k, registrasi), ...barisBayar(total, Number(nilaiDibayar) || 0, metode)], catatan: 'Akun siswa aktif dan tagihannya dibuat.', confirmLabel: 'Setujui dan buat tagihan' }))) return;
    setBusy(true);
    try {
      await onSubmit({ ...isiKeputusan(d, picks, buku, k, Number(nilaiDibayar) || 0), ...(metode ? { metode } : {}) });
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
          <JadwalProgram i={i} privat={i.tipe === PRIVAT} k={k} ubah={ubah} />
        </div>
      ))}
      {step === 2 && <>
      <h3>Pastikan biayanya</h3>
      <RingkasanBiaya key={`${registrasi}-${k.periode}`} picks={picks} loadBiaya={async () => ({ ...d, biaya_registrasi: registrasi, periode: k.periode ? `${k.periode}-01` : d.periode })} buku={buku} onBuku={(id, p) => setBuku({ ...buku, [id]: p })} bolehGratis={canGratis} />
      <PutusanBiaya d={d} picks={picks} buku={buku} k={k} ubah={ubah} canDiskon={canDiskon} />
      <Field label={`Jumlah yang diterima (Rp). Total tagihan ${rp(total)}`} name="dibayar" hint="Kurang dari total: sisanya menjadi tagihan terbuka. Lebih dari total: tidak bisa disetujui.">
        <InputRupiah required value={nilaiDibayar} onChange={(dibayar) => ubah({ dibayar })} />
      </Field>
      {nilaiDibayar !== String(total) && total > 0 && <div><button type="button" onClick={() => ubah({ dibayar: 'total' })}>Isi sesuai total</button></div>}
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
