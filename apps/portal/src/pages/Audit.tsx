import { useEffect, useState } from 'react';
import { api } from '../api';

interface Log { id: number; actor_id: string | null; action: string; entity: string; entity_id: string | null; ip: string | null; created_at: string }

export default function Audit() {
  const [logs, setLogs] = useState<Log[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    api<{ logs: Log[] }>('/audit?limit=100').then((d) => setLogs(d.logs)).catch((e) => setError(e.message));
  }, []);
  return (
    <div className="panel">
      {error && <p className="error" role="alert">{error}</p>}
      <table>
        <thead><tr><th>Waktu</th><th>Aksi</th><th>Objek</th><th>Pelaku</th><th>IP</th></tr></thead>
        <tbody>
          {logs.map((l) => (
            <tr key={l.id}>
              <td>{new Date(l.created_at).toLocaleString('id-ID')}</td>
              <td>{l.action}</td>
              <td>{l.entity}{l.entity_id ? ` ${l.entity_id.slice(0, 8)}` : ''}</td>
              <td>{l.actor_id ? l.actor_id.slice(0, 8) : '-'}</td>
              <td>{l.ip ?? '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!logs.length && !error && <p className="muted">Belum ada catatan.</p>}
    </div>
  );
}
