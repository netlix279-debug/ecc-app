import { AuthProvider, useAuth } from './auth';
import AccessUsers from './AccessUsers';
import Login from './Login';
import './styles.css';

function Shell() {
  const { user, loading, logout, allowed } = useAuth();
  if (loading) return <div className="center muted">Memuat…</div>;
  if (!user) return <Login />;
  return (
    <>
      <header className="top">
        <strong>ECC Portal</strong>
        <span>{user.name} ({user.roles.join(', ')}) <button onClick={logout}>Keluar</button></span>
      </header>
      <main>
        {allowed('access', 'read') ? <AccessUsers /> : <p>Akun Anda belum memiliki menu di portal. Menu lain hadir di fase berikutnya.</p>}
      </main>
    </>
  );
}

export default function App() {
  return <AuthProvider><Shell /></AuthProvider>;
}
