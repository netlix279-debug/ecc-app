import { useState } from 'react';
import { Eye, EyeOff, Pencil, Trash2 } from 'lucide-react';
import { hariIniWib, Kalender, tanggalPanjang, type EntriKalender } from '@ecc/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import Aksi from '../components/Aksi';
import Field from '../components/Field';
import GuruPengganti from '../components/GuruPengganti';
import JadwalUlang from '../components/JadwalUlang';
import { Drawer, ui } from '../components/Ui';
import { useForm } from '../form';
import { dariUrl } from '../paging';

const AUDIENS = { siswa: 'Siswa dan staf', staf: 'Staf dan guru saja' } as const;
interface Isi { id?: string; judul: string; jenis: 'libur' | 'kegiatan'; tanggal_mulai: string; tanggal_selesai: string; keterangan: string; audiens: keyof typeof AUDIENS }

function Form({ awal, onDone, onClose }: { awal: Isi; onDone: () => void; onClose: () => void }) {
  const fm = useForm();
  const [f, setF] = useState(awal);
  const submit = fm.submit(async () => {
    const { id, ...isi } = f;
    await api(id ? `/kalender/kegiatan/${id}` : '/kalender/kegiatan', { method: id ? 'PATCH' : 'POST', body: JSON.stringify({ ...isi, keterangan: isi.keterangan || null }) });
    ui.toast('Kalender tersimpan.'); onDone();
  });
  return (
    <form className="panel" onSubmit={submit} noValidate>
      <h2>{f.id ? 'Ubah' : 'Tambah'} libur atau kegiatan</h2>
      <Field label="Judul *" name="judul" error={fm.errors.judul}><input required minLength={3} maxLength={150} value={f.judul} onChange={(e) => setF({ ...f, judul: e.target.value })} /></Field>
      <Field label="Jenis" name="jenis" error={fm.errors.jenis}><select value={f.jenis} onChange={(e) => setF({ ...f, jenis: e.target.value as Isi['jenis'], audiens: e.target.value === 'libur' && f.audiens === 'staf' ? 'siswa' : f.audiens })}><option value="libur">Libur (tidak ada kelas)</option><option value="kegiatan">Kegiatan</option></select></Field>
      <Field label="Tanggal mulai *" name="tanggal_mulai" error={fm.errors.tanggal_mulai}><input type="date" required value={f.tanggal_mulai} onChange={(e) => setF({ ...f, tanggal_mulai: e.target.value, tanggal_selesai: f.tanggal_selesai < e.target.value ? e.target.value : f.tanggal_selesai })} /></Field>
      <Field label="Tanggal selesai *" name="tanggal_selesai" error={fm.errors.tanggal_selesai}><input type="date" required min={f.tanggal_mulai} value={f.tanggal_selesai} onChange={(e) => setF({ ...f, tanggal_selesai: e.target.value })} /></Field>
      <Field label="Terlihat oleh" name="audiens" error={fm.errors.audiens}><select value={f.audiens} onChange={(e) => setF({ ...f, audiens: e.target.value as Isi['audiens'] })}>{Object.entries(AUDIENS).filter(([k]) => f.jenis !== 'libur' || k !== 'staf').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Keterangan" name="keterangan" error={fm.errors.keterangan}><textarea rows={3} maxLength={500} value={f.keterangan} onChange={(e) => setF({ ...f, keterangan: e.target.value })} /></Field>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Simpan</button><button type="button" onClick={onClose}>Batal</button></div>
    </form>
  );
}

export default function KalenderPage() {
  const { allowed } = useAuth();
  const [versi, setVersi] = useState(0);
  const [form, setForm] = useState<Isi | null>(null);
  const [atur, setAtur] = useState<EntriKalender | null>(null);
  const [ulang, setUlang] = useState<EntriKalender | null>(null);
  const [tanggal, setTanggal] = useState(hariIniWib());
  const canWrite = allowed('kalender', 'update');
  const canAtur = allowed('jadwal', 'update');
  const canDelete = allowed('kalender', 'delete');
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); ui.toast(ok); setVersi((v) => v + 1); } catch (e) { ui.toast((e as Error).message, 'error'); } };

  const aksi = (e: EntriKalender) => {
    if (e.tipe === 'kelas') {
      if (!canAtur || !e.jadwal_id) return null;
      if (e.dipindah) return <div className="actions"><button onClick={async () => { if (await ui.confirm({ title: 'Batalkan jadwal ulang?', message: `${e.judul}. Pertemuan pengganti ${tanggalPanjang(e.dipindah!)} dihapus.${e.libur ? ` Pertemuan ${tanggalPanjang(e.tanggal)} kembali seperti jadwal biasa.` : ''}`, confirmLabel: 'Batalkan jadwal ulang', danger: true })) run(() => api(`/pertemuan/${e.jadwal_id}/${e.tanggal}`, { method: 'DELETE' }), 'Jadwal ulang dibatalkan.'); }}>Batalkan jadwal ulang</button></div>;
      const guru = !e.libur || e.pengecualian === 'ditiadakan';
      return guru || e.privat ? <div className="actions">
        {e.privat && <button onClick={() => setUlang(e)}>Jadwal ulang</button>}
        {guru && <button onClick={() => setAtur(e)}>{e.pengecualian === 'diganti' ? 'Ubah guru pengganti' : e.pengecualian ? 'Ubah pertemuan' : 'Guru berhalangan'}</button>}
      </div> : null;
    }
    if (!canWrite || e.tipe === 'ujian' || e.tipe === 'tryout') return null; // ujian diatur di menunya sendiri
    const url = `/kalender/kegiatan/${e.id}`;
    return (
      <div className="actions">
        <Aksi ikon={Pencil} label="Ubah" tanya={{ judul: `Ubah “${e.judul}”?`, tombol: 'Ya, ubah' }} onClick={() => setForm({ id: e.id, judul: e.judul, jenis: e.tipe as Isi['jenis'], tanggal_mulai: e.tanggal, tanggal_selesai: e.selesai, keterangan: e.keterangan ?? '', audiens: e.audiens ?? 'siswa' })} />
        <Aksi ikon={e.aktif === false ? Eye : EyeOff} label={e.aktif === false ? 'Tampilkan' : 'Sembunyikan'} tanya={{ judul: `${e.aktif === false ? 'Tampilkan' : 'Sembunyikan'} “${e.judul}”?`, isi: e.aktif === false ? 'Siswa dan guru akan melihatnya lagi.' : e.tipe === 'libur' ? 'Kelas pada tanggal itu kembali ditandai masuk.' : 'Siswa dan guru tidak melihatnya lagi.' }} onClick={() => run(() => api(url, { method: 'PATCH', body: JSON.stringify({ aktif: e.aktif === false }) }), e.aktif === false ? 'Ditampilkan kembali.' : 'Disembunyikan dari siswa dan guru.')} />
        {canDelete && <Aksi ikon={Trash2} label="Hapus" bahaya tanya={{ judul: `Hapus “${e.judul}”?`, isi: 'Data dihapus permanen dari kalender.' }} onClick={() => run(() => api(url, { method: 'DELETE' }), 'Dihapus dari kalender.')} />}
      </div>
    );
  };
  return (
    <section className="stack">
      {canWrite && <div className="toolbar"><span className="muted">Tentukan waktu libur di sini. Bila seorang guru berhalangan, klik kelasnya lalu Guru berhalangan. Kelas privat bisa dipindah lewat Jadwal ulang.</span>
        <button className="primary" onClick={() => setForm({ judul: '', jenis: 'libur', tanggal_mulai: tanggal, tanggal_selesai: tanggal, keterangan: '', audiens: 'siswa' })}>Atur libur atau kegiatan</button></div>}
      {form && <Drawer isian onClose={() => setForm(null)}><Form awal={form} onClose={() => setForm(null)} onDone={() => { setForm(null); setVersi((v) => v + 1); }} /></Drawer>}
      {atur && <Drawer isian onClose={() => setAtur(null)}><GuruPengganti jadwalId={atur.jadwal_id!} tanggal={atur.tanggal} judul={atur.judul} onClose={() => setAtur(null)} onDone={() => { setAtur(null); setVersi((v) => v + 1); }} /></Drawer>}
      {ulang && <Drawer isian onClose={() => setUlang(null)}><JadwalUlang jadwalId={ulang.jadwal_id!} tanggal={ulang.tanggal} judul={ulang.judul} onClose={() => setUlang(null)} onDone={() => { setUlang(null); setVersi((v) => v + 1); }} /></Drawer>}
      <div className="panel"><Kalender perKelas tanpaKelas={!allowed('jadwal', 'read')} awal={dariUrl('tanggal')} versi={versi} aksi={aksi} onTanggal={setTanggal} muat={async (dari, sampai) => (await api<{ items: EntriKalender[] }>(`/kalender?dari=${dari}&sampai=${sampai}`)).items} /></div>
    </section>
  );
}
