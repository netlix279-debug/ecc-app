import { JENJANG_SEKOLAH, KELAS_SEKOLAH, cariSekolah, jenjangKelas, type JenjangSekolah } from '@ecc/shared';
import { useRealtime } from '@ecc/ui';
import { Merge, Pencil, Plus, Power, PowerOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import Aksi from '../components/Aksi';
import Field from '../components/Field';
import { BarisKosong } from '../components/Kosong';
import { Drawer, ui } from '../components/Ui';
import { useForm } from '../form';
import { Pager, Potong, SearchBox, usePaged } from '../paging';

interface Row { id: string; nama: string; jenjang: JenjangSekolah; aktif: boolean; /** hanya untuk peran yang menerima rekap siswa */ siswa?: number }
interface Luar { nama: string; kelas: string | null }
interface Pilihan { id: string; nama: string; jenjang: JenjangSekolah }
type Isian = { id?: string; dari?: string; nama: string; jenjang: string };

/** Jenjang yang paling mungkin: dari awal namanya, lalu dari kelas siswanya. */
function tebakJenjang(l: Luar): string {
  const awal = JENJANG_SEKOLAH.find((j) => new RegExp(`^${j}(n|\\b)`, 'i').test(l.nama));
  return awal ?? jenjangKelas(l.kelas)?.[0] ?? '';
}

function FormSekolah({ awal, onTutup, onSelesai }: { awal: Isian; onTutup: () => void; onSelesai: () => void }) {
  const [f, setF] = useState(awal);
  const fm = useForm();
  const simpan = fm.submit(async () => {
    const isi = { nama: f.nama, jenjang: f.jenjang };
    if (f.id) await api(`/sekolah/${f.id}`, { method: 'PATCH', body: JSON.stringify(isi) });
    else await api('/sekolah', { method: 'POST', body: JSON.stringify({ ...isi, ...(f.dari ? { dari: f.dari } : {}) }) });
    ui.toast(f.id ? 'Sekolah diubah.' : `${f.nama} masuk ke daftar.`); onSelesai();
  });
  return (
    <Drawer isian onClose={onTutup}><form className="panel" onSubmit={simpan} noValidate>
      <h2>{f.id ? 'Ubah sekolah' : 'Tambah sekolah'}</h2>
      {(f.id || f.dari) && <p className="muted">Nama sekolah di data siswanya ikut berubah.</p>}
      <Field label="Nama sekolah *" name="nama" hint="Tulis lengkap, misalnya SMPN 53 Jakarta." error={fm.errors.nama}><input value={f.nama} onChange={(e) => setF({ ...f, nama: e.target.value })} required minLength={3} maxLength={120} /></Field>
      <Field label="Jenjang *" name="jenjang" hint="Menentukan sekolah ini muncul untuk kelas berapa." error={fm.errors.jenjang}><select value={f.jenjang} onChange={(e) => setF({ ...f, jenjang: e.target.value })} required><option value="">Pilih</option>{JENJANG_SEKOLAH.map((j) => <option key={j} value={j}>{j}</option>)}</select></Field>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Simpan</button><button type="button" onClick={onTutup}>Batal</button></div>
    </form></Drawer>
  );
}

function FormGabung({ dari, onTutup, onSelesai }: { dari: string; onTutup: () => void; onSelesai: () => void }) {
  const [semua, setSemua] = useState<Pilihan[] | null>(null);
  const [q, setQ] = useState('');
  const [ke, setKe] = useState('');
  const fm = useForm();
  useEffect(() => { api<{ items: Pilihan[] }>('/sekolah/pilihan').then((r) => setSemua(r.items.filter((s) => s.nama !== dari))).catch(fm.fail); }, [dari]);
  const cocok = cariSekolah(semua ?? [], q);
  const tujuan = cocok.find((s) => s.id === ke);
  const simpan = fm.submit(async () => {
    if (!tujuan) return;
    if (!(await ui.confirm({ title: `Gabungkan ke ${tujuan.nama}?`, message: `Semua siswa dengan sekolah “${dari}” menjadi ${tujuan.nama}. Penggabungan tidak bisa dibatalkan.`, confirmLabel: 'Gabungkan' }))) return;
    await api('/sekolah/gabung', { method: 'POST', body: JSON.stringify({ dari, ke }) });
    ui.toast('Nama sekolah digabungkan.'); onSelesai();
  });
  return (
    <Drawer isian onClose={onTutup}><form className="panel stack" onSubmit={simpan} noValidate>
      <h2 style={{ margin: 0 }}>Gabungkan “{dari}”</h2>
      <p className="muted" style={{ margin: 0 }}>Pilih nama yang benar. Dipakai bila keduanya sekolah yang sama.</p>
      <SearchBox value={q} onChange={(v) => { setQ(v); setKe(''); }} placeholder="Cari sekolah…" />
      <Field label="Gabungkan ke *" name="ke" error={fm.errors.ke}><select required value={tujuan ? ke : ''} onChange={(e) => setKe(e.target.value)}><option value="">{semua && !cocok.length ? 'Tidak ada yang cocok' : `Pilih sekolah${q ? ` (${cocok.length} cocok)` : ''}`}</option>{cocok.map((s) => <option key={s.id} value={s.id}>{s.nama}</option>)}</select></Field>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy || !semua}>Gabungkan</button><button type="button" onClick={onTutup}>Batal</button></div>
    </form></Drawer>
  );
}

/** Daftar sekolah di formulir pendaftaran, dan perapian nama yang diketik sendiri oleh pendaftar. */
export default function Sekolah() {
  const { allowed } = useAuth();
  const kelola = allowed('sekolah', 'update');
  const [jenjang, setJenjang] = useState('');
  const list = usePaged<Row>('/sekolah', { jenjang });
  const [luar, setLuar] = useState<Luar[]>([]);
  const [form, setForm] = useState<Isian | null>(null);
  const [gabung, setGabung] = useState<string | null>(null);
  const [error, setError] = useState('');
  const muatLuar = useCallback(() => { if (kelola) api<{ items: Luar[] }>('/sekolah/luar-daftar').then((r) => setLuar(r.items)).catch((e) => setError(e.message)); }, [kelola]);
  useEffect(muatLuar, [muatLuar]);
  useRealtime(['sekolah', 'registrasi', 'siswa', 'siswa-perubahan'], muatLuar);
  const selesai = () => { setForm(null); setGabung(null); list.reload(); muatLuar(); };
  const aktifkan = async (s: Row) => { setError(''); try { await api(`/sekolah/${s.id}`, { method: 'PATCH', body: JSON.stringify({ aktif: !s.aktif }) }); list.reload(); } catch (e) { setError((e as Error).message); } };
  const adaJumlah = list.items.some((s) => s.siswa !== undefined), kolom = 3 + (adaJumlah ? 1 : 0) + (kelola ? 1 : 0);
  return (
    <section className="stack">
      {(error || list.error) && <p className="error" role="alert">{error || list.error}</p>}
      {form && <FormSekolah awal={form} onTutup={() => setForm(null)} onSelesai={selesai} />}
      {gabung !== null && <FormGabung dari={gabung} onTutup={() => setGabung(null)} onSelesai={selesai} />}
      {luar.length > 0 && (
        <div className="panel scroll">
          <h2>Belum ada di daftar</h2>
          <p className="muted">Nama ini diketik sendiri oleh pendaftar. Gabungkan bila sekolahnya sudah ada, atau tambahkan ke daftar.</p>
          <Potong rows={luar}>{(isi, pager) => <><table data-kartu="Nama yang diketik,Kelas">
            <thead><tr><th>Nama yang diketik</th><th>Kelas</th><th className="kol-aksi">Aksi</th></tr></thead>
            <tbody>{isi.map((l) => (
              <tr key={l.nama}><td>{l.nama}</td><td>{l.kelas ?? '-'}</td><td><div className="actions">
                <Aksi ikon={Merge} label="Gabungkan" onClick={() => setGabung(l.nama)} />
                <Aksi ikon={Plus} label="Tambahkan ke daftar" onClick={() => setForm({ dari: l.nama, nama: l.nama, jenjang: tebakJenjang(l) })} />
              </div></td></tr>
            ))}</tbody>
          </table>{pager}</>}</Potong>
        </div>
      )}
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari sekolah…" />
        <div className="actions">
          <select aria-label="Jenjang" value={jenjang} onChange={(e) => setJenjang(e.target.value)}><option value="">Semua jenjang</option>{JENJANG_SEKOLAH.map((j) => <option key={j} value={j}>{j}</option>)}</select>
          {allowed('sekolah', 'create') && <button className="primary" onClick={() => setForm({ nama: '', jenjang })}>Tambah sekolah</button>}
        </div>
      </div>
      <div className="panel scroll"><table data-kartu="Sekolah,Jenjang,Status">
        <thead><tr><th>Sekolah</th><th>Jenjang</th>{adaJumlah && <th>Siswa aktif</th>}<th>Status</th>{kelola && <th className="kol-aksi">Aksi</th>}</tr></thead>
        <tbody>
          {list.data && list.items.length === 0 && (list.q || jenjang
            ? <BarisKosong kolom={kolom} judul="Tidak ada yang cocok" tombol="Hapus saringan" onClick={() => { list.setQ(''); setJenjang(''); }} />
            : <BarisKosong kolom={kolom} judul="Belum ada sekolah">Sekolah di daftar ini bisa dipilih saat mendaftar.</BarisKosong>)}
          {list.items.map((s) => (
            <tr key={s.id} className={s.aktif ? '' : 'dim'}>
              <td>{s.nama}</td><td title={KELAS_SEKOLAH.find((k) => k.jenjang.includes(s.jenjang))?.label}>{s.jenjang}</td>{adaJumlah && <td>{s.siswa}</td>}
              <td><span className={`status ${s.aktif ? 'approved' : 'inactive'}`}>{s.aktif ? 'Aktif' : 'Nonaktif'}</span></td>
              {kelola && <td><div className="actions">
                <Aksi ikon={Pencil} label="Ubah" onClick={() => setForm({ id: s.id, nama: s.nama, jenjang: s.jenjang })} />
                <Aksi ikon={Merge} label="Gabungkan" onClick={() => setGabung(s.nama)} />
                <Aksi ikon={s.aktif ? PowerOff : Power} label={s.aktif ? 'Nonaktifkan' : 'Aktifkan'} bahaya={s.aktif} tanya={{ judul: `${s.aktif ? 'Nonaktifkan' : 'Aktifkan kembali'} ${s.nama}?`, isi: s.aktif ? 'Sekolah ini tidak muncul lagi di formulir. Data siswanya tidak berubah.' : 'Sekolah ini muncul lagi di formulir.' }} onClick={() => aktifkan(s)} />
              </div></td>}
            </tr>
          ))}
        </tbody>
      </table><Pager data={list.data} onPage={list.setPage} /></div>
    </section>
  );
}
