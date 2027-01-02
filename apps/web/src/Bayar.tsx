import { METODE_LABEL, type MetodeBayar } from '@ecc/shared';
import { useKonfirmasi } from './Konfirmasi';
import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { PilihMetode, prepareBukti, rupiah, type Upload } from '@ecc/ui';
import { api } from './api';
import { usePublicInfo, waLink } from './contact';
import Field from './Field';
import { useForm } from './form';

/** Nomor rekening / QRIS dari Pengaturan portal. Bila belum diisi admin, arahkan ke WhatsApp. */
export function CaraBayar({ teks }: { teks?: string }) {
  const info = usePublicInfo();
  const isi = (teks ?? info?.info_pembayaran ?? '').trim();
  if (isi) return <pre className="pay">{isi}</pre>;
  if (!info) return null;
  return (
    <p className="banner warn">Nomor rekening belum tersedia di sini. {info.kontak_wa
      ? <a href={waLink(info.kontak_wa, 'Halo admin ECC, saya ingin menanyakan cara pembayaran pendaftaran.')} target="_blank" rel="noreferrer"><MessageCircle size={15} aria-hidden /> Tanyakan ke admin</a>
      : 'Tanyakan ke admin ECC.'}</p>
  );
}

/** Pembayaran pendaftaran: jumlah, cara bayar, tujuan transfer, dan bukti (opsional) di satu tempat. Dipakai di "Pendaftaran terkirim" dan "Cek status". */
export default function BayarPendaftaran({ kode, email, total, metode: awal, adaBukti, revisi, onTerkirim }: {
  kode: string; email: string; total: number; metode?: string | null; adaBukti?: boolean; revisi?: boolean; onTerkirim: (metode: string, bukti: boolean) => void | Promise<void>;
}) {
  const fm = useForm();
  const [metode, setMetode] = useState(awal ?? '');
  const [file, setFile] = useState<Upload | null>(null);
  const pick = async (x?: File) => {
    fm.clear(); setFile(null); if (!x) return;
    try { setFile(await prepareBukti(x)); } catch (e) { fm.setErrors({ bukti: (e as Error).message }); }
  };
  const [tanya, popup] = useKonfirmasi();
  const tunai = metode === 'tunai';
  const kirimBukti = !tunai && file;
  // tidak ada yang baru untuk dikirim: cara bayar sama dan tidak ada bukti baru
  const sama = !revisi && metode === (awal ?? '') && !kirimBukti;
  return (
    <form className="bayar-box" aria-label="Pembayaran pendaftaran" noValidate onSubmit={fm.submit(async () => {
      if (!(await tanya({ title: 'Kirim data pembayaran ini?', untuk: `Pendaftaran ${kode}`, baris: [['Jumlah yang dibayar', rupiah(total), true], ['Cara bayar', METODE_LABEL[metode as MetodeBayar] ?? metode], !tunai && ['Bukti', kirimBukti ? kirimBukti.nama : adaBukti ? 'Bukti sebelumnya' : 'Tidak dilampirkan']], catatan: 'Admin memeriksa pembayarannya sebelum akun aktif.', confirmLabel: 'Kirim' }))) return;
      await api('/public/registrasi/bukti', { method: 'POST', body: JSON.stringify({ kode, email, metode, bukti: kirimBukti || undefined }) });
      setFile(null); await onTerkirim(metode, !!kirimBukti || !!adaBukti);
    })}>
      <p>Jumlah yang dibayar <strong className="bayar-total">{rupiah(total)}</strong></p>
      <PilihMetode value={metode} onChange={setMetode} error={fm.errors.metode} />
      {tunai && <p className="info-tunai">Bayar di kantor ECC dan sebutkan kode <strong>{kode}</strong>. Admin mencatat pembayarannya.</p>}
      {metode && !tunai && <>
        <CaraBayar />
        <Field label={adaBukti ? 'Ganti bukti pembayaran (opsional)' : 'Bukti pembayaran (opsional)'} name="bukti" hint="Foto, tangkapan layar, atau PDF. Membantu admin memeriksa lebih cepat." error={fm.errors.bukti}>
          <input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => pick(e.target.files?.[0])} />
        </Field>
      </>}
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      {!sama && <div><button className="primary" disabled={fm.busy}>{fm.busy ? 'Mengirim…' : kirimBukti ? 'Kirim bukti pembayaran' : revisi ? 'Kirim ulang' : 'Simpan cara bayar'}</button></div>}
      {popup}
    </form>
  );
}
