import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Power, PowerOff, Trash2, Undo2, UserCog } from 'lucide-react';
import Aksi from '../components/Aksi';
import { PASSWORD_MIN_PORTAL, ROLES, ROLE_LABEL, canManageAccount, peringatanGabungPeran, type Role } from '@ecc/shared';
import { api } from '../api';
import { useAuth } from '../auth';
import Field from '../components/Field';
import { Drawer, TutupX, ui } from '../components/Ui';
import { useForm } from '../form';
import { AksiReset, LinkDialog, ResetRequests, bolehReset, useResetLink } from '../components/ResetPassword';
import { useLookups, type Lookups } from './Lookups';
import { dariUrl, Pager, SearchBox, usePaged } from '../paging';

interface Row { id: string; name: string; email: string; status: string; roles: Role[]; last_login_at: string | null; siswa: boolean; program_ids: number[]; level_ids: string[] }
interface Pegangan { program_ids: number[]; level_ids: string[] }
const ASSIGNABLE = ROLES.filter((r) => r !== 'Publik');
/** Peran yang bisa dipilih di popup Ubah peran. Akun siswa tidak bisa ganti peran, dan akun lain tidak bisa menjadi Siswa. */
const PERAN_STAF = ASSIGNABLE.filter((r) => r !== 'Siswa');
const akunSiswa = (r: Row) => r.siswa || r.roles.includes('Siswa');
/** Siswa tidak digabung dengan peran lain: memilih salah satunya melepas yang lain. */
const pilihPeran = (ada: Role[], x: Role): Role[] => (ada.includes(x) ? ada.filter((y) => y !== x) : x === 'Siswa' ? ['Siswa'] : [...ada.filter((y) => y !== 'Siswa'), x]);

/** Program untuk Koordinator Program dan level untuk Koordinator Level. Tanpa itu akunnya tidak melihat data apa pun, jadi wajib dipilih. */
function PilihPegangan({ roles, nilai, onChange, lk }: { roles: Role[]; nilai: Pegangan; onChange: (p: Pegangan) => void; lk: Lookups }) {
  const ganti = <T,>(ada: T[], x: T) => (ada.includes(x) ? ada.filter((y) => y !== x) : [...ada, x]);
  return <>
    {roles.includes('KoorProgram') && <fieldset className="pilihan"><legend>Program yang dipegang *</legend>
      {lk.programs.map((p) => <label key={p.value} className="check"><input type="checkbox" checked={nilai.program_ids.includes(Number(p.value))} onChange={() => onChange({ ...nilai, program_ids: ganti(nilai.program_ids, Number(p.value)) })} />{p.label}</label>)}</fieldset>}
    {roles.includes('KoorLevel') && <fieldset className="pilihan"><legend>Level yang dipegang *</legend>
      {lk.programs.map((p) => { const ls = lk.levels.filter((l) => l.group === p.value); return ls.length > 0 && <div key={p.value} role="group" aria-label={p.label}><strong>{p.label}</strong>
        {ls.map((l) => <label key={l.value} className="check"><input type="checkbox" checked={nilai.level_ids.includes(String(l.value))} onChange={() => onChange({ ...nilai, level_ids: ganti(nilai.level_ids, String(l.value)) })} />{l.label}</label>)}</div>; })}</fieldset>}
  </>;
}
const peganganKurang = (roles: Role[], p: Pegangan) => (roles.includes('KoorProgram') && !p.program_ids.length ? 'Pilih minimal satu program.' : roles.includes('KoorLevel') && !p.level_ids.length ? 'Pilih minimal satu level.' : '');
const susun = (p: Pegangan) => JSON.stringify([[...p.program_ids].sort(), [...p.level_ids].sort()]);

/** Mengubah role lewat popup, supaya tidak berubah hanya karena satu centang di tabel tersentuh. */
function RoleDialog({ r, lk, bolehPeran, onClose, onSave }: { r: Row; lk: Lookups; bolehPeran: (x: Role) => boolean; onClose: () => void; onSave: (roles: Role[], p: Pegangan) => void }) {
  const [p, setP] = useState<Pegangan>({ program_ids: r.program_ids, level_ids: r.level_ids });
  const [roles, setRoles] = useState(r.roles);
  const sama = roles.length === r.roles.length && roles.every((x) => r.roles.includes(x)) && susun(p) === susun(r);
  const kurang = roles.length ? peganganKurang(roles, p) : 'Pilih minimal satu peran.';
  return (
    <div className="modal-scrim">
      <div className="modal" style={{ maxHeight: '100%', overflowY: 'auto' }} role="dialog" aria-modal="true" aria-labelledby="role-t">
        <h2 id="role-t">Ubah peran {r.name}</h2>
        <div className="modal-isi">Peran menentukan menu dan data yang bisa dibuka {r.email}.</div>
        <fieldset className="role-pilih">
          {PERAN_STAF.filter(bolehPeran).map((x) => <label key={x} className="check"><input type="checkbox" checked={roles.includes(x)} onChange={() => setRoles(roles.includes(x) ? roles.filter((y) => y !== x) : [...roles, x])} />{ROLE_LABEL[x]}</label>)}
        </fieldset>
        <PilihPegangan roles={roles} nilai={p} onChange={setP} lk={lk} />
        {roles.includes('Guru') && !r.roles.includes('Guru') && <p className="notice">Data gurunya ikut dibuat bila belum ada. Lengkapi program dan nomor HP-nya di menu Guru.</p>}
        {peringatanGabungPeran(roles) && <p className="peringatan" role="status">{peringatanGabungPeran(roles)}</p>}
        {kurang && <small className="field-error" role="alert">{kurang}</small>}
        <div className="actions end"><button onClick={onClose}>Batal</button><button className="primary" disabled={!!kurang || sama} onClick={() => onSave(roles, p)}>Simpan peran</button></div>
        <TutupX onClick={onClose} />
      </div>
    </div>
  );
}

export default function AccessUsers() {
  const { user, allowed } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [role, setRole] = useState<Row | null>(null);
  const [form, setForm] = useState({ name: '', email: '', password: '', roles: [] as Role[], program_ids: [] as number[], level_ids: [] as string[] });
  const lk = useLookups();
  /** Program dan level yang dipegang, dibaca di tabel. */
  const pegangan = (r: Row) => [...r.program_ids.map((x) => lk.programs.find((p) => p.value === x)?.label), ...r.level_ids.map((x) => { const l = lk.levels.find((y) => y.value === x); return l && `${lk.programs.find((p) => p.value === l.group)?.label ?? ''} ${l.label}`; })].filter(Boolean).join(', ');

  const reset = useResetLink();
  const list = usePaged<Row>('/access/users', undefined, dariUrl('q'));
  const rows = list.items;
  const load = async () => list.reload();

  async function run(fn: () => Promise<unknown>) {
    setError('');
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); }
  }
  const fm = useForm();
  const create = fm.submit(async () => {
    const kurang = peganganKurang(form.roles, form);
    if (kurang) return fm.setErrors({ roles: kurang });
    await api('/access/users', { method: 'POST', body: JSON.stringify(form) });
    setForm({ name: '', email: '', password: '', roles: [], program_ids: [], level_ids: [] });
    setCreating(false); ui.toast('Akun dibuat.');
    list.reload();
  });
  const patch = (id: string, body: object) => run(() => api(`/access/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }));
  /** Guru baru diisi sekali di menu Guru, yang sekaligus membuat akunnya. */
  const hanyaGuru = form.roles.join() === 'Guru';
  const keFormGuru = () => navigate('/guru', { state: { guruBaru: { nama: form.name, email: form.email } } });
  const canCreate = allowed('access', 'create');
  // sama dengan aturan server: akun SA dan pemberian peran SA hanya untuk SA
  const kelola = (r: Row) => canManageAccount(user?.roles ?? [], r.roles);
  const bolehPeran = (x: Role) => canManageAccount(user?.roles ?? [], [x]);
  return (
    <section className="stack">
            {(error || list.error) && <p className="error" role="alert">{error || list.error}</p>}
      {reset.link && <LinkDialog link={reset.link} onClose={reset.close} />}
      {role && <RoleDialog lk={lk} r={role} bolehPeran={bolehPeran} onClose={() => setRole(null)} onSave={(roles, p) => { setRole(null); run(() => api(`/access/users/${role.id}/roles`, { method: 'PUT', body: JSON.stringify({ roles, ...p }) })); }} />}
      <ResetRequests onCreate={reset.create} version={reset.version} />
      {creating && (
        <Drawer isian onClose={() => setCreating(false)}><form className="panel" onSubmit={create} noValidate>
          <h2>Tambah akun</h2>
          <p className="muted">Untuk guru baru, cukup tambah lewat menu Guru. Akunnya dibuat otomatis.</p>
          <Field label="Nama" name="name" error={fm.errors.name}><input data-kind="nama" maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
          <Field label="Email" name="email" error={fm.errors.email}><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></Field>
          <Field label="Password" name="password" hint={`Minimal ${PASSWORD_MIN_PORTAL} karakter. Pemilik akun diminta menggantinya saat pertama masuk.`} error={fm.errors.password}><input type="password" data-kind="password" data-min={PASSWORD_MIN_PORTAL} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required autoComplete="new-password" /></Field>
          <fieldset>
            <legend>Peran</legend>
            {ASSIGNABLE.filter(bolehPeran).map((role) => (
              <label key={role} className="check">
                <input type="checkbox" checked={form.roles.includes(role)} onChange={() => setForm({ ...form, roles: pilihPeran(form.roles, role) })} />{ROLE_LABEL[role]}
              </label>
            ))}
          </fieldset>
          <PilihPegangan roles={form.roles} nilai={form} onChange={(p) => { fm.clear(); setForm({ ...form, ...p }); }} lk={lk} />
          {peringatanGabungPeran(form.roles) && <p className="peringatan" role="status">{peringatanGabungPeran(form.roles)}</p>}
          {hanyaGuru && <p className="notice">Guru baru diisi di menu Guru. Akunnya dibuat sekaligus, dan nama serta email yang sudah Anda ketik ikut terbawa.</p>}
          {form.roles.includes('Guru') && !hanyaGuru && <p className="notice">Data gurunya ikut dibuat. Lengkapi program dan nomor HP-nya di menu Guru.</p>}
          {fm.errors.roles && <small className="field-error" role="alert">{fm.errors.roles}</small>}
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <div className="actions">{hanyaGuru ? <button type="button" className="primary" onClick={keFormGuru}>Lanjut ke formulir guru</button> : <button className="primary" disabled={!form.roles.length || fm.busy}>Simpan akun</button>}<button type="button" onClick={() => { fm.clear(); setCreating(false); }}>Batal</button></div>
        </form></Drawer>
      )}
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari nama atau email…" />{canCreate && <button className="primary" onClick={() => setCreating(true)}>Tambah akun</button>}</div>
      <div className="panel scroll"><table data-kartu="Nama,Peran,Status">
        <thead><tr><th>Nama</th><th>Email</th><th>Peran</th><th>Status</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.name}</td>
              <td>{r.email}</td>
              <td>
                <div className="badges">{r.roles.map((x) => <span key={x} className="badge">{ROLE_LABEL[x]}</span>)}</div>{pegangan(r) && <small className="muted">{pegangan(r)}</small>}
              </td>
              <td><span className={`status ${{ active: 'approved', pending: 'pending' }[r.status] ?? 'inactive'}`}>{r.status === 'active' ? 'Aktif' : r.status === 'pending' ? 'Menunggu data guru disetujui' : 'Nonaktif'}</span></td>
              <td><div className="actions">
                {canCreate && kelola(r) && !akunSiswa(r) && <Aksi ikon={UserCog} label="Ubah peran" onClick={() => setRole(r)} />}
                {canCreate && kelola(r) && akunSiswa(r) && r.roles.join() !== 'Siswa' && (
                  <Aksi ikon={Undo2} label="Kembalikan ke peran Siswa" tanya={{ judul: `Kembalikan ${r.name} ke peran Siswa?`, isi: `Ini akun siswa, tetapi perannya sekarang ${r.roles.map((x) => ROLE_LABEL[x]).join(', ') || 'kosong'}.`, tombol: 'Kembalikan' }}
                    onClick={() => run(() => api(`/access/users/${r.id}/roles`, { method: 'PUT', body: JSON.stringify({ roles: ['Siswa'] }) }))} />
                )}
                {user && kelola(r) && bolehReset(user, r) && <AksiReset r={r} onCreate={reset.create} />}
                {r.id !== user?.id && kelola(r) && (
                  <>
                    {r.status !== 'pending' && (
                      <Aksi ikon={r.status === 'active' ? PowerOff : Power} label={r.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'} bahaya={r.status === 'active'}
                        tanya={{ judul: `${r.status === 'active' ? 'Nonaktifkan' : 'Aktifkan kembali'} akun ${r.name}?`, isi: r.status === 'active' ? `${r.email} tidak bisa masuk sampai diaktifkan kembali.` : `${r.email} bisa masuk lagi.` }}
                        onClick={() => patch(r.id, { status: r.status === 'active' ? 'inactive' : 'active' })} />
                    )}
                    {allowed('access', 'delete') && <Aksi ikon={Trash2} label="Hapus" bahaya tanya={{ judul: `Hapus akun ${r.name}?`, isi: `${r.email} tidak bisa masuk lagi setelah dihapus.`, tombol: 'Hapus akun' }} onClick={() => run(() => api(`/access/users/${r.id}`, { method: 'DELETE' }))} />}
                  </>
                )}
              </div></td>
            </tr>
          ))}
        </tbody>
      </table><Pager data={list.data} onPage={list.setPage} /></div>
    </section>
  );
}
