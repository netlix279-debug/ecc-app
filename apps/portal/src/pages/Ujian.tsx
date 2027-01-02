import { konfirmasiUang } from '../components/konfirmasiUang';
import { ClipboardPen, HandCoins, Pencil, Trash2, UserPlus, Users } from 'lucide-react';
import Aksi from '../components/Aksi';
import { Drawer, kirimDenganPeringatan, ui } from '../components/Ui';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { hariIniWib, InputRupiah, tgl } from '@ecc/ui';
import { BarisKosong } from '../components/Kosong';
import Field from '../components/Field';
import { useForm } from '../form';
import { dariUrl, Pager, SearchBox, usePaged } from '../paging';
import { useLookups } from './Lookups';
import { JENIS_UJIAN_PROGRAM, TUGAS_UJIAN, type TugasUjian } from '@ecc/shared';
import PetugasUjian, { type Petugas } from '../components/PetugasUjian';
import { useAuth } from '../auth';
import { namaUjian } from '../menu';

interface U { id: string; nama: string; jenis: 'ujian' | 'tryout'; program_id: number; program: string; level_id: string | null; level: string | null; tanggal: string; jam_mulai: string | null; jam_selesai: string | null; ruang_id: string | null; ruang: string | null; biaya: number; aktif: boolean; peserta: number; jadwal_ids: string[]; kelas: string | null; tugas_saya: TugasUjian[] }
interface Kelas { kunci: string; jadwal_ids: string[]; hari: number[]; guru: string; jam_mulai: string; jam_selesai: string; siswa: number }
interface Calon { id: string; nama: string; no_induk: string; level: string }
interface P { siswa_id: string; nama: string; no_induk: string; nilai: number | null; catatan: string | null; penguji_id?: string | null; biaya?: { kotor: number; diskon: number; alasan: string | null; jumlah: number; dibayar: number } | null }
/** Lunas karena dibayar: biayanya terkunci. Yang digratiskan (Rp 0) tetap bisa diubah. */
const lunasDibayar = (b: P['biaya']) => !!b && b.dibayar > 0 && b.dibayar >= b.jumlah;
const rp = (n: number) => (n ? 'Rp ' + n.toLocaleString('id-ID') : 'Gratis');
const HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const pukul = (u: Pick<U, 'jam_mulai' | 'jam_selesai'>) => (u.jam_mulai ? `${u.jam_mulai.replace(':', '.')}-${u.jam_selesai!.replace(':', '.')}` : '');

/** Biaya satu siswa: penuh, diskon, atau gratis. Diskon dan gratis perlu alasan, yang hanya terlihat oleh staf. */
function BiayaPeserta({ judul, biaya, awal, tombol, onSimpan, onBatal }: { judul: string; biaya: number; awal?: P['biaya']; tombol: string; onSimpan: (k: { gratis: boolean; diskon: number; alasan: string } | null) => Promise<unknown>; onBatal: () => void }) {
  const fm = useForm();
  const [cara, setCara] = useState<'penuh' | 'diskon' | 'gratis'>(!awal?.diskon ? 'penuh' : awal.jumlah === 0 ? 'gratis' : 'diskon');
  const [diskon, setDiskon] = useState<string | number>(awal?.diskon && awal.jumlah > 0 ? awal.diskon : '');
  const [alasan, setAlasan] = useState(awal?.alasan ?? '');
  const potong = cara === 'gratis' ? biaya : cara === 'diskon' ? Number(diskon || 0) : 0;
  return (
    <form className="panel stack" noValidate onSubmit={fm.submit(async () => {
      if (await konfirmasiUang({ title: `${judul}?`, baris: [['Biaya ujian', rp(biaya)], potong > 0 && ['Diskon', `-${rp(potong)}`], ['Total tagihan', rp(Math.max(0, biaya - potong)), true]], catatan: 'Belum ada uang yang dicatat.', confirmLabel: tombol })) await onSimpan(cara === 'penuh' ? null : { gratis: cara === 'gratis', diskon: cara === 'diskon' ? Number(diskon || 0) : 0, alasan });
    })}>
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

function Peserta({ u, canManage, onChanged }: { u: U; canManage: boolean; onChanged: () => void }) {
  const list = usePaged<P, { lihatBiaya: boolean; canKeringanan: boolean; canHasil: boolean }>(`/akademik/ujian/${u.id}/peserta`);
  const belum = u.tanggal > hariIniWib();
  const canGrade = (list.data?.canHasil ?? false) && !belum;
  // dipilih hanya bila pengujinya lebih dari satu; bila satu, portal sudah tahu
  const [penguji, setPenguji] = useState<Petugas[]>([]);
  useEffect(() => { if (canManage) api<{ items: Petugas[] }>(`/akademik/ujian/${u.id}/petugas`).then((d) => setPenguji(d.items.filter((x) => x.tugas === 'penguji'))).catch(() => {}); }, [u.id, canManage]);
  const pilihPenguji = penguji.length > 1;
  const [pending, setPending] = useState<Record<string, number | null>>({});
  const [cari, setCari] = useState('');
  const [calon, setCalon] = useState<Calon[]>([]);
  const muatCalon = () => { if (canManage) api<{ items: Calon[] }>(`/akademik/ujian/${u.id}/calon`).then((d) => setCalon(d.items)).catch(() => {}); };
  useEffect(muatCalon, [u.id, canManage]);
  const kata = cari.trim().toLowerCase();
  const cocok = kata ? calon.filter((s) => s.nama.toLowerCase().includes(kata) || s.no_induk.toLowerCase().includes(kata)).slice(0, 8) : [];
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>, ok = '') => { setError(''); setMsg(''); try { await fn(); setMsg(ok); list.reload(); muatCalon(); onChanged(); } catch (e) { setError((e as Error).message); } };
  const simpanHasil = async () => {
    const rows = Object.entries(pending).map(([siswa_id, nilai]) => ({ siswa_id, nilai }));
    let jadi = false;
    try { jadi = await kirimDenganPeringatan('tetap', { title: 'Honornya sudah masuk slip gaji', confirmLabel: 'Tetap kosongkan' }, (tetap) => api(`/akademik/ujian/${u.id}/hasil`, { method: 'PUT', body: JSON.stringify({ rows, ...(tetap && { tetap }) }) })); }
    catch (e) { setMsg(''); setError((e as Error).message); }
    if (jadi) run(async () => setPending({}), 'Hasil tersimpan.');
  };
  const n = Object.keys(pending).length;
  const lihatBiaya = !!list.data?.lihatBiaya && (u.biaya > 0 || list.items.some((p) => p.biaya));
  const bolehRingan = !!list.data?.canKeringanan && u.biaya > 0;
  const [daftar, setDaftar] = useState<{ id: string; nama: string } | null>(null);
  const [atur, setAtur] = useState<P | null>(null);
  const kirimDaftar = async (s: { id: string; nama: string }, keringanan?: object) => {
    await api(`/akademik/ujian/${u.id}/peserta`, { method: 'POST', body: JSON.stringify({ siswa_ids: [s.id], keringanan }) });
    setCari(''); setDaftar(null); setError(''); setMsg(`${s.nama} didaftarkan.`); list.reload(); muatCalon(); onChanged();
  };
  const daftarkanSemua = async () => {
    if (await konfirmasiUang({ title: 'Daftarkan semua siswa?', untuk: u.nama, baris: [['Peserta baru', `${calon.length} siswa${u.kelas ? ' di kelas yang dipilih' : ''}`], ['Biaya per siswa', u.biaya ? rp(u.biaya) : 'Gratis'], u.biaya > 0 && ['Total tagihan', rp(u.biaya * calon.length), true]], catatan: u.biaya > 0 && 'Tagihannya dibuat untuk setiap siswa.', confirmLabel: `Daftarkan ${calon.length} siswa` }))
      run(() => api(`/akademik/ujian/${u.id}/peserta`, { method: 'POST', body: JSON.stringify({ siswa_ids: calon.map((s) => s.id) }) }), `${calon.length} siswa didaftarkan.`);
  };
  return (
    <div className="panel stack">
      <div className="toolbar"><h3 style={{ margin: 0 }}>Peserta: {u.nama}</h3></div>
      <p className="muted" style={{ margin: 0 }}>{u.program}, {u.level ?? 'semua level'}{u.level && `, ${u.kelas ? `kelas ${u.kelas.replace(/:/g, '.')}` : 'semua kelas'}`}.</p>
      {(error || list.error) && <p className="error" role="alert">{error || list.error}</p>}{msg && <p className="notice" role="status">{msg}</p>}
      {canManage && (
        <div className="stack">
          {calon.length === 0 ? <p className="muted" style={{ margin: 0 }}>Semua siswa di {u.kelas ? 'kelas yang dipilih' : u.level ? 'level ini' : 'program ini'} sudah terdaftar.</p> : <div className="toolbar">
            <SearchBox value={cari} onChange={setCari} placeholder="Cari siswa yang belum terdaftar…" />
            <button onClick={daftarkanSemua}><UserPlus size={16} aria-hidden /> Daftarkan semua ({calon.length})</button>
          </div>}
          {kata && calon.length > 0 && cocok.length === 0 && <p className="muted" style={{ margin: 0 }}>Tidak ada siswa yang cocok di {u.kelas ? 'kelas' : 'level'} yang diujikan.</p>}
          {cocok.map((s) => (
            <div className="actions" key={s.id}><span>{s.nama} <span className="muted">{s.no_induk}, {s.level}</span></span>
              {bolehRingan ? <Aksi ikon={UserPlus} label="Daftarkan" onClick={() => { setAtur(null); setDaftar(s); }} /> : <Aksi ikon={UserPlus} label="Daftarkan" tanya={{ judul: `Daftarkan ${s.nama}?`, isi: u.biaya ? `Tagihan ${rp(u.biaya)} dibuat otomatis untuk siswa ini.` : `Siswa menjadi peserta ${u.nama}.` }} onClick={() => run(() => kirimDaftar(s), `${s.nama} didaftarkan.`)} />}</div>
          ))}
          {daftar && <BiayaPeserta key={daftar.id} judul={`Daftarkan ${daftar.nama}`} biaya={u.biaya} tombol="Daftarkan" onBatal={() => setDaftar(null)} onSimpan={(k) => kirimDaftar(daftar, k ?? undefined)} />}
        </div>
      )}
      {atur && <BiayaPeserta key={atur.siswa_id} judul={`Biaya ${atur.nama}`} biaya={atur.biaya?.kotor ?? u.biaya} awal={atur.biaya} tombol="Simpan biaya" onBatal={() => setAtur(null)}
        onSimpan={async (k) => { await api(`/akademik/ujian/${u.id}/peserta/${atur.siswa_id}/biaya`, { method: 'PUT', body: JSON.stringify(k ?? { diskon: 0 }) }); setAtur(null); setMsg('Biaya disimpan.'); setError(''); list.reload(); }} />}
      {belum && list.data?.canHasil && <p className="muted" style={{ margin: 0 }}>Hasil bisa diisi mulai {tgl(u.tanggal)}.</p>}
      <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari peserta…" />
      <table>
        <thead><tr><th>No. induk</th><th>Nama</th>{lihatBiaya && <th>Biaya</th>}<th>Hasil (0–100)</th>{pilihPenguji && <th>Penguji</th>}{canManage && <th className="kol-aksi">Aksi</th>}</tr></thead>
        <tbody>
          {list.items.length === 0 && <tr><td colSpan={6} className="muted">Belum ada peserta.</td></tr>}
          {list.items.map((p) => (
            <tr key={p.siswa_id}>
              <td>{p.no_induk}</td><td>{p.nama}</td>
              {lihatBiaya && <td title={p.biaya?.alasan ?? undefined}>{!p.biaya ? '-' : <>{rp(p.biaya.jumlah)}{p.biaya.diskon > 0 && p.biaya.jumlah > 0 && <small className="muted"> (diskon {rp(p.biaya.diskon)})</small>}{p.biaya.jumlah > 0 && p.biaya.dibayar >= p.biaya.jumlah && <small className="muted"> lunas</small>}</>}</td>}
              <td>{canGrade
                ? <input className="num" type="number" min={0} max={100} step="0.01" aria-label={`Hasil ${p.nama}`} value={p.siswa_id in pending ? (pending[p.siswa_id] ?? '') : (p.nilai ?? '')}
                    onChange={(e) => setPending({ ...pending, [p.siswa_id]: e.target.value === '' ? null : Number(e.target.value) })} />
                : (p.nilai ?? '-')}</td>
              {pilihPenguji && <td>{p.nilai === null ? <span className="muted">-</span> : <select aria-label={`Penguji ${p.nama}`} value={p.penguji_id ?? ''} onChange={(e) => { const id = e.target.value; if (id) run(() => api(`/akademik/ujian/${u.id}/peserta/${p.siswa_id}/penguji`, { method: 'PUT', body: JSON.stringify({ petugas_id: id }) }), `Penguji ${p.nama} disimpan.`); }}><option value="" disabled>Pilih penguji</option>{penguji.map((x) => <option key={x.id} value={x.id}>{x.nama}</option>)}</select>}</td>}
              {canManage && <td><div className="actions">{(bolehRingan || (!!list.data?.canKeringanan && !!p.biaya)) && !lunasDibayar(p.biaya) && <Aksi ikon={HandCoins} label="Atur biaya" onClick={() => { setDaftar(null); setAtur(p); }} />}{p.nilai === null && <Aksi ikon={Trash2} label="Hapus" bahaya tanya={{ judul: 'Hapus peserta?', isi: `${p.nama ?? 'Peserta'} dikeluarkan dari ujian ini.` }} onClick={() => run(() => api(`/akademik/ujian/${u.id}/peserta/${p.siswa_id}`, { method: 'DELETE' }))} />}</div></td>}
            </tr>
          ))}
        </tbody>
      </table>
      <Pager data={list.data} onPage={list.setPage} />
      {canGrade && <div className="sticky-save"><button className="primary" disabled={!n} onClick={() => simpanHasil()}>Simpan hasil{n ? ` (${n})` : ''}</button></div>}
    </div>
  );
}

function Form({ u, nama, onDone }: { u: U | null; nama: string; onDone: () => void }) {
  const lk = useLookups();
  // jenisnya mengikuti program, jadi hanya program yang memakai ujian atau try out yang bisa dipilih
  const program = lk.programs.filter((p) => JENIS_UJIAN_PROGRAM[p.code!] || p.value === u?.program_id);
  const pilihProgram = (id: number) => setF((x) => ({ ...x, program_id: id, level_id: null, jadwal_ids: [], jenis: JENIS_UJIAN_PROGRAM[lk.programs.find((p) => p.value === id)?.code ?? ''] ?? x.jenis }));
  const satu = program.length === 1 && !u ? Number(program[0]!.value) : 0;
  const fm = useForm();
  const [f, setF] = useState<Record<string, any>>(u ? { nama: u.nama, jenis: u.jenis, program_id: u.program_id, level_id: u.level_id, tanggal: u.tanggal, jam_mulai: u.jam_mulai, jam_selesai: u.jam_selesai, ruang_id: u.ruang_id, biaya: u.biaya, aktif: u.aktif, jadwal_ids: u.jadwal_ids } : { jenis: 'ujian', biaya: 0, jam_mulai: null, jam_selesai: null, ruang_id: null, aktif: true, level_id: null, jadwal_ids: [] });
  const [kelas, setKelas] = useState<Kelas[] | null>(null);
  useEffect(() => {
    setKelas(null);
    if (!f.level_id) return;
    let live = true;
    api<{ items: Kelas[] }>(`/akademik/ujian-kelas?level_id=${f.level_id}${u ? `&ujian_id=${u.id}` : ''}`).then((d) => { if (live) setKelas(d.items); }).catch(fm.fail);
    return () => { live = false; };
  }, [f.level_id]);
  // biaya dari menu Tarif, dan tetap bisa diubah
  useEffect(() => {
    if (u || !f.program_id) return;
    let live = true;
    api<{ items: { program_id: number; level_id: string | null; tipe: string; harga: number }[] }>('/keuangan/tarif').then((d) => {
      const t = d.items.filter((x) => x.tipe === 'ujian' && x.program_id === f.program_id);
      const kena = t.find((x) => x.level_id === f.level_id) ?? t.find((x) => !x.level_id);
      if (live) setF((x) => ({ ...x, biaya: kena?.harga ?? 0 }));
    }).catch(() => {});
    return () => { live = false; };
  }, [f.program_id, f.level_id]);
  const terpilih = (k: Kelas) => k.jadwal_ids.some((id) => f.jadwal_ids.includes(id));
  const pilihKelas = (k: Kelas, ya: boolean) => setF((x) => ({ ...x, jadwal_ids: [...x.jadwal_ids.filter((id: string) => !k.jadwal_ids.includes(id)), ...(ya ? k.jadwal_ids : [])] }));
  useEffect(() => { if (satu) pilihProgram(satu); }, [satu]);
  // muncul setelah server memberi tahu ada tagihan yang belum dibayar
  const [tagihan, setTagihan] = useState<string | null>(null);
  useEffect(() => { if (fm.errors.tagihan) setTagihan((x) => x ?? ''); }, [fm.errors.tagihan]);
  const submit = fm.submit(async () => {
    await api(u ? `/akademik/ujian/${u.id}` : '/akademik/ujian', { method: u ? 'PATCH' : 'POST', body: JSON.stringify(tagihan ? { ...f, tagihan } : f) });
    onDone();
  });
  return (
    <form className="panel" onSubmit={submit} noValidate>
      <h2>{u ? 'Ubah' : 'Tambah'} {nama.toLowerCase()}</h2>
      <Field label="Nama *" name="nama" error={fm.errors.nama}><input required minLength={3} maxLength={150} value={f.nama ?? ''} onChange={(e) => setF({ ...f, nama: e.target.value })} /></Field>
      <Field label="Program *" name="program_id" hint={nama.includes('&') ? 'Bahasa Inggris memakai ujian, Bimbel dan Coding memakai try out' : undefined} error={fm.errors.program_id ?? fm.errors.jenis}><select required value={f.program_id ?? ''} onChange={(e) => pilihProgram(Number(e.target.value))}><option value="">Pilih program</option>{program.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></Field>
      <Field label="Level" name="level_id" hint="Kosong = semua level" error={fm.errors.level_id}><select value={f.level_id ?? ''} onChange={(e) => setF({ ...f, level_id: e.target.value || null, jadwal_ids: [] })}><option value="">Semua level</option>{lk.levels.filter((l) => l.group === f.program_id).map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></Field>
      {f.level_id && <fieldset className="pilihan" style={{ marginBottom: 14 }}><legend>Kelas</legend>
        {!kelas ? <span className="muted">Memuat kelas…</span> : kelas.length === 0 ? <span className="muted">Belum ada jadwal kelas di level ini, jadi berlaku untuk semua siswanya.</span> : <>
          <label className="check"><input type="checkbox" checked={!f.jadwal_ids.length} disabled={!f.jadwal_ids.length} onChange={() => setF({ ...f, jadwal_ids: [] })} />Semua kelas di level ini</label>
          {kelas.map((k) => <label key={k.kunci} className="check"><input type="checkbox" checked={terpilih(k)} onChange={(e) => pilihKelas(k, e.target.checked)} />{k.guru}, {k.hari.map((x) => HARI[x]).join(' dan ')} {k.jam_mulai.replace(':', '.')}-{k.jam_selesai.replace(':', '.')} ({k.siswa} siswa)</label>)}
          <small className="muted">Pilih satu atau beberapa kelas. Hanya siswa dan guru kelas itu yang melihat ujiannya di kalender.</small>
        </>}
        {fm.errors.jadwal_ids && <small className="field-error" role="alert">{fm.errors.jadwal_ids}</small>}
      </fieldset>}
      <Field label="Tanggal *" name="tanggal" error={fm.errors.tanggal}><input type="date" required value={f.tanggal ?? ''} onChange={(e) => setF({ ...f, tanggal: e.target.value })} /></Field>
      <div className="grid2">
        <Field label={`Jam mulai${u ? '' : ' *'}`} name="jam_mulai" error={fm.errors.jam_mulai}><input type="time" required={!u} value={f.jam_mulai ?? ''} onChange={(e) => setF({ ...f, jam_mulai: e.target.value || null })} /></Field>
        <Field label={`Jam selesai${u ? '' : ' *'}`} name="jam_selesai" error={fm.errors.jam_selesai}><input type="time" required={!u} value={f.jam_selesai ?? ''} onChange={(e) => setF({ ...f, jam_selesai: e.target.value || null })} /></Field>
      </div>
      <Field label="Ruang" name="ruang_id" hint="Boleh dikosongkan bila belum ditentukan" error={fm.errors.ruang_id}><select value={f.ruang_id ?? ''} onChange={(e) => setF({ ...f, ruang_id: e.target.value || null })}><option value="">Belum ditentukan</option>{lk.ruang.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select></Field>
      <Field label="Biaya (Rp)" name="biaya" hint="Terisi dari menu Tarif bila sudah diatur. Isi 0 bila gratis untuk semua. Gratis atau diskon per siswa diatur di daftar peserta." error={fm.errors.biaya}><InputRupiah value={f.biaya} onChange={(v) => setF({ ...f, biaya: Number(v) })} /></Field>
      <label className="check" style={{ marginBottom: 14 }}><input type="checkbox" checked={f.aktif} onChange={(e) => setF({ ...f, aktif: e.target.checked })} />Aktif (terlihat siswa, juga di kalender)</label>
      {tagihan !== null && <Field label="Tagihan peserta yang belum dibayar *" name="tagihan" hint="Yang sudah dibayar, walau sebagian, tidak berubah" error={fm.errors.tagihan}><select required value={tagihan} onChange={(e) => setTagihan(e.target.value)}><option value="">Pilih</option>
        <option value="ikut">{!f.aktif || !Number(f.biaya) ? 'Batalkan tagihannya' : 'Ikuti biaya yang baru'}</option><option value="tetap">Biarkan seperti sekarang</option></select></Field>}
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
  const [petugas, setPetugas] = useState<U | null>(null);
  const bolehPeserta = (u: U) => !!list.data?.canPeserta || u.tugas_saya.includes('penguji');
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
      {open && <Drawer isian onClose={() => setOpen(null)}><Peserta key={open.id} u={open} canManage={canWrite} onChanged={list.reload} /></Drawer>}
      {petugas && <Drawer isian={canWrite} onClose={() => setPetugas(null)}><PetugasUjian u={petugas} onChanged={list.reload} /></Drawer>}
      <div className="panel scroll"><table data-kartu="Nama,Tanggal,Status">
        <thead><tr><th>Nama</th><th>Jenis</th><th>Program</th><th>Tanggal</th><th>Jam dan ruang</th><th>Biaya</th><th>Peserta</th><th>Status</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>
          {list.data && list.items.length === 0 && <BarisKosong kolom={9} judul={list.q ? 'Tidak ada yang cocok' : `Belum ada ${kecil}`} {...(canWrite && !list.q ? { tombol: `Tambah ${kecil}`, onClick: () => setForm('new') } : {})}>{!list.q && 'Yang aktif bisa dilihat dan diikuti siswa dari akunnya.'}</BarisKosong>}
          {list.items.map((u) => (
            <tr key={u.id} className={u.aktif ? '' : 'dim'}>
              <td>{u.nama}{u.tugas_saya.length > 0 && <><br /><small className="tugas-anda">Tugas Anda: {u.tugas_saya.map((x) => TUGAS_UJIAN[x].toLowerCase()).join(', ')}</small></>}</td><td>{u.jenis === 'tryout' ? 'Try out' : 'Ujian'}</td><td>{u.program}{u.level ? ` - ${u.level}` : ''}{u.kelas && <><br /><small className="muted">Kelas {u.kelas.replace(/:/g, '.')}</small></>}</td><td>{tgl(u.tanggal)}</td><td>{pukul(u) || '-'}{u.ruang && <><br /><small className="muted">Ruang {u.ruang}</small></>}</td><td>{rp(u.biaya)}</td><td>{u.peserta}</td>
              <td><span className={`status ${u.aktif ? 'approved' : 'inactive'}`}>{u.aktif ? 'Aktif' : 'Nonaktif'}</span></td>
              <td><div className="actions">{bolehPeserta(u) && <Aksi ikon={Users} label="Peserta & hasil" onClick={() => setOpen(u)} />}<Aksi ikon={ClipboardPen} label="Petugas" onClick={() => setPetugas(u)} />{canWrite && <Aksi ikon={Pencil} label="Ubah" tanya={{ judul: `Ubah ${u.jenis === 'tryout' ? 'try out' : 'ujian'}?`, isi: <strong>{u.nama}, {tgl(u.tanggal)}</strong>, tombol: 'Ya, ubah' }} onClick={() => setForm(u)} />}</div></td>
            </tr>
          ))}
        </tbody>
      </table><Pager data={list.data} onPage={list.setPage} /></div>
    </section>
  );
}
