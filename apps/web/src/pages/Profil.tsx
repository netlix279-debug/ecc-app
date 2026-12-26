import { useEffect, useState } from 'react';
import { ASAL_INFO, PASSWORD_MIN_SISWA, TUJUAN_KURSUS, WALI_HUBUNGAN, batasLahir } from '@ecc/shared';
import { PasswordInput, useRealtime } from '@ecc/ui';
import { api, setToken } from '../api';
import type { Me } from '../App';
import Field from '../Field';
import { useForm } from '../form';
import Loading from '../Loading';

interface S { nama: string; tgl_lahir: string; jenis_kelamin: string | null; alamat: string | null; hp: string | null; sekolah: string | null; wali_nama: string | null; wali_hp: string | null; wali_hubungan: string | null; email: string;
  kelas_sekolah: string | null; kecamatan: string | null; asal_info: string | null; tujuan_kursus: string | null; setuju_promosi: boolean }
interface Res { siswa: S & { id: string }; pending: { id: string; payload: Record<string, string | null> } | null; terakhir: { status: string; reason: string | null } | null }
const KEYS = ['nama', 'tgl_lahir', 'jenis_kelamin', 'alamat', 'hp', 'sekolah', 'kelas_sekolah', 'kecamatan', 'asal_info', 'tujuan_kursus', 'wali_nama', 'wali_hp', 'wali_hubungan'] as const;
const LABEL: Record<string, string> = { nama: 'nama', tgl_lahir: 'tanggal lahir', jenis_kelamin: 'jenis kelamin', alamat: 'alamat', hp: 'nomor HP', sekolah: 'sekolah', kelas_sekolah: 'kelas di sekolah', kecamatan: 'kecamatan', asal_info: 'tahu ECC dari', tujuan_kursus: 'tujuan kursus', wali_nama: 'nama wali', wali_hp: 'nomor HP wali', wali_hubungan: 'hubungan wali' };

function DataSaya() {
  const [d, setD] = useState<Res | null>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const fm = useForm();
  const load = () => api<Res>('/siswa-perubahan/saya').then((r) => { setD(r); setF(Object.fromEntries(KEYS.map((k) => [k, (r.siswa as unknown as Record<string, string | null>)[k] ?? '']))); });
  useEffect(() => { load(); }, []);
  // hanya selama menunggu keputusan, supaya isian yang sedang diketik tidak tertimpa
  useRealtime(['siswa-perubahan'], () => { if (d?.pending) { setMsg(''); load(); } });
  if (!d) return <Loading />;
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = fm.submit(async () => {
    const cur = d.siswa as unknown as Record<string, string | null>;
    const body = Object.fromEntries(KEYS.filter((k) => (f[k] ?? '') !== (cur[k] ?? '')).map((k) => [k, f[k] === '' ? null : f[k]]));
    await api('/siswa-perubahan', { method: 'POST', body: JSON.stringify(body) });
    setMsg('Pengajuan perubahan dikirim dan menunggu persetujuan admin.'); await load();
  });
  return (
    <section>
      <h2>Data saya</h2>
      <p className="muted">Email akun: {d.siswa.email}. Perubahan data harus disetujui admin sebelum berlaku.</p>
      {msg && <p className="ok" role="status">{msg}</p>}
      {d.terakhir && !d.pending && <p className={d.terakhir.status === 'approved' ? 'ok' : 'error'}>Pengajuan terakhir {d.terakhir.status === 'approved' ? 'disetujui' : `ditolak${d.terakhir.reason ? `: ${d.terakhir.reason}` : ''}`}.</p>}
      {d.pending && (
        <div className="result">
          <p><strong>Pengajuan menunggu persetujuan:</strong> {Object.keys(d.pending.payload).map((k) => LABEL[k] ?? k).join(', ')}</p>
          <button onClick={async () => { await api(`/siswa-perubahan/${d.pending!.id}/cancel`, { method: 'POST' }); setMsg('Pengajuan dibatalkan.'); load(); }}>Batalkan pengajuan</button>
        </div>
      )}
      {!d.pending && (
        <form onSubmit={submit} noValidate>
          <div className="grid">
            <Field label="Nama lengkap" name="nama" error={fm.errors.nama}><input data-kind="nama" maxLength={100} value={f.nama ?? ''} onChange={set('nama')} /></Field>
            <Field label="Tanggal lahir" name="tgl_lahir" error={fm.errors.tgl_lahir}><input type="date" {...((f.tgl_lahir ?? '') !== d.siswa.tgl_lahir ? { 'data-kind': 'lahir', required: true } : {})} {...batasLahir()} value={f.tgl_lahir ?? ''} onChange={set('tgl_lahir')} /></Field>
            <Field label="Jenis kelamin" name="jenis_kelamin" error={fm.errors.jenis_kelamin}><select value={f.jenis_kelamin ?? ''} onChange={set('jenis_kelamin')}><option value="">Pilih</option><option value="L">Laki-laki</option><option value="P">Perempuan</option></select></Field>
            <Field label="No. HP" name="hp" error={fm.errors.hp}><input type="tel" value={f.hp ?? ''} onChange={set('hp')} /></Field>
            <Field label="Sekolah" name="sekolah" error={fm.errors.sekolah}><input value={f.sekolah ?? ''} onChange={set('sekolah')} /></Field>
            <Field label="Kelas di sekolah" name="kelas_sekolah" error={fm.errors.kelas_sekolah}><input maxLength={60} value={f.kelas_sekolah ?? ''} onChange={set('kelas_sekolah')} /></Field>
            <Field label="Alamat" name="alamat" error={fm.errors.alamat}><input value={f.alamat ?? ''} onChange={set('alamat')} /></Field>
            <Field label="Kecamatan" name="kecamatan" error={fm.errors.kecamatan}><input maxLength={80} value={f.kecamatan ?? ''} onChange={set('kecamatan')} /></Field>
            <Field label="Tahu ECC dari mana" name="asal_info" error={fm.errors.asal_info}><select value={f.asal_info ?? ''} onChange={set('asal_info')}><option value="">Belum diisi</option>{ASAL_INFO.map((x) => <option key={x} value={x}>{x}</option>)}</select></Field>
            <Field label="Tujuan kursus" name="tujuan_kursus" error={fm.errors.tujuan_kursus}><select value={f.tujuan_kursus ?? ''} onChange={set('tujuan_kursus')}><option value="">Belum diisi</option>{TUJUAN_KURSUS.map((x) => <option key={x} value={x}>{x}</option>)}</select></Field>
            <Field label="Nama wali" name="wali_nama" error={fm.errors.wali_nama}><input data-kind="nama" data-label="Nama wali" maxLength={100} value={f.wali_nama ?? ''} onChange={set('wali_nama')} /></Field>
            <Field label="No. HP wali" name="wali_hp" error={fm.errors.wali_hp}><input type="tel" value={f.wali_hp ?? ''} onChange={set('wali_hp')} /></Field>
            <Field label="Hubungan wali" name="wali_hubungan" error={fm.errors.wali_hubungan}><select value={f.wali_hubungan ?? ''} onChange={set('wali_hubungan')}><option value="">Pilih</option>{WALI_HUBUNGAN.map((h) => <option key={h} value={h}>{h}</option>)}</select></Field>
          </div>
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <button className="primary" disabled={fm.busy}>Ajukan perubahan</button>
        </form>
      )}
      <InfoPromo id={d.siswa.id} awal={d.siswa.setuju_promosi} />
    </section>
  );
}

/** Izin promosi langsung berlaku, tanpa persetujuan admin: memberi dan mencabutnya hak siswa sendiri. */
function InfoPromo({ id, awal }: { id: string; awal: boolean }) {
  const [ya, setYa] = useState(awal);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const ubah = async (v: boolean) => {
    setErr(''); setMsg('');
    try { await api(`/siswa/${id}/promosi`, { method: 'PUT', body: JSON.stringify({ setuju: v }) }); setYa(v); setMsg('Pilihan tersimpan.'); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="info-promo">
      <label className="rf-check"><input type="checkbox" checked={ya} onChange={(e) => ubah(e.target.checked)} /><span>Saya bersedia menerima info program dan promo ECC. Bisa diubah kapan saja dan langsung berlaku.</span></label>
      {msg && <p className="ok" role="status">{msg}</p>}{err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}

/** Setelah berhasil, siswa dikeluarkan dan diarahkan ke halaman masuk. `awal` = password masih buatan kantor: setelah diganti, akunnya langsung terbuka. */
export function GantiPassword({ onSelesai, awal, onKeluar }: { onSelesai: (user: Me) => Promise<void>; awal?: boolean; onKeluar?: () => void }) {
  const [pw, setPw] = useState({ current: '', next: '', ulang: '' });
  const fm = useForm();
  return (
    <form className="card" noValidate onSubmit={fm.submit(async () => {
      if (pw.next !== pw.ulang) { fm.setErrors({ ulang: 'Password baru dan pengulangannya tidak sama' }); return; }
      const r = await api<{ accessToken: string; user: Me }>('/auth/password', { method: 'POST', body: JSON.stringify({ current: pw.current, next: pw.next }) });
      if (r?.accessToken) setToken(r.accessToken);
      await onSelesai(r.user);
    })}>
      <h3>{awal ? 'Buat password Anda sendiri' : 'Ganti password'}</h3>
      {awal && <p className="muted">Password akun ini dibuatkan kantor. Ganti dulu sebelum melanjutkan.</p>}
      <div className="grid satu-kolom">
        <Field label={awal ? 'Password dari kantor' : 'Password saat ini'} name="current" error={fm.errors.current}><PasswordInput required autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
        <Field label="Password baru" name="next" hint="Minimal 8 karakter" error={fm.errors.next}><PasswordInput required data-kind="password" data-min={PASSWORD_MIN_SISWA} autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
        <Field label="Ulangi password baru" name="ulang" error={fm.errors.ulang}><PasswordInput required autoComplete="new-password" value={pw.ulang} onChange={(e) => setPw({ ...pw, ulang: e.target.value })} /></Field>
      </div>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      {!awal && <p className="hint">Setelah diganti, Anda masuk lagi dengan password baru di semua perangkat.</p>}
      <button className="primary" disabled={fm.busy}>Ganti password</button>{onKeluar && <> <button type="button" onClick={onKeluar}>Keluar</button></>}
    </form>
  );
}

export default function Profil({ onPasswordDiganti }: { onPasswordDiganti: () => Promise<void> }) {
  return <div className="stack-web"><DataSaya /><GantiPassword onSelesai={onPasswordDiganti} /></div>;
}
