import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { prepareBukti, rupiah } from '@ecc/ui';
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

/** Pembayaran pendaftaran: jumlah, tujuan transfer, dan unggah bukti di satu tempat. Dipakai di "Pendaftaran terkirim" dan "Cek status". */
export default function BayarPendaftaran({ kode, email, total, ganti, onTerkirim }: { kode: string; email: string; total: number; ganti?: boolean; onTerkirim: () => void | Promise<void> }) {
  const fu = useForm();
  const [busy, setBusy] = useState(false);
  async function upload(file?: File) {
    if (!file) return;
    fu.clear(); setBusy(true);
    try { await api('/public/registrasi/bukti', { method: 'POST', body: JSON.stringify({ kode, email, bukti: await prepareBukti(file) }) }); await onTerkirim(); } catch (err) { fu.fail(err); } finally { setBusy(false); }
  }
  const unggah = (
    <Field label={ganti ? 'Ganti bukti pembayaran' : 'Unggah bukti pembayaran'} name="bukti" hint="Foto atau tangkapan layar (JPG, PNG) atau PDF. Langsung terkirim setelah dipilih." error={fu.errors.bukti}>
      <input type="file" disabled={busy} accept="image/jpeg,image/png,application/pdf" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
    </Field>
  );
  return (
    <section className="bayar-box" aria-label="Pembayaran pendaftaran">
      {ganti ? unggah : (
        <ol>
          <li><span>Bayar sejumlah</span><strong className="bayar-total">{rupiah(total)}</strong></li>
          <li><span>Transfer atau scan ke</span><CaraBayar /></li>
          <li>{unggah}</li>
        </ol>
      )}
      {busy && <p className="hint" role="status">Mengirim bukti…</p>}
      {fu.error && <p className="error" role="alert">{fu.error}</p>}
    </section>
  );
}
