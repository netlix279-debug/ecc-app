import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

export default function Roles() {
  const { can } = useAuth();
  const [roles, setRoles] = useState([]);
  const [perms, setPerms] = useState([]);
  const [sel, setSel] = useState(null);
  const [checked, setChecked] = useState(new Set());
  const [msg, setMsg] = useState({ type: '', text: '' });

  const load = async (keepId) => {
    try {
      const [r, p] = await Promise.all([api('/roles'), api('/permissions')]);
      setRoles(r.roles); setPerms(p.permissions);
      const cur = r.roles.find((x) => x.id === keepId) || r.roles[0];
      if (cur) { setSel(cur); setChecked(new Set(cur.permission_ids)); }
    } catch (e) { setMsg({ type: 'error', text: e.message }); }
  };
  useEffect(() => { load(); }, []);

  const pick = (r) => { setSel(r); setChecked(new Set(r.permission_ids)); setMsg({ type: '', text: '' }); };
  const toggle = (id) => setChecked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const readOnly = !can('roles.manage') || sel?.name === 'super_admin';
  const modules = [...new Set(perms.map((p) => p.module))];

  const save = async () => {
    try {
      await api(`/roles/${sel.id}/permissions`, { method: 'PUT', body: { permissionIds: [...checked] } });
      setMsg({ type: 'ok', text: 'Permission disimpan.' });
      load(sel.id);
    } catch (e) { setMsg({ type: 'error', text: e.message }); }
  };

  return (
    <>
      <h1>Roles &amp; Permissions</h1>
      <div className="split">
        <div className="panel rolelist">
          {roles.map((r) => (
            <button key={r.id} className={sel?.id === r.id ? 'on' : ''} onClick={() => pick(r)}>
              <strong>{r.name}</strong><br /><span className="muted">{r.user_count} user</span>
            </button>
          ))}
        </div>
        <div className="panel">
          {sel && (
            <>
              <p className="muted">{sel.description}{sel.name === 'super_admin' && ' Permission role ini tidak dapat diubah.'}</p>
              {modules.map((m) => (
                <div className="perm-group" key={m}>
                  <h3>{m}</h3>
                  {perms.filter((p) => p.module === m).map((p) => (
                    <label key={p.id}>
                      <input type="checkbox" checked={checked.has(p.id)} disabled={readOnly} onChange={() => toggle(p.id)} />
                      {p.description} <span className="muted">({p.code})</span>
                    </label>
                  ))}
                </div>
              ))}
              {msg.text && <p className={msg.type === 'ok' ? 'ok' : 'error'} role="status">{msg.text}</p>}
              {!readOnly && <button className="btn primary" onClick={save}>Simpan permission</button>}
            </>
          )}
        </div>
      </div>
    </>
  );
}
