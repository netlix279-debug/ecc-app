import { useEffect, useState } from 'react';
import { tanggalPanjang } from '@ecc/ui';
import { api } from '../api';
import { useForm } from '../form';
import Field from './Field';
import Loading from './Loading';
import { kirimDenganPeringatan, ui } from './Ui';

interface Pertemuan {
  jadwal_id: string; tanggal: string; jam_mulai: string; jam_selesai: string; guru: string;
  status: 'diganti' | 'ditiadakan' | null; pengganti_id: string | null; pengganti: string | null; alasan: string | null; libur: boolean; ada_absensi: boolean;
}
interface Data { items: Pertemuan[]; guru: { id: string; nama: string; bentrok: string[] }[] }
const kunci = (p: Pertemuan) => `${p.jadwal_id}:${p.tanggal}`;

/** Guru berhalangan: tunjuk pengganti atau tiadakan pertemuan, untuk satu atau beberapa tanggal. Jadwal utama tidak berubah. */
export default function GuruPengganti({ jadwalId, tanggal, judul, cutiSampai, onDone, onClose }: { jadwalId: string; tanggal: string; judul: string; /** gurunya cuti sampai tanggal ini: pertemuan selama cuti langsung tercentang */ cutiSampai?: string; onDone: () => void; onClose: () => void }) {
  const fm = useForm();
  const [data, setData] = useState<Data | null>(null);
  const [gagal, setGagal] = useState('');
  const [pilih, setPilih] = useState<string[]>([`${jadwalId}:${tanggal}`]);
  const [cara, setCara] = useState<'ganti' | 'tiada'>('ganti');
  const [guru, setGuru] = useState('');
  const [alasan, setAlasan] = useState('');
  useEffect(() => {
    api<Data>(`/pertemuan?jadwal_id=${jadwalId}&tanggal=${tanggal}`).then((d) => {
      setData(d);
      if (cutiSampai) { setPilih(d.items.filter((x) => (!x.libur && !x.status && x.tanggal <= cutiSampai) || kunci(x) === `${jadwalId}:${tanggal}`).map(kunci)); setAlasan('Cuti'); }
      const p = d.items.find((x) => kunci(x) === `${jadwalId}:${tanggal}`);
      if (p?.status) { setCara(p.status === 'diganti' ? 'ganti' : 'tiada'); setGuru(p.pengganti_id ?? ''); setAlasan(p.alasan ?? ''); }
    }).catch((e) => setGagal((e as Error).message));
  }, [jadwalId, tanggal, cutiSampai]);
  if (gagal) return <div className="panel"><p className="error" role="alert">{gagal}</p></div>;
  if (!data) return <div className="panel"><Loading /></div>;

  const ini = data.items.find((x) => kunci(x) === `${jadwalId}:${tanggal}`)!;
  const bentrok = (g: Data['guru'][number]) => g.bentrok.some((b) => pilih.includes(b));
  const terpilih = data.guru.find((g) => g.id === guru);
  const submit = fm.submit(async () => {
    const pertemuan = data.items.filter((p) => pilih.includes(kunci(p))).map((p) => ({ jadwal_id: p.jadwal_id, tanggal: p.tanggal }));
    const daftar = pertemuan.map((p) => tanggalPanjang(p.tanggal)).join('; ');
    const ok = await ui.confirm(cara === 'ganti'
      ? { title: `Tunjuk ${terpilih?.nama} sebagai guru pengganti?`, message: `${judul}. ${daftar}. Langsung terlihat oleh siswa dan kedua guru.`, confirmLabel: 'Tunjuk' }
      : { title: 'Tiadakan pertemuan?', message: `${judul}. ${daftar}. Siswa langsung melihat bahwa kelasnya tidak masuk.`, confirmLabel: 'Tiadakan', danger: true });
    if (!ok) return;
    if (!(await kirimDenganPeringatan('tetap', { title: 'Honornya sudah masuk slip gaji', confirmLabel: 'Tetap ganti gurunya' },
      (tetap) => api('/pertemuan', { method: 'PUT', body: JSON.stringify({ pertemuan, guru_id: cara === 'ganti' ? guru : null, alasan, ...(tetap && { tetap }) }) })))) return;
    ui.toast(cara === 'ganti' ? 'Guru pengganti tersimpan.' : 'Pertemuan ditiadakan.'); onDone();
  });
  const kembalikan = async () => {
    if (!(await ui.confirm({ title: `Kembalikan ke ${ini.guru}?`, message: `Pertemuan ${tanggalPanjang(tanggal)} berjalan seperti jadwal biasa.`, confirmLabel: 'Kembalikan' }))) return;
    try { await api(`/pertemuan/${jadwalId}/${tanggal}`, { method: 'DELETE' }); ui.toast('Pertemuan dikembalikan ke guru asli.'); onDone(); } catch (e) { ui.toast((e as Error).message, 'error'); }
  };
  return (
    <form className="panel" onSubmit={submit} noValidate>
      <h2>Guru berhalangan</h2>
      <p className="muted">{judul} · {ini.guru}</p>
      <fieldset className="ganti-daftar">
        <legend>Pertemuan yang diatur</legend>
        {data.items.map((p) => {
          const k = kunci(p);
          const mati = p.libur || (cara === 'tiada' && p.ada_absensi);
          return (
            <label key={k} className="check">
              <input type="checkbox" disabled={mati || k === kunci(ini)} checked={pilih.includes(k)} onChange={(e) => setPilih(e.target.checked ? [...pilih, k] : pilih.filter((x) => x !== k))} />
              <span>{tanggalPanjang(p.tanggal)}, {p.jam_mulai}-{p.jam_selesai}
                {(p.libur || p.status || p.ada_absensi) && <small className="muted"> · {p.libur ? 'libur' : p.status === 'diganti' ? `digantikan ${p.pengganti}` : p.status === 'ditiadakan' ? 'ditiadakan' : 'absensi sudah diisi'}</small>}</span>
            </label>
          );
        })}
      </fieldset>
      {fm.errors.pertemuan && <p className="error" role="alert">{fm.errors.pertemuan}</p>}
      <Field label="Tindakan" name="cara"><select value={cara} onChange={(e) => { const c = e.target.value as typeof cara; setCara(c); if (c === 'tiada') setPilih(pilih.filter((k) => k === kunci(ini) || !data.items.find((p) => kunci(p) === k)?.ada_absensi)); }}>
        <option value="ganti">Tunjuk guru pengganti</option><option value="tiada">Tiadakan pertemuan</option></select></Field>
      {cara === 'ganti' && (
        <Field label="Guru pengganti *" name="guru_id" error={fm.errors.guru_id ?? (terpilih && bentrok(terpilih) ? 'Guru ini cuti atau mengajar kelas lain di salah satu tanggal yang dipilih.' : undefined)}>
          <select required value={guru} onChange={(e) => setGuru(e.target.value)}>
            <option value="">— pilih guru —</option>
            {data.guru.map((g) => <option key={g.id} value={g.id} disabled={bentrok(g)}>{g.nama}{bentrok(g) ? ' (cuti atau bentrok)' : ''}</option>)}
          </select>
        </Field>
      )}
      <Field label="Alasan * (hanya terlihat oleh SA, Admin, dan Staff)" name="alasan" error={fm.errors.alasan}><input required minLength={3} maxLength={200} value={alasan} placeholder="Misalnya: sakit" onChange={(e) => setAlasan(e.target.value)} /></Field>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions">
        <button className="primary" disabled={fm.busy || (cara === 'ganti' && !!terpilih && bentrok(terpilih))}>Simpan</button>
        {ini.status && <button type="button" onClick={kembalikan}>Kembalikan ke guru asli</button>}
        <button type="button" onClick={onClose}>Batal</button>
      </div>
    </form>
  );
}
