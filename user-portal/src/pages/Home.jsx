import { useAuth } from '../auth.jsx';

export default function Home() {
  const { user, can } = useAuth();
  return (
    <>
      <h1>Halo, {user.name}</h1>
      <div className="panel">
        <p>Anda masuk sebagai <span className="badge">{user.role}</span></p>
        <p className="muted">Tambahkan layanan untuk pengguna di halaman ini.</p>
        {can('portal.access') && (
          <a className="btn" href={import.meta.env.VITE_ADMIN_URL || 'http://localhost:5173'}>Buka Portal Admin</a>
        )}
      </div>
    </>
  );
}
