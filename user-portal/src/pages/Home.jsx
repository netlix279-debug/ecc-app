import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Mail, MapPin, Phone, ShieldCheck, UserRound } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

const ADMIN_URL = import.meta.env.VITE_ADMIN_URL || (import.meta.env.DEV ? 'http://localhost:5173' : '/admin/');

export default function Home() {
  const { user, can } = useAuth();
  const [school, setSchool] = useState(null);
  useEffect(() => { api('/school-info').then((d) => setSchool(d.school)).catch(() => {}); }, []);

  return (
    <>
      <div className="hero">
        <h1>Halo, {user.name}!</h1>
        <p>{school?.name || 'ECC'}{school?.active_year ? ` · Tahun ajaran ${school.active_year}` : ''}</p>
      </div>
      <div className="stats">
        <Link to="/profile" className="panel stat" style={{ textDecoration: 'none', color: 'inherit' }}>
          <span className="chip sun"><UserRound size={22} /></span>
          <div><strong style={{ fontSize: 17 }}>Profil saya</strong><span>Ubah nama dan password</span></div>
        </Link>
        {can('portal.access') && (
          <a href={ADMIN_URL} className="panel stat" style={{ textDecoration: 'none', color: 'inherit' }}>
            <span className="chip orange"><ShieldCheck size={22} /></span>
            <div><strong style={{ fontSize: 17 }}>Portal Admin</strong><span>Kelola data sekolah</span></div>
          </a>
        )}
      </div>
      {school && (
        <div className="panel">
          <h2>Informasi sekolah</h2>
          <div className="legend" style={{ flexDirection: 'column', gap: 8, fontSize: 14.5, margin: 0 }}>
            {school.headmaster && <span><UserRound size={16} style={{ verticalAlign: -3 }} /> Kepala sekolah: {school.headmaster}</span>}
            {school.address && <span><MapPin size={16} style={{ verticalAlign: -3 }} /> {school.address}</span>}
            {school.phone && <span><Phone size={16} style={{ verticalAlign: -3 }} /> {school.phone}</span>}
            {school.email && <span><Mail size={16} style={{ verticalAlign: -3 }} /> {school.email}</span>}
            {school.active_year && <span><CalendarDays size={16} style={{ verticalAlign: -3 }} /> Tahun ajaran {school.active_year}</span>}
          </div>
        </div>
      )}
    </>
  );
}
