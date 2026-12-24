import { HandCoins, Pencil, Trash2, UserPlus, Users } from 'lucide-react';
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

interface U { id: string; nama: string; jenis: 'ujian' | 'tryout'; program_id: number; program: string; level_id: string | null; level: string | null; tanggal: string; jam_mulai: string | null; jam_selesai: string | null; ruang_id: string | null; ruang: string | null; biaya: number; aktif: boolean; peserta: number }
interface P { siswa_id: string; nama: string; no_induk: string; nilai: number | null; catatan: string | null; biaya?: { kotor: number; diskon: number; alasan: string | null; jumlah: number; dibayar: number } | null }
const rp = (n: number) => (n ? 'Rp ' + n.toLocaleString('id-ID') : 'Gratis');
const pukul = (u: Pick<U, 'jam_mulai' | 'jam_selesai'>) => (u.jam_mulai ? `${u.jam_mulai.replace(':', '.')}-${u.jam_selesai!.replace(':', '.')}` : '');

/** Biaya satu siswa: penuh, diskon, atau gratis. Diskon dan gratis perlu alasan, yang hanya terlihat oleh staf. */
function BiayaPeserta({ judul, biaya, awal, tombol, onSimpan, onBatal }: { judul: string; biaya: number; awal?: P['biaya']; tombol: string; onSimpan: (k: { gratis: boolean; diskon: number; alasan: string } | null) => Promise<unknown>; onBatal: () => void }) {
  const fm = useForm();
  const [cara, setCara] = useState<'penuh' | 'diskon' | 'gratis'>(!awal?.diskon ? 'penuh' : awal.jumlah === 0 ? 'gratis' : 'diskon');
  const [diskon, setDiskon] = useState<string | number>(awal?.diskon && awal.jumlah > 0 ? awal.diskon : '');
  const [alasan, setAlasan] = useState(awal?.alasan ?? '');
  const potong = cara === 'gratis' ? biaya : cara === 'diskon' ? Number(diskon || 0) : 0;
  return (
    <form className="panel stack" noValidate onSubmit={fm.submit(() => onSimpan(cara === 'penuh' ? null : { gratis: cara === 'gratis', diskon: cara === 'diskon' ? Number(diskon || 0) : 0, alasan }))}>
      <h4 style={{ margin: 0 }}>{judul}</h4>
      <fieldset className="pilihan"><legend>Biaya</legend>
        {([['penuh', `Penuh, ${rp(biaya)}`], ['diskon', 'Diskon'], ['gratis', 'Gratis']] as const).map(([k, l]) => <label key={k} className="check"><input type="radio" name="cara" checked={cara === k} onChange={() => { fm.clear(); setCara(k); }} />{l}</label>)}
      </fieldset>
      {cara === 'diskon' && <Field label="Potongan (Rp) *" name="diskon" error={fm.errors.diskon}><InputRupiah required min={1} value={diskon} onChange={setDiskon} /></Field>}
      {cara !== 'penuh' && <Field label="Alasan *" name="alasan" hint="Hanya terlihat oleh staf, tidak oleh siswa" error={fm.errors.alasan}><input required maxLength={300} value={alasan} onChange={(e) => setAlasan(e.target.value)} /></Field>}
      <p className="muted" style={{ margin: 0 }}>Siswa membayar <strong>{rp(Math.max(0, biaya - potong))}</strong>.</p>
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>{tombol}</button><button type="button" onClick={onBatal}>Batal</button></div>
    </form>
  );
}

function Peserta({ u, canManage, canGrade, onChanged }: { u: U; canManage: boolean; canGrade: boolean; onChanged: () => void }) {
  const list = usePaged<P, { lihatBiaya: boolean; canKeringanan: boolean }>(`/akademik/ujian/${u.id}/peserta`);
  const [pending, setPending] = useState<Record<string, number | null>>({});
  const [cari, setCari] = useState('');
  const [hasil, setHasil] = useState<{ id: string; nama: string; no_induk: string; program_aktif: string | null }[]>([]);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>, ok = '') => { setError(''); setMsg(''); try { await fn(); setMsg(ok); list.reload(); onChanged(); } catch (e) { setError((e as Error).message); } };
  const search = (q: string) => { setCari(q); if (q.trim().length < 2) return setHasil([]); api<{ items: typeof hasil }>(`/siswa?q=${encodeURIComponent(q)}&pageSize=6&status=active`).then((d) => setHasil(d.items)).catch(() => setHasil([])); };
  const n = Object.keys(pending).length;
  const lihatBiaya = !!list.data?.lihatBiaya && (u.biaya > 0 || list.items.some((p) => p.biaya));
  const bolehRingan = !!list.data?.canKeringanan && u.biaya > 0;
  const [daftar, setDaftar] = useState<{ id: string; nama: string } | null>(null);
  const [atur, setAtur] = useState<P | null>(null);
  const kirimDaftar = async (s: { id: string; nama: string }, keringanan?: object) => {
    await api(`/akademik/ujian/${u.id}/peserta`, { method: 'POST', body: JSON.stringify({ siswa_ids: [s.id], keringanan }) });
    setHasil([]); setCari(''); setDaftar(null); setError(''); setMsg(`${s.nama} didaftarkan.`); list.reload(); onChanged();
  };
  return (
    <div className="panel stack">
      <div className="toolbar"><h3 style={{ margin: 0 }}>Peserta: {u.nama}</h3></div>
      {(error || list.error) && <p className="error" role="alert">{error || list.error}</p>}{msg && <p className="notice" role="status">{msg}</p>}
      {canManage && (
        <div className="stack">
          <SearchBox value={cari} onChange={search} placeholder="Cari siswa untuk didaftarkan (min. 2 huruf)…" />
          {hasil.map((s) => (
            <div className="actions" key={s.id}><span>{s.nama} <span className="muted">{s.no_induk} · {s.program_aktif ?? 'tanpa program'}</span></span>
              {bolehRingan ? <Aksi ikon={UserPlus} label="Daftarkan" onClick={() => { setAtur(null); setDaftar(s); }} /> : <Aksi ikon={UserPlus} label="Daftarkan" tanya={{ judul: `Daftarkan ${s.nama}?`, isi: u.biaya ? `Tagihan ${rp(u.biaya)} dibuat otomatis untuk siswa ini.` : `Siswa menjadi peserta ${u.nama}.` }} onClick={() => run(() => kirimDaftar(s), `${s.nama} didaftarkan.`)} />}</div>
          ))}
          {daftar && <BiayaPeserta key={daftar.id} judul={`Daftarkan ${daftar.nama}`} biaya={u.biaya} tombol="Daftarkan" onBatal={() => setDaftar(null)} onSimpan={(k) => kirimDaftar(daftar, k ?? undefined)} />}
        </div>
      )}
      {atur && <BiayaPeserta key={atur.siswa_id} judul={`Biaya ${atur.nama}`} biaya={atur.biaya?.kotor ?? u.biaya} awal={atur.biaya} tombol="Simpan biaya" onBatal={() => setAtur(null)}
        onSimpan={async (k) => { await api(`/akademik/ujian/${u.id}/peserta/${atur.siswa_id}/biaya`, { method: 'PUT', body: JSON.stringify(k ?? { diskon: 0 }) }); setAtur(null); setMsg('Biaya disimpan.'); setError(''); list.reload(); }} />}
      <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari peserta…" />
      <table>
        <thead><tr><th>No. induk</th><th>Nama</th>{lihatBiaya && <th>Biaya</th>}<th>Hasil (0–100)</th>{canManage && <th className="kol-aksi">Aksi</th>}</tr></thead>
        <tbody>
          {list.items.length === 0 && <tr><td colSpan={5} className="muted">Belum ada peserta.</td></tr>}
          {list.items.map((p) => (
            <tr key={p.siswa_id}>
              <td>{p.no_induk}</td><td>{p.nama}</td>
              {lihatBiaya && <td title={p.biaya?.alasan ?? undefined}>{!p.biaya ? '-' : <>{rp(p.biaya.jumlah)}{p.biaya.diskon > 0 && p.biaya.jumlah > 0 && <small className="muted"> (diskon {rp(p.biaya.diskon)})</small>}{p.biaya.jumlah > 0 && p.biaya.dibayar >= p.biaya.jumlah && <small className="muted"> lunas</small>}</>}</td>}
              <td>{canGrade
                ? <input className="num" type="number" min={0} max={100} step="0.01" aria-label={`Hasil ${p.nama}`} value={p.siswa_id in pending ? (pending[p.siswa_id] ?? '') : (p.nilai ?? '')}
                    onChange={(e) => setPending({ ...pending, [p.siswa_id]: e.target.value === '' ? null : Number(e.target.value) })} />
                : (p.nilai ?? '-')}</td>
              {canManage && <td><div className="actions">{(bolehRingan || (!!list.data?.canKeringanan && !!p.biaya)) && <Aksi ikon={HandCoins} label="Atur biaya" onClick={() => { setDaftar(null); setAtur(p); }} />}{p.nilai === null && <Aksi ikon={Trash2} label="Hapus" bahaya tanya={{ judul: 'Hapus peserta?', isi: `${p.nama ?? 'Peserta'} dikeluarkan dari ujian ini.` }} onClick={() => run(() => api(`/akademik/ujian/${u.id}/peserta/${p.siswa_id}`, { method: 'DELETE' }))} />}</div></td>}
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
  const [f, setF] = useState<Record<string, any>>(u ? { nama: u.nama, jenis: u.jenis, program_id: u.program_id, level_id: u.level_id, tanggal: u.tanggal, jam_mulai: u.jam_mulai, jam_selesai: u.jam_selesai, ruang_id: u.ruang_id, biaya: u.biaya, aktif: u.aktif } : { jenis: 'ujian', biaya: 0, jam_mulai: null, jam_selesai: null, ruang_id: null, aktif: true, level_id: null });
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
      <div className="grid2">
        <Field label={`Jam mulai${u ? '' : ' *'}`} name="jam_mulai" error={fm.errors.jam_mulai}><input type="time" required={!u} value={f.jam_mulai ?? ''} onChange={(e) => setF({ ...f, jam_mulai: e.target.value || null })} /></Field>
        <Field label={`Jam selesai${u ? '' : ' *'}`} name="jam_selesai" error={fm.errors.jam_selesai}><input type="time" required={!u} value={f.jam_selesai ?? ''} onChange={(e) => setF({ ...f, jam_selesai: e.target.value || null })} /></Field>
      </div>
      <Field label="Ruang" name="ruang_id" hint="Boleh dikosongkan bila belum ditentukan" error={fm.errors.ruang_id}><select value={f.ruang_id ?? ''} onChange={(e) => setF({ ...f, ruang_id: e.target.value || null })}><option value="">Belum ditentukan</option>{lk.ruang.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select></Field>
      <Field label="Biaya (Rp)" name="biaya" hint="Isi 0 bila gratis untuk semua. Gratis atau diskon per siswa diatur di daftar peserta." error={fm.errors.biaya}><InputRupiah value={f.biaya} onChange={(v) => setF({ ...f, biaya: Number(v) })} /></Field>
      <label className="check" style={{ marginBottom: 14 }}><input type="checkbox" checked={f.aktif} onChange={(e) => setF({ ...f, aktif: e.target.checked })} />Aktif (terlihat siswa, juga di kalender)</label>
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
        <thead><tr><th>Nama</th><th>Jenis</th><th>Program</th><th>Tanggal</th><th>Jam dan ruang</th><th>Biaya</th><th>Peserta</th><th>Status</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>
          {list.data && list.items.length === 0 && <BarisKosong kolom={9} judul={list.q ? 'Tidak ada yang cocok' : `Belum ada ${kecil}`} {...(canWrite && !list.q ? { tombol: `Tambah ${kecil}`, onClick: () => setForm('new') } : {})}>{!list.q && 'Yang aktif bisa dilihat dan diikuti siswa dari akunnya.'}</BarisKosong>}
          {list.items.map((u) => (
            <tr key={u.id} className={u.aktif ? '' : 'dim'}>
              <td>{u.nama}</td><td>{u.jenis === 'tryout' ? 'Try out' : 'Ujian'}</td><td>{u.program}{u.level ? ` - ${u.level}` : ''}</td><td>{tgl(u.tanggal)}</td><td>{pukul(u) || '-'}{u.ruang && <><br /><small className="muted">Ruang {u.ruang}</small></>}</td><td>{rp(u.biaya)}</td><td>{u.peserta}</td>
              <td><span className={`status ${u.aktif ? 'approved' : 'inactive'}`}>{u.aktif ? 'Aktif' : 'Nonaktif'}</span></td>
              <td><div className="actions">{list.data?.canPeserta && <Aksi ikon={Users} label="Peserta & hasil" onClick={() => setOpen(u)} />}{canWrite && <Aksi ikon={Pencil} label="Ubah" tanya={{ judul: `Ubah ${u.jenis === 'tryout' ? 'try out' : 'ujian'}?`, isi: <strong>{u.nama}, {tgl(u.tanggal)}</strong>, tombol: 'Ya, ubah' }} onClick={() => setForm(u)} />}</div></td>
            </tr>
          ))}
        </tbody>
      </table><Pager data={list.data} onPage={list.setPage} /></div>
    </section>
  );
}
