import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function Dashboard() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { api('/dashboard').then(setD).catch((e) => setErr(e.message)); }, []);
  if (err) return <p className="error">{err}</p>;
  if (!d) return <p className="muted">Memuat…</p>;
  return (
    <>
      <h1>Dashboard</h1>
      <div className="stats">
        <div className="panel stat"><strong>{d.total}</strong>Total user</div>
        <div className="panel stat"><strong>{d.active}</strong>User aktif</div>
        <div className="panel stat"><strong>{d.total - d.active}</strong>User nonaktif</div>
      </div>
      <div className="panel">
        <table>
          <thead><tr><th>Role</th><th>Jumlah user</th></tr></thead>
          <tbody>{d.byRole.map((r) => <tr key={r.role}><td>{r.role}</td><td>{r.users}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}
