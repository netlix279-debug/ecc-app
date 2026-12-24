import { Pencil, Trash2, UserPlus, Users } from 'lucide-react';
import Aksi from '../components/Aksi';
import { Drawer } from '../components/Ui';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { InputRupiah, tgl } from '@ecc/ui';
import { BarisKosong } from '../components/Kosong';
import Field from '../components/Field';
import { useForm } from '../form';
import { dariUrl, Pager, SearchBox, usePaged } from '../paging';
import { useLookups } from './Lookups';
import { JENIS_UJIAN_PROGRAM } from '@ecc/shared';
import { useAuth } from '../auth';
import { namaUjian } from '../menu';

interface U { id: string; nama: string; jenis: 'ujian' | 'tryout'; program_id: number; program: string; level_id: string | null; level: string | null; tanggal: string; biaya: number; aktif: boolean; peserta: number }
interface P { siswa_id: string; nama: string; no_induk: string; nilai: number | null; catatan: string | null }
const rp = (n: number) => (n ? 'Rp ' + n.toLocaleString('id-ID') : 'Gratis');

function Peserta({ u, canManage, canGrade, onChanged }: { u: U; canManage: boolean; canGrade: boolean; onChanged: () => void }) {
  const list = usePaged<P>(`/akademik/ujian/${u.id}/peserta`);
  const [pending, setPending] = useState<Record<string, number | null>>({});
  const [cari, setCari] = useState('');
  const [hasil, setHasil] = useState<{ id: string; nama: string; no_induk: string; program_aktif: string | null }[]>([]);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>, ok = '') => { setError(''); setMsg(''); try { await fn(); setMsg(ok); list.reload(); onChanged(); } catch (e) { setError((e as Error).message); } };
  const search = (q: string) => { setCari(q); if (q.trim().length < 2) return setHasil([]); api<{ items: typeof hasil }>(`/siswa?q=${encodeURIComponent(q)}&pageSize=6&status=active`).then((d) => setHasil(d.items)).catch(() => setHasil([])); };
  const n = Object.keys(pending).length;
  return (
    <div className="panel stack">
      <div className="toolbar"><h3 style={{ margin: 0 }}>Peserta: {u.nama}</h3></div>
      {(error || list.error) && <p className="error" role="alert">{error || list.error}</p>}{msg && <p className="notice" role="status">{msg}</p>}
      {canManage && (
        <div className="stack">
          <SearchBox value={cari} onChange={search} placeholder="Cari siswa untuk didaftarkan (min. 2 huruf)…" />
          {hasil.map((s) => (
            <div className="actions" key={s.id}><span>{s.nama} <span className="muted">{s.no_induk} · {s.program_aktif ?? 'tanpa program'}</span></span>
              <Aksi ikon={UserPlus} label="Daftarkan" tanya={{ judul: `Daftarkan ${s.nama}?`, isi: u.biaya ? `Tagihan ${rp(u.biaya)} dibuat otomatis untuk siswa ini.` : `Siswa menjadi peserta ${u.nama}.` }} onClick={() => run(async () => { await api(`/akademik/ujian/${u.id}/peserta`, { method: 'POST', body: JSON.stringify({ siswa_ids: [s.id] }) }); setHasil([]); setCari(''); }, `${s.nama} didaftarkan.`)} /></div>
          ))}
        </div>
      )}
      <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari peserta…" />
      <table>
        <thead><tr><th>No. induk</th><th>Nama</th><th>Hasil (0–100)</th>{canManage && <th className="kol-aksi">Aksi</th>}</tr></thead>
        <tbody>
          {list.items.length === 0 && <tr><td colSpan={4} className="muted">Belum ada peserta.</td></tr>}
          {list.items.map((p) => (
            <tr key={p.siswa_id}>
              <td>{p.no_induk}</td><td>{p.nama}</td>
              <td>{canGrade
                ? <input className="num" type="number" min={0} max={100} step="0.01" aria-label={`Hasil ${p.nama}`} value={p.siswa_id in pending ? (pending[p.siswa_id] ?? '') : (p.nilai ?? '')}
                    onChange={(e) => setPending({ ...pending, [p.siswa_id]: e.target.value === '' ? null : Number(e.target.value) })} />
                : (p.nilai ?? '-')}</td>
              {canManage && <td>{p.nilai === null && <div className="actions"><Aksi ikon={Trash2} label="Hapus" bahaya tanya={{ judul: 'Hapus peserta?', isi: `${p.nama ?? 'Peserta'} dikeluarkan dari ujian ini.` }} onClick={() => run(() => api(`/akademik/ujian/${u.id}/peserta/${p.siswa_id}`, { method: 'DELETE' }))} /></div>}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <Pager data={list.data} onPage={list.setPage} />
      {canGrade && <div className="sticky-save"><button className="primary" disabled={!n} onClick={() => run(async () => { await api(`/akademik/ujian/${u.id}/hasil`, { method: 'PUT', body: JSON.stringify({ rows: Object.entries(pending).map(([siswa_id, nilai]) => ({ siswa_id, nilai })) }) }); setPending({}); }, 'Hasil tersimpan.')}>Simpan hasil{n ? ` (${n})` : ''}</button></div>}
    </div>
  );
}

function Form({ u, nama, onDone }: { u: U | null; nama: string; onDone: () => void }) {
  const lk = useLookups();
  // jenisnya mengikuti program, jadi hanya program yang memakai ujian atau try out yang bisa dipilih
  const program = lk.programs.filter((p) => JENIS_UJIAN_PROGRAM[p.code!] || p.value === u?.program_id);
  const pilihProgram = (id: number) => setF((x) => ({ ...x, program_id: id, level_id: null, jenis: JENIS_UJIAN_PROGRAM[lk.programs.find((p) => p.value === id)?.code ?? ''] ?? x.jenis }));
  const satu = program.length === 1 && !u ? Number(program[0]!.value) : 0;
  const fm = useForm();
  const [f, setF] = useState<Record<string, any>>(u ? { nama: u.nama, jenis: u.jenis, program_id: u.program_id, level_id: u.level_id, tanggal: u.tanggal, biaya: u.biaya, aktif: u.aktif } : { jenis: 'ujian', biaya: 0, aktif: true, level_id: null });
  useEffect(() => { if (satu) pilihProgram(satu); }, [satu]);
  const submit = fm.submit(async () => {
    await api(u ? `/akademik/ujian/${u.id}` : '/akademik/ujian', { method: u ? 'PATCH' : 'POST', body: JSON.stringify(f) });
    onDone();
  });
  return (
    <form className="panel" onSubmit={submit} noValidate>
      <h2>{u ? 'Ubah' : 'Tambah'} {nama.toLowerCase()}</h2>
      <Field label="Nama *" name="nama" error={fm.errors.nama}><input required minLength={3} maxLength={150} value={f.nama ?? ''} onChange={(e) => setF({ ...f, nama: e.target.value })} /></Field>
      <Field label="Program *" name="program_id" hint={nama.includes('&') ? 'Bahasa Inggris memakai ujian, Bimbel memakai try out' : undefined} error={fm.errors.program_id ?? fm.errors.jenis}><select required value={f.program_id ?? ''} onChange={(e) => pilihProgram(Number(e.target.value))}><option value="">Pilih program</option>{program.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></Field>
      <Field label="Level" name="level_id" hint="Kosong = semua level" error={fm.errors.level_id}><select value={f.level_id ?? ''} onChange={(e) => setF({ ...f, level_id: e.target.value || null })}><option value="">Semua level</option>{lk.levels.filter((l) => l.group === f.program_id).map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></Field>
      <Field label="Tanggal *" name="tanggal" error={fm.errors.tanggal}><input type="date" required value={f.tanggal ?? ''} onChange={(e) => setF({ ...f, tanggal: e.target.value })} /></Field>
      <Field label="Biaya (Rp)" name="biaya" error={fm.errors.biaya}><InputRupiah value={f.biaya} onChange={(v) => setF({ ...f, biaya: Number(v) })} /></Field>
      <label className="check" style={{ marginBottom: 14 }}><input type="checkbox" checked={f.aktif} onChange={(e) => setF({ ...f, aktif: e.target.checked })} />Aktif (terlihat siswa)</label>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>Simpan</button><button type="button" onClick={onDone}>Batal</button></div>
    </form>
  );
}

export default function Ujian() {
  const auth = useAuth();
  const nama = namaUjian(auth), kecil = nama.toLowerCase();
  const lk = useLookups();
  const programs = lk.programs.filter((p) => JENIS_UJIAN_PROGRAM[p.code!]);
  const [program, setProgram] = useState('');
  const list = usePaged<U, { canWrite: boolean; canPeserta: boolean; canHasil: boolean }>('/akademik/ujian', program ? { program_id: program } : {}, dariUrl('q'));
  const [open, setOpen] = useState<U | null>(null);
  const [form, setForm] = useState<U | 'new' | null>(null);
  const canWrite = list.data?.canWrite ?? false;
  const canGrade = list.data?.canHasil ?? false;
  return (
    <section className="stack">
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder={`Cari ${kecil}…`} />
        <div className="actions">
          {nama.includes('&') && <select aria-label="Program" value={program} onChange={(e) => setProgram(e.target.value)}><option value="">Semua program</option>{programs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>}
          {canWrite && !form && <button className="primary" onClick={() => setForm('new')}>Tambah {kecil}</button>}
        </div>
      </div>
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {form && <Drawer isian onClose={() => setForm(null)}><Form nama={nama} u={form === 'new' ? null : form} onDone={() => { setForm(null); list.reload(); }} /></Drawer>}
      {open && <Drawer isian={canGrade} onClose={() => setOpen(null)}><Peserta key={open.id} u={open} canManage={canWrite} canGrade={canGrade} onChanged={list.reload} /></Drawer>}
      <div className="panel scroll"><table data-kartu="Nama,Tanggal,Status">
        <thead><tr><th>Nama</th><th>Jenis</th><th>Program</th><th>Tanggal</th><th>Biaya</th><th>Peserta</th><th>Status</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>
          {list.data && list.items.length === 0 && <BarisKosong kolom={8} judul={list.q ? 'Tidak ada yang cocok' : `Belum ada ${kecil}`} {...(canWrite && !list.q ? { tombol: `Tambah ${kecil}`, onClick: () => setForm('new') } : {})}>{!list.q && 'Yang aktif bisa dilihat dan diikuti siswa dari akunnya.'}</BarisKosong>}
          {list.items.map((u) => (
            <tr key={u.id} className={u.aktif ? '' : 'dim'}>
              <td>{u.nama}</td><td>{u.jenis === 'tryout' ? 'Try out' : 'Ujian'}</td><td>{u.program}{u.level ? ` - ${u.level}` : ''}</td><td>{tgl(u.tanggal)}</td><td>{rp(u.biaya)}</td><td>{u.peserta}</td>
              <td><span className={`status ${u.aktif ? 'approved' : 'inactive'}`}>{u.aktif ? 'Aktif' : 'Nonaktif'}</span></td>
              <td><div className="actions">{list.data?.canPeserta && <Aksi ikon={Users} label="Peserta & hasil" onClick={() => setOpen(u)} />}{canWrite && <Aksi ikon={Pencil} label="Ubah" tanya={{ judul: `Ubah ${u.jenis === 'tryout' ? 'try out' : 'ujian'}?`, isi: <strong>{u.nama}, {tgl(u.tanggal)}</strong>, tombol: 'Ya, ubah' }} onClick={() => setForm(u)} />}</div></td>
            </tr>
          ))}
        </tbody>
      </table><Pager data={list.data} onPage={list.setPage} /></div>
    </section>
  );
}
