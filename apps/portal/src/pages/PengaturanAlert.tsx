import { Pencil, Power, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ALERT_JENIS, JENIS_ALERT, peranAlert, ROLE_LABEL, type JenisAlert, type Role } from '@ecc/shared';
import { InputRupiah } from '@ecc/ui';
import { api } from '../api';
import Aksi from '../components/Aksi';
import Field from '../components/Field';
import { BarisKosong } from '../components/Kosong';
import Loading from '../components/Loading';
import { Drawer, ui } from '../components/Ui';
import { useForm } from '../form';
import { Potong } from '../paging';

interface Aturan { id: string; jenis: JenisAlert; aktif: boolean; batas: number | null; batas2: number | null; peran: Role[] }
type Angka = Record<'absen_beruntun' | 'nilai_turun' | 'harian_beruntun' | 'harian_sebulan' | 'hadir_min' | 'tagih_min' | 'pendapatan_turun' | 'kelas_sepi' | 'kelas_penuh' | 'pengeluaran_besar', number>;
type Isian = { jenis: JenisAlert | ''; batas: number | ''; batas2: number | ''; peran: Role[] };
const BATAS = ['batas', 'batas2'] as const;

function FormAlert({ a, onDone }: { a: Aturan | null; onDone: (ok?: string) => void }) {
  const fm = useForm();
  const [f, setF] = useState<Isian>(a ? { jenis: a.jenis, batas: a.batas ?? '', batas2: a.batas2 ?? '', peran: a.peran } : { jenis: '', batas: '', batas2: '', peran: [] });
  const j = f.jenis ? ALERT_JENIS[f.jenis] : null;
  const pilih = (x: JenisAlert | '') => setF({ jenis: x, batas: (x && ALERT_JENIS[x].batas?.awal) || '', batas2: (x && ALERT_JENIS[x].batas2?.awal) || '', peran: [] });
  return (
    <form className="panel" noValidate onSubmit={fm.submit(async () => {
      if (!f.peran.length) return fm.setErrors({ peran: 'Pilih minimal satu peran' });
      const isi = { ...(a ? {} : { jenis: f.jenis }), batas: f.batas === '' ? null : f.batas, batas2: f.batas2 === '' ? null : f.batas2, peran: f.peran };
      await api(a ? `/alert/aturan/${a.id}` : '/alert/aturan', { method: a ? 'PATCH' : 'POST', body: JSON.stringify(isi) });
      onDone(a ? 'Alert disimpan.' : 'Alert ditambahkan.');
    })}>
      <h2>{a ? 'Ubah' : 'Tambah'} alert</h2>
      {a ? <h3 style={{ marginTop: 0 }}>{j!.label}</h3> : <Field label="Kondisi yang dipantau *" name="jenis" error={fm.errors.jenis}><select required value={f.jenis} onChange={(e) => pilih(e.target.value as JenisAlert | '')}><option value="">Pilih kondisi</option>{JENIS_ALERT.map((x) => <option key={x} value={x}>{ALERT_JENIS[x].label}</option>)}</select></Field>}
      {j && <>
        <p className="muted">{j.arti}</p>
        {BATAS.map((k) => { const b = j[k]; return b && <Field key={k} label={`${b.label} *`} name={k} error={fm.errors[k]}><input type="number" inputMode="numeric" required min={1} max={b.maks} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value === '' ? '' : Number(e.target.value) })} /></Field>; })}
        <fieldset className="pilihan" style={{ marginBottom: 14 }}><legend>Tampil untuk *</legend>
          {peranAlert(f.jenis as JenisAlert).map((x) => <label key={x} className="check"><input type="checkbox" checked={f.peran.includes(x)} onChange={(e) => { fm.clear(); setF({ ...f, peran: e.target.checked ? [...f.peran, x] : f.peran.filter((y) => y !== x) }); }} />{ROLE_LABEL[x]}</label>)}
          <small className="muted">Hanya peran yang boleh melihat datanya. Koordinator dan guru hanya mendapat alert dari program, level, atau kelasnya.</small>
          {fm.errors.peran && <small className="field-error" role="alert">{fm.errors.peran}</small>}
        </fieldset>
      </>}
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Simpan</button><button type="button" onClick={() => onDone()}>Batal</button></div>
    </form>
  );
}

type Kalimat = [kunci: keyof Angka, sebelum: string, sesudah: string, min: number, maks: number];
/** Batas yang menandai sesuatu di halaman lain, ditulis sebagai kalimat dengan angkanya di tengah. */
const BATAS_ANGKA: { judul: string; isi: Kalimat[] }[] = [
  { judul: 'Pengeluaran', isi: [['pengeluaran_besar', 'Harus disetujui Principal, Admin, atau SA mulai dari Rp', '', 1, 1_000_000_000]] },
  { judul: 'Laporan absensi harian', isi: [
    ['harian_beruntun', 'Sorot siswa yang tidak masuk', 'kali berturut-turut atau lebih', 1, 30],
    ['harian_sebulan', 'Sorot juga yang tidak masuk', 'kali atau lebih dalam 30 hari', 1, 30],
  ] },
  { judul: 'Tindak lanjut siswa untuk koordinator', isi: [
    ['absen_beruntun', 'Tampilkan siswa yang tidak masuk', 'kali berturut-turut atau lebih', 2, 30],
    ['nilai_turun', 'Tampilkan bila rata-rata nilai turun', 'poin atau lebih', 1, 50],
  ] },
  { judul: 'Laporan Principal', isi: [
    ['hadir_min', 'Tandai program yang kehadirannya di bawah', 'persen', 1, 100],
    ['tagih_min', 'Tandai bila tagihan jatuh tempo yang dibayar di bawah', 'persen', 1, 100],
    ['pendapatan_turun', 'Tandai bila pendapatan program turun lebih dari', 'persen', 1, 100],
    ['kelas_sepi', 'Kelas disebut sepi bila terisi kurang dari', 'persen', 1, 100],
    ['kelas_penuh', 'Kelas disebut hampir penuh bila terisi', 'persen atau lebih', 1, 100],
  ] },
];

function BatasAngka({ awal }: { awal: Angka }) {
  const fm = useForm();
  const [f, setF] = useState<Record<keyof Angka, number | ''>>(awal);
  return (
    <form className="panel stack" noValidate onSubmit={fm.submit(async () => { await api('/alert/angka', { method: 'PUT', body: JSON.stringify(f) }); ui.toast('Batas angka disimpan.'); })}>
      <h2 style={{ margin: 0 }}>Batas angka di halaman lain</h2>
      {BATAS_ANGKA.map((b) => <fieldset key={b.judul} className="kalimat"><legend>{b.judul}</legend>
        {b.isi.map(([k, sebelum, sesudah, min, maks]) => <div key={k}>
          <label>{sebelum} {k === 'pengeluaran_besar' ? <InputRupiah name={k} className="rupiah" required min={min} max={maks} aria-invalid={!!fm.errors[k]} value={f[k]} onChange={(x) => setF({ ...f, [k]: x === '' ? '' : Number(x) })} /> : <input name={k} type="number" inputMode="numeric" required min={min} max={maks} aria-invalid={!!fm.errors[k]} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value === '' ? '' : Number(e.target.value) })} />} {sesudah}</label>
          {fm.errors[k] && <small className="field-error" role="alert">{fm.errors[k]}</small>}
        </div>)}
      </fieldset>)}
      {fm.error && <p className="error" role="alert" style={{ margin: 0 }}>{fm.error}</p>}
      <div><button className="primary" disabled={fm.busy}>Simpan batas angka</button></div>
    </form>
  );
}

/** Mengatur alert yang tampil di Beranda dan lonceng: kondisi, angka batas, dan peran penerimanya. */
export default function PengaturanAlert() {
  const [d, setD] = useState<{ items: Aturan[]; angka: Angka } | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState<Aturan | 'baru' | null>(null);
  const muat = () => api<{ items: Aturan[]; angka: Angka }>('/alert/aturan').then((x) => { setD(x); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { muat(); }, []);
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); ui.toast(ok); await muat(); } catch (e) { ui.toast((e as Error).message, 'error'); } };
  if (!d) return error ? <p className="error" role="alert">{error}</p> : <Loading />;
  return (
    <section className="stack">
      <div className="toolbar"><p className="muted" style={{ margin: 0 }}>Alert tampil di daftar Perlu dikerjakan di Beranda dan di lonceng, lalu hilang sendiri setelah masalahnya beres.</p><button className="primary" onClick={() => setForm('baru')}>Tambah alert</button></div>
      {form && <Drawer isian onClose={() => setForm(null)}><FormAlert a={form === 'baru' ? null : form} onDone={(ok) => { setForm(null); if (ok) { ui.toast(ok); muat(); } }} /></Drawer>}
      <div className="panel scroll"><Potong rows={d.items}>{(isi, pager) => <><table data-kartu="Alert,Kapan tampil,Status">
        <thead><tr><th>Alert</th><th>Kapan tampil</th><th>Tampil untuk</th><th>Status</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>
          {d.items.length === 0 && <BarisKosong kolom={5} judul="Belum ada alert" tombol="Tambah alert" onClick={() => setForm('baru')} />}
          {isi.map((a) => (
            <tr key={a.id} className={a.aktif ? '' : 'dim'}>
              <td>{ALERT_JENIS[a.jenis]?.label ?? a.jenis}</td><td>{ALERT_JENIS[a.jenis]?.kalimat(a.batas, a.batas2) ?? '-'}</td><td>{a.peran.map((x) => ROLE_LABEL[x]).join(', ')}</td>
              <td><span className={`status ${a.aktif ? 'approved' : 'inactive'}`}>{a.aktif ? 'Aktif' : 'Nonaktif'}</span></td>
              <td><div className="actions">
                <Aksi ikon={Pencil} label="Ubah" onClick={() => setForm(a)} />
                <Aksi ikon={Power} label={a.aktif ? 'Nonaktifkan' : 'Aktifkan'} tanya={{ judul: `${a.aktif ? 'Nonaktifkan' : 'Aktifkan'} alert ini?`, isi: ALERT_JENIS[a.jenis]?.label }} onClick={() => run(() => api(`/alert/aturan/${a.id}`, { method: 'PATCH', body: JSON.stringify({ aktif: !a.aktif }) }), a.aktif ? 'Alert dinonaktifkan.' : 'Alert diaktifkan.')} />
                <Aksi ikon={Trash2} label="Hapus" bahaya tanya={{ judul: 'Hapus alert ini?', isi: 'Bila hanya ingin berhenti sementara, nonaktifkan saja.' }} onClick={() => run(() => api(`/alert/aturan/${a.id}`, { method: 'DELETE' }), 'Alert dihapus.')} />
              </div></td>
            </tr>
          ))}
        </tbody>
      </table>{pager}</>}</Potong></div>
      <BatasAngka awal={d.angka} />
    </section>
  );
}
