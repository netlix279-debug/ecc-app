import { useEffect, useState, type FormEvent } from 'react';
import { ROLES, type Role } from '@ecc/shared';
import { api } from '../api';
import { useAuth } from '../auth';

interface Row { id: string; name: string; email: string; status: string; roles: Role[]; last_login_at: string | null }
const ASSIGNABLE = ROLES.filter((r) => r !== 'Publik');

export default function AccessUsers() {
  const { user, allowed } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', email: '', password: '', roles: ['Staff'] as Role[] });

  const load = () => api<{ users: Row[] }>('/access/users').then((d) => setRows(d.users)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function run(fn: () => Promise<unknown>) {
    setError('');
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); }
  }
  const create = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api('/access/users', { method: 'POST', body: JSON.stringify(form) });
      setForm({ name: '', email: '', password: '', roles: ['Staff'] });
    });
  };
  const patch = (id: string, body: object) => run(() => api(`/access/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }));
  const toggleRole = (r: Row, role: Role) => {
    const next = r.roles.includes(role) ? r.roles.filter((x) => x !== role) : [...r.roles, role];
    if (next.length) run(() => api(`/access/users/${r.id}/roles`, { method: 'PUT', body: JSON.stringify({ roles: next }) }));
  };
  const remove = (r: Row) => {
    if (window.confirm(`Hapus akun ${r.email}?`)) run(() => api(`/access/users/${r.id}`, { method: 'DELETE' }));
  };

  const canCreate = allowed('access', 'create');
  return (
    <section className="stack">
            {error && <p className="error" role="alert">{error}</p>}
      {canCreate && (
        <form className="panel narrow" onSubmit={create}>
          <h2>Tambah akun</h2>
          <label>Nama<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
          <label>Email<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
          <label>Password (min. 8 karakter)<input type="password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></label>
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
          <button className="primary" disabled={!form.roles.length}>Simpan akun</button>
        </form>
      )}
      <div className="panel"><table>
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
              <td>{r.status === 'active' ? 'Aktif' : 'Nonaktif'}</td>
              <td><div className="actions">
                {r.id !== user?.id && (
                  <>
                    <button onClick={() => patch(r.id, { status: r.status === 'active' ? 'inactive' : 'active' })}>
                      {r.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                    {allowed('access', 'delete') && <button className="danger" onClick={() => remove(r)}>Hapus</button>}
                  </>
                )}
              </div></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}
