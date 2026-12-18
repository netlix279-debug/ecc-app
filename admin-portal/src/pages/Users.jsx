import { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

function UserForm({ item, roles, onClose, onSaved }) {
  const isNew = !item.id;
  const [f, setF] = useState({
    name: item.name || '', email: item.email || '', password: '',
    role_id: item.role_id || roles.find((r) => r.name === 'user')?.id || roles[0]?.id,
    is_active: item.is_active ?? true,
  });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    const body = { name: f.name, email: f.email, role_id: +f.role_id, is_active: f.is_active };
    if (f.password || isNew) body.password = f.password;
    try {
      await api(isNew ? '/users' : `/users/${item.id}`, { method: isNew ? 'POST' : 'PATCH', body });
      onSaved();
    } catch (x) { setErr(x.message); }
  };

  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={submit}>
        <h2>{isNew ? 'Tambah user' : 'Ubah user'}</h2>
        <label>Nama<input value={f.name} onChange={set('name')} required /></label>
        <label>Email<input type="email" value={f.email} onChange={set('email')} required /></label>
        <label>{isNew ? 'Password' : 'Password baru (kosongkan jika tidak diubah)'}
          <input type="password" value={f.password} onChange={set('password')} minLength={8} required={isNew} />
        </label>
        <label>Role
          <select value={f.role_id} onChange={set('role_id')}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        </label>
        {!isNew && <label style={{ flexDirection: 'row', gap: 8 }}><input type="checkbox" checked={f.is_active} onChange={set('is_active')} />Akun aktif</label>}
        {err && <p className="error" role="alert">{err}</p>}
        <div className="row-actions">
          <button type="button" className="btn" onClick={onClose}>Batal</button>
          <button className="btn primary">Simpan</button>
        </div>
      </form>
    </div>
  );
}

export default function Users() {
  const { can, user } = useAuth();
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState('');

  const load = () => api('/users').then((d) => setUsers(d.users)).catch((e) => setErr(e.message));
  useEffect(() => { load(); api('/roles/options').then((d) => setRoles(d.roles)).catch(() => {}); }, []);

  const remove = async (u) => {
    if (!window.confirm(`Hapus user ${u.name}?`)) return;
    try { await api(`/users/${u.id}`, { method: 'DELETE' }); load(); } catch (x) { setErr(x.message); }
  };

  return (
    <>
      <div className="toolbar">
        <h1>Users</h1>
        {can('users.create') && <button className="btn primary" onClick={() => setEdit({})}><Plus size={16} />Tambah user</button>}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="panel">
        <table>
          <thead><tr><th>Nama</th><th>Email</th><th>Role</th><th>Status</th><th /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td><td>{u.email}</td><td>{u.role}</td>
                <td><span className={'badge' + (u.is_active ? '' : ' off')}>{u.is_active ? 'Aktif' : 'Nonaktif'}</span></td>
                <td>
                  <div className="row-actions">
                    {can('users.update') && <button className="icon-btn" aria-label={`Ubah ${u.name}`} onClick={() => setEdit(u)}><Pencil size={16} /></button>}
                    {can('users.delete') && u.id !== user.id && <button className="icon-btn" aria-label={`Hapus ${u.name}`} onClick={() => remove(u)}><Trash2 size={16} /></button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <UserForm item={edit} roles={roles} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </>
  );
}
