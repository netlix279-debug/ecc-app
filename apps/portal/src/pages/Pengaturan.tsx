import { konfirmasiUang } from '../components/konfirmasiUang';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { InputRupiah, rupiah as rp } from '@ecc/ui';
import { useSearchParams } from 'react-router-dom';
import Field from '../components/Field';
import { useForm } from '../form';
import PengaturanAlert from './PengaturanAlert';

function Umum() {
  const [form, setForm] = useState({ biaya_registrasi: 0, info_pembayaran: '', kontak_wa: '' });
  const [msg, setMsg] = useState('');
  const [siap, setSiap] = useState(false);
  const [lama, setLama] = useState(0);
  const f = useForm();
  useEffect(() => { api<typeof form>('/registrasi/settings/all').then((d) => { setForm(d); setLama(d.biaya_registrasi); setSiap(true); }).catch(f.fail); }, []);
  const kurang = [!form.info_pembayaran.trim() && 'info pembayaran', !form.kontak_wa?.trim() && 'nomor WhatsApp'].filter(Boolean);
  return (
    <form className="panel narrow" noValidate onSubmit={f.submit(async () => {
      if (form.biaya_registrasi !== lama && !(await konfirmasiUang({ title: 'Ubah biaya registrasi?', baris: [['Sekarang', rp(lama)], ['Menjadi', rp(form.biaya_registrasi), true]], catatan: 'Berlaku untuk pendaftar berikutnya.', confirmLabel: 'Simpan' }))) return;
      setMsg(''); await api('/registrasi/settings/all', { method: 'PUT', body: JSON.stringify(form) }); setLama(form.biaya_registrasi); setMsg('Pengaturan tersimpan.');
    })}>
      <h2>Pendaftaran siswa</h2>
      {siap && kurang.length > 0 && <p className="peringatan" role="status">Isi {kurang.join(' dan ')}. Tanpa itu, {!form.info_pembayaran.trim() ? 'pendaftar tidak tahu harus membayar ke mana' : 'siswa tidak bisa menghubungi admin dari web'}.</p>}
      <Field label="Biaya registrasi (Rp)" name="biaya_registrasi" hint="Isi 0 jika pendaftaran gratis. Pendaftar yang sudah masuk tetap memakai biaya saat mereka mendaftar." error={f.errors.biaya_registrasi}>
        <InputRupiah required value={form.biaya_registrasi} onChange={(v) => setForm({ ...form, biaya_registrasi: v === '' ? ('' as unknown as number) : Number(v) })} />
      </Field>
      <Field label="Info pembayaran (QRIS / nomor rekening)" name="info_pembayaran" hint="Tampil di formulir pendaftaran, halaman Cek status, dan saat siswa membayar tagihan. Tulis nama bank, nomor rekening, dan nama pemiliknya." error={f.errors.info_pembayaran}>
        <textarea rows={4} value={form.info_pembayaran} onChange={(e) => setForm({ ...form, info_pembayaran: e.target.value })} />
      </Field>
      <Field label="Nomor WhatsApp admin" name="kontak_wa" hint="Format internasional tanpa + atau spasi, contoh 6281234567890. Dipakai untuk tombol Hubungi admin di web siswa, misalnya saat lupa password." error={f.errors.kontak_wa}>
        <input inputMode="numeric" data-kind="phone" placeholder="6281234567890" value={form.kontak_wa ?? ''} onChange={(e) => setForm({ ...form, kontak_wa: e.target.value })} />
      </Field>
      {f.error && <p className="error" role="alert">{f.error}</p>}{msg && <p className="notice" role="status">{msg}</p>}
      <button className="primary" disabled={f.busy}>Simpan</button>
    </form>
  );
}

const TAB: [string, string][] = [['umum', 'Umum'], ['alert', 'Alert dan batas angka']];
export default function Pengaturan() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') === 'alert' ? 'alert' : 'umum';
  return (
    <section className="stack">
      <div className="tabs" role="tablist" aria-label="Pengaturan">{TAB.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setSp(k === 'umum' ? {} : { tab: k })}>{l}</button>)}</div>
      {tab === 'alert' ? <PengaturanAlert /> : <Umum />}
    </section>
  );
}
