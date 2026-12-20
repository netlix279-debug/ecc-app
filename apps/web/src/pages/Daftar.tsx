import { useEffect, useMemo, useState } from 'react';
import { WALI_HUBUNGAN } from '@ecc/shared';
import { api, readFile } from '../api';
import Field from '../Field';
import { useForm } from '../form';
import Loading from '../Loading';

interface Info { programs: { id: number; name: string }[]; levels: { id: string; program_id: number; nama: string }[]; biaya_registrasi: number; info_pembayaran: string }
const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');
const ageOf = (iso: string) => { if (!iso) return 99; const b = new Date(iso), t = new Date(); let a = t.getFullYear() - b.getFullYear(); if (t < new Date(t.getFullYear(), b.getMonth(), b.getDate())) a--; return a; };

export default function Daftar({ onCheck }: { onCheck: () => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [loadError, setLoadError] = useState('');
  const [f, setF] = useState<Record<string, string>>({ jenis_kelamin: '' });
  const [picks, setPicks] = useState([{ program_id: '', level_id: '' }]);
  const [bukti, setBukti] = useState<Awaited<ReturnType<typeof readFile>> | null>(null);
  const [done, setDone] = useState<{ kode: string; biaya: number } | null>(null);
  const fm = useForm();
  useEffect(() => { api<Info>('/public/info').then(setInfo).catch((e) => setLoadError(e.message)); }, []);
  const minor = useMemo(() => ageOf(f.tgl_lahir ?? '') < 18, [f.tgl_lahir]);
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = fm.submit(async () => {
    if (f.password !== f.password2) { fm.setErrors({ password2: 'Konfirmasi password tidak sama' }); return; }
    const { password2: _x, ...rest } = f;
    const body = { ...rest, jenis_kelamin: f.jenis_kelamin || null, programs: picks.map((p) => ({ program_id: Number(p.program_id), level_id: p.level_id })), bukti: bukti ?? undefined };
    setDone(await api('/public/registrasi', { method: 'POST', body: JSON.stringify(body) }));
  });

  if (done) return (
    <div className="card">
      <h2>Pendaftaran terkirim</h2>
      <p>Simpan kode pendaftaran Anda: <strong className="kode">{done.kode}</strong></p>
      <p>{done.biaya > 0 ? bukti ? 'Bukti pembayaran Anda sudah kami terima dan akan diverifikasi oleh admin.' : `Silakan bayar biaya registrasi ${rp(done.biaya)} lalu unggah bukti pembayaran di menu "Cek status".` : 'Pendaftaran Anda akan diperiksa oleh admin.'}</p>
      <p className="muted">Setelah disetujui, Anda bisa masuk dengan email dan password yang Anda buat.</p>
      <button className="primary" onClick={onCheck}>Cek status pendaftaran</button>
    </div>
  );
  if (!info) return <div className="card">{loadError ? <p className="error">{loadError}</p> : <Loading />}</div>;
  const taken = new Set(picks.map((p) => p.program_id));
  return (
    <form className="card" onSubmit={submit} noValidate>
      <h2>Formulir pendaftaran siswa baru</h2>
      <fieldset><legend>Data siswa</legend>
        <div className="grid">
          <Field label="Nama lengkap *" name="nama" error={fm.errors.nama}><input required value={f.nama ?? ''} onChange={set('nama')} autoComplete="name" /></Field>
          <Field label="Tanggal lahir *" name="tgl_lahir" error={fm.errors.tgl_lahir}><input type="date" required value={f.tgl_lahir ?? ''} onChange={set('tgl_lahir')} /></Field>
          <Field label="Jenis kelamin" name="jenis_kelamin" error={fm.errors.jenis_kelamin}><select value={f.jenis_kelamin} onChange={set('jenis_kelamin')}><option value="">Pilih</option><option value="L">Laki-laki</option><option value="P">Perempuan</option></select></Field>
          <Field label="Sekolah" name="sekolah" error={fm.errors.sekolah}><input value={f.sekolah ?? ''} onChange={set('sekolah')} /></Field>
          <Field label="No. HP" name="hp" error={fm.errors.hp}><input type="tel" value={f.hp ?? ''} onChange={set('hp')} autoComplete="tel" /></Field>
          <Field label="Alamat" name="alamat" error={fm.errors.alamat}><input value={f.alamat ?? ''} onChange={set('alamat')} /></Field>
        </div>
      </fieldset>
      {minor && (
        <fieldset><legend>Data wali (wajib untuk siswa di bawah 18 tahun)</legend>
          <div className="grid">
            <Field label="Nama wali *" name="wali_nama" error={fm.errors.wali_nama}><input required value={f.wali_nama ?? ''} onChange={set('wali_nama')} /></Field>
            <Field label="No. HP wali *" name="wali_hp" error={fm.errors.wali_hp}><input type="tel" required value={f.wali_hp ?? ''} onChange={set('wali_hp')} /></Field>
            <Field label="Hubungan dengan siswa *" name="wali_hubungan" error={fm.errors.wali_hubungan}>
              <select required value={f.wali_hubungan ?? ''} onChange={set('wali_hubungan')}><option value="">Pilih</option>{WALI_HUBUNGAN.map((h) => <option key={h} value={h}>{h}</option>)}</select>
            </Field>
          </div>
        </fieldset>
      )}
      <fieldset><legend>Program yang diambil</legend>
        {picks.map((p, i) => (
          <div className="grid" key={i}>
            <Field label="Program *" name={`program_${i}`} error={i === 0 ? fm.errors.programs : undefined}>
              <select required value={p.program_id} onChange={(e) => setPicks(picks.map((x, k) => (k === i ? { program_id: e.target.value, level_id: '' } : x)))}>
                <option value="">Pilih program</option>{info.programs.map((pr) => <option key={pr.id} value={pr.id} disabled={taken.has(String(pr.id)) && p.program_id !== String(pr.id)}>{pr.name}</option>)}
              </select>
            </Field>
            <Field label="Level *" name={`level_${i}`}>
              <select required disabled={!p.program_id} value={p.level_id} onChange={(e) => setPicks(picks.map((x, k) => (k === i ? { ...x, level_id: e.target.value } : x)))}>
                <option value="">Pilih level</option>{info.levels.filter((l) => l.program_id === Number(p.program_id)).map((l) => <option key={l.id} value={l.id}>{l.nama}</option>)}
              </select>
            </Field>
            {picks.length > 1 && <button type="button" className="link" onClick={() => setPicks(picks.filter((_, k) => k !== i))}>Hapus program ini</button>}
          </div>
        ))}
        {picks.length < info.programs.length && <button type="button" className="link" onClick={() => setPicks([...picks, { program_id: '', level_id: '' }])}>+ Tambah program lain</button>}
      </fieldset>
      <fieldset><legend>Akun untuk masuk</legend>
        <div className="grid">
          <Field label="Email *" name="email" error={fm.errors.email}><input type="email" required value={f.email ?? ''} onChange={set('email')} autoComplete="email" /></Field>
          <Field label="Password *" name="password" hint="Minimal 8 karakter" error={fm.errors.password}><input type="password" required minLength={8} value={f.password ?? ''} onChange={set('password')} autoComplete="new-password" /></Field>
          <Field label="Ulangi password *" name="password2" error={fm.errors.password2}><input type="password" required value={f.password2 ?? ''} onChange={set('password2')} autoComplete="new-password" /></Field>
        </div>
      </fieldset>
      <fieldset><legend>Pembayaran registrasi</legend>
        <p>Biaya registrasi: <strong>{info.biaya_registrasi > 0 ? rp(info.biaya_registrasi) : 'Gratis'}</strong></p>
        {info.biaya_registrasi > 0 && (
          <>
            {info.info_pembayaran && <pre className="pay">{info.info_pembayaran}</pre>}
            <Field label="Bukti pembayaran" name="bukti" hint="JPG, PNG, atau PDF, maks. 2 MB. Boleh diunggah nanti." error={fm.errors.bukti}>
              <input type="file" accept="image/jpeg,image/png,application/pdf" onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file && file.size > 2 * 1024 * 1024) { fm.setErrors({ bukti: 'Ukuran file maksimal 2 MB' }); e.target.value = ''; setBukti(null); return; }
                setBukti(file ? await readFile(file) : null);
              }} />
            </Field>
          </>
        )}
      </fieldset>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <button className="primary" disabled={fm.busy}>{fm.busy ? 'Mengirim…' : 'Kirim pendaftaran'}</button>
    </form>
  );
}
