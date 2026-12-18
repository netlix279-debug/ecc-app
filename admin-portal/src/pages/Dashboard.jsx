import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CalendarCheck, GraduationCap, UserCheck, UserRoundCog, UsersRound } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

const Stat = ({ icon: Icon, tone, value, label }) => (
  <div className="panel stat"><span className={'chip ' + tone}><Icon size={22} /></span><div><strong>{value}</strong><span>{label}</span></div></div>
);

export default function Dashboard() {
  const { user, can } = useAuth();
  const [d, setD] = useState(null);
  const [s, setS] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    api('/dashboard').then(setD).catch((e) => setErr(e.message));
    if (can('school.read')) api('/school/summary').then(setS).catch(() => {});
  }, [can]);
  if (err) return <p className="error">{err}</p>;
  if (!d) return <p className="muted">Memuat…</p>;
  const att = s?.attendanceToday || {};
  const filled = (att.H || 0) + (att.S || 0) + (att.I || 0) + (att.A || 0);
  return (
    <>
      <div className="hero">
        <h1>Selamat datang, {user.name.split(' ')[0]}!</h1>
        <p>{s ? `${s.school_name}${s.active_year ? ' · Tahun ajaran ' + s.active_year : ' · Belum ada tahun ajaran aktif'}` : 'Portal Admin ECC'}</p>
      </div>
      {s && (
        <>
          <div className="stats">
            <Stat icon={UsersRound} tone="sun" value={s.students} label="Siswa aktif" />
            <Stat icon={UserRoundCog} tone="orange" value={s.teachers} label="Guru aktif" />
            <Stat icon={GraduationCap} tone="sky" value={s.classes} label="Kelas tahun ini" />
            <Stat icon={BookOpen} tone="teal" value={s.subjects} label="Mata pelajaran" />
          </div>
          <div className="panel" style={{ marginBottom: 16 }}>
            <div className="toolbar" style={{ marginBottom: 8 }}>
              <h2 style={{ margin: 0 }}><CalendarCheck size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Absensi hari ini</h2>
              {can('attendance.read') && <Link className="btn" to="/school/attendance">Buka absensi</Link>}
            </div>
            {filled ? (
              <div className="legend" style={{ margin: 0, fontSize: 15 }}>
                <span><span className="badge">Hadir {att.H || 0}</span></span>
                <span><span className="badge sky">Sakit {att.S || 0}</span></span>
                <span><span className="badge sun">Izin {att.I || 0}</span></span>
                <span><span className="badge off">Alpa {att.A || 0}</span></span>
                <span>dari {s.students} siswa ({Math.round((filled / Math.max(s.students, 1)) * 100)}% sudah tercatat)</span>
              </div>
            ) : <p className="muted" style={{ margin: 0 }}>Belum ada absensi yang dicatat hari ini.</p>}
          </div>
        </>
      )}
      <div className="stats">
        <Stat icon={UserCheck} tone="teal" value={d.active} label={`User aktif dari ${d.total}`} />
      </div>
      <div className="panel">
        <h2>User per role</h2>
        <table>
          <thead><tr><th>Role</th><th className="num">Jumlah user</th></tr></thead>
          <tbody>{d.byRole.map((r) => <tr key={r.role}><td>{r.role}</td><td className="num">{r.users}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}
