import { ui } from '../components/Ui';
import { useState } from 'react';
import { ROLES, canManageAccount, type Role } from '@ecc/shared';
import { api } from '../api';
import { useAuth } from '../auth';
import Field from '../components/Field';
import { useForm } from '../form';
import { LinkDialog, ResetRequests, bolehReset, useResetLink } from '../components/ResetPassword';
import { dariUrl, Pager, SearchBox, usePaged } from '../paging';

interface Row { id: string; name: string; email: string; status: string; roles: Role[]; last_login_at: string | null }
const ASSIGNABLE = ROLES.filter((r) => r !== 'Publik');

export default function AccessUsers() {
  const { user, allowed } = useAuth();
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', email: '', password: '', roles: ['Staff'] as Role[] });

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
    await api('/access/users', { method: 'POST', body: JSON.stringify(form) });
    setForm({ name: '', email: '', password: '', roles: ['Staff'] });
    list.reload();
  });
  const patch = (id: string, body: object) => run(() => api(`/access/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }));
  const toggleRole = (r: Row, role: Role) => {
    const next = r.roles.includes(role) ? r.roles.filter((x) => x !== role) : [...r.roles, role];
    if (next.length) run(() => api(`/access/users/${r.id}/roles`, { method: 'PUT', body: JSON.stringify({ roles: next }) }));
  };
  const remove = async (r: Row) => {
    if (await ui.confirm({ title: `Hapus akun ${r.email}?`, message: 'Akun tidak bisa masuk lagi setelah dihapus.', confirmLabel: 'Hapus akun', danger: true })) run(() => api(`/access/users/${r.id}`, { method: 'DELETE' }));
  };

  const canCreate = allowed('access', 'create');
  return (
    <section className="stack">
            {(error || list.error) && <p className="error" role="alert">{error || list.error}</p>}
      {reset.link && <LinkDialog link={reset.link} onClose={reset.close} />}
      <ResetRequests onCreate={reset.create} version={reset.version} />
      {canCreate && (
        <form className="panel narrow" onSubmit={create} noValidate>
          <h2>Tambah akun</h2>
          <p className="muted">Untuk guru baru, cukup tambah lewat menu Guru. Akunnya dibuat otomatis.</p>
          <Field label="Nama" name="name" error={fm.errors.name}><input data-kind="nama" maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
          <Field label="Email" name="email" error={fm.errors.email}><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></Field>
          <Field label="Password" name="password" hint="Minimal 8 karakter" error={fm.errors.password}><input type="password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required autoComplete="new-password" /></Field>
          <fieldset>
            <legend>Role</legend>
            {ASSIGNABLE.map((role) => (
              <label key={role} className="check">
                <input type="checkbox" checked={form.roles.includes(role)} onChange={() => {
                  const next = form.roles.includes(role) ? form.roles.filter((x) => x !== role) : [...form.roles, role];
                  setForm({ ...form, roles: next });
                }} />{role}
              </label>
            ))}
          </fieldset>
          {fm.errors.roles && <small className="field-error" role="alert">{fm.errors.roles}</small>}
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <button className="primary" disabled={!form.roles.length || fm.busy}>Simpan akun</button>
        </form>
      )}
      <div className="toolbar"><SearchBox value={list.q} onChange={list.setQ} placeholder="Cari nama atau email…" /></div>
      <div className="panel scroll"><table>
        <thead><tr><th>Nama</th><th>Email</th><th>Role</th><th>Status</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.name}</td>
              <td>{r.email}</td>
              <td>
                {canCreate
                  ? ASSIGNABLE.map((role) => (
                      <label key={role} className="check"><input type="checkbox" checked={r.roles.includes(role)} onChange={() => toggleRole(r, role)} />{role}</label>
                    ))
                  : r.roles.join(', ')}
              </td>
              <td>{r.status === 'active' ? 'Aktif' : r.status === 'pending' ? 'Menunggu approval guru' : 'Nonaktif'}</td>
              <td><div className="actions">
                {user && bolehReset(user, r) && <button onClick={() => reset.create(r)}>Reset password</button>}
                {r.id !== user?.id && canManageAccount(user?.roles ?? [], r.roles) && (
                  <>
                    {r.status !== 'pending' && (
                      <button onClick={() => patch(r.id, { status: r.status === 'active' ? 'inactive' : 'active' })}>
                        {r.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    )}
                    {allowed('access', 'delete') && <button className="danger" onClick={() => remove(r)}>Hapus</button>}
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
