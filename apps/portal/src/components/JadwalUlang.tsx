import { useEffect, useState } from 'react';
import { hariIniWib, tanggalPanjang } from '@ecc/ui';
import { api } from '../api';
import { useForm } from '../form';
import Field from './Field';
import Loading from './Loading';
import { ui } from './Ui';

interface Data { jam_mulai: string; jam_selesai: string; guru_id: string; ruang_id: string; ada_absensi: boolean; guru: { id: string; nama: string }[]; ruang: { id: string; kode: string }[] }

/** Memindahkan satu pertemuan kelas privat ke hari atau jam lain. Jadwal mingguannya tidak berubah. */
export default function JadwalUlang({ jadwalId, tanggal, judul, onDone, onClose }: { jadwalId: string; tanggal: string; judul: string; onDone: () => void; onClose: () => void }) {
  const fm = useForm();
  const [d, setD] = useState<Data | null>(null);
  const [gagal, setGagal] = useState('');
  const [f, setF] = useState({ tanggal_baru: '', jam_mulai: '', jam_selesai: '', guru_id: '', ruang_id: '', alasan: '' });
  useEffect(() => {
    api<Data>(`/pertemuan/jadwal-ulang?jadwal_id=${jadwalId}&tanggal=${tanggal}`).then((x) => { setD(x); setF((v) => ({ ...v, jam_mulai: x.jam_mulai, jam_selesai: x.jam_selesai, guru_id: x.guru_id, ruang_id: x.ruang_id })); }).catch((e) => setGagal((e as Error).message));
  }, [jadwalId, tanggal]);
  if (gagal) return <div className="panel"><p className="error" role="alert">{gagal}</p></div>;
  if (!d) return <div className="panel"><Loading /></div>;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = fm.submit(async () => {
    await api('/pertemuan/jadwal-ulang', { method: 'POST', body: JSON.stringify({ jadwal_id: jadwalId, tanggal, ...f }) });
    ui.toast(`Pertemuan dijadwal ulang ke ${tanggalPanjang(f.tanggal_baru)}.`); onDone();
  });
  const batasAwal = new Date(Date.parse(hariIniWib()) - 14 * 864e5).toISOString().slice(0, 10);
  return (
    <form className="panel" onSubmit={submit} noValidate>
      <h2>Jadwal ulang</h2>
      <p className="muted">{judul}, {tanggalPanjang(tanggal)}, {d.jam_mulai}-{d.jam_selesai}</p>
      <p className="muted">{d.ada_absensi ? 'Absensi pertemuan ini sudah diisi, jadi hanya siswa yang tidak hadir yang mendapat pertemuan pengganti.' : 'Pertemuan lama ditiadakan dan semua siswanya pindah ke waktu yang baru.'} Sisa pertemuan siswa tidak berkurang sebelum ia hadir.</p>
      <Field label="Tanggal pengganti *" name="tanggal_baru" error={fm.errors.tanggal_baru}><input type="date" required min={batasAwal} value={f.tanggal_baru} onChange={set('tanggal_baru')} /></Field>
      <div className="grid2">
        <Field label="Jam mulai *" name="jam_mulai" error={fm.errors.jam_mulai}><input type="time" required value={f.jam_mulai} onChange={set('jam_mulai')} /></Field>
        <Field label="Jam selesai *" name="jam_selesai" error={fm.errors.jam_selesai}><input type="time" required value={f.jam_selesai} onChange={set('jam_selesai')} /></Field>
        <Field label="Guru *" name="guru_id" error={fm.errors.guru_id}><select required value={f.guru_id} onChange={set('guru_id')}><option value="">Pilih guru</option>{d.guru.map((g) => <option key={g.id} value={g.id}>{g.nama}</option>)}</select></Field>
        <Field label="Ruang *" name="ruang_id" error={fm.errors.ruang_id}><select required value={f.ruang_id} onChange={set('ruang_id')}><option value="">Pilih ruang</option>{d.ruang.map((r) => <option key={r.id} value={r.id}>{r.kode}</option>)}</select></Field>
      </div>
      <Field label="Alasan *" name="alasan" hint="Hanya terlihat oleh yang mengatur jadwal." error={fm.errors.alasan}><input required minLength={3} maxLength={200} value={f.alasan} placeholder="Misalnya: siswa sakit" onChange={set('alasan')} /></Field>
      {(fm.error || fm.errors.tanggal) && <p className="error" role="alert">{fm.error || fm.errors.tanggal}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Simpan</button><button type="button" onClick={onClose}>Batal</button></div>
    </form>
  );
}
