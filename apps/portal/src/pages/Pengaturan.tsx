import { useEffect, useState } from 'react';
import { api } from '../api';
import Field from '../components/Field';
import { useForm } from '../form';

export default function Pengaturan() {
  const [form, setForm] = useState({ biaya_registrasi: 0, info_pembayaran: '', kontak_wa: '' });
  const [msg, setMsg] = useState('');
  const f = useForm();
  useEffect(() => { api<typeof form>('/registrasi/settings/all').then(setForm).catch(f.fail); }, []);
  return (
    <form className="panel narrow" noValidate onSubmit={f.submit(async () => {
      setMsg(''); await api('/registrasi/settings/all', { method: 'PUT', body: JSON.stringify(form) }); setMsg('Pengaturan tersimpan.');
    })}>
      <h2>Pendaftaran siswa</h2>
      <Field label="Biaya registrasi (Rp)" name="biaya_registrasi" hint="Isi 0 jika pendaftaran gratis. Pendaftar yang sudah masuk tetap memakai biaya saat mereka mendaftar." error={f.errors.biaya_registrasi}>
        <input type="number" min={0} required value={form.biaya_registrasi} onChange={(e) => setForm({ ...form, biaya_registrasi: Number(e.target.value) })} />
      </Field>
      <Field label="Info pembayaran (QRIS / nomor rekening)" name="info_pembayaran" hint="Teks ini tampil di formulir pendaftaran publik." error={f.errors.info_pembayaran}>
        <textarea rows={4} value={form.info_pembayaran} onChange={(e) => setForm({ ...form, info_pembayaran: e.target.value })} />
      </Field>
      <Field label="Nomor WhatsApp admin" name="kontak_wa" hint="Format internasional tanpa + atau spasi, contoh 6281234567890. Dipakai untuk tombol Hubungi admin di web siswa (mis. lupa password). Kosongkan untuk menyembunyikan." error={f.errors.kontak_wa}>
        <input inputMode="numeric" data-kind="phone" placeholder="6281234567890" value={form.kontak_wa ?? ''} onChange={(e) => setForm({ ...form, kontak_wa: e.target.value })} />
      </Field>
      {f.error && <p className="error" role="alert">{f.error}</p>}{msg && <p className="notice" role="status">{msg}</p>}
      <button className="primary" disabled={f.busy}>Simpan</button>
    </form>
  );
}
