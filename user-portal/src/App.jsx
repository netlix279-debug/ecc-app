import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { GraduationCap } from 'lucide-react';
import { useAuth } from './auth.jsx';
import Login from './components/Login.jsx';
import UserMenu from './components/UserMenu.jsx';
import Home from './pages/Home.jsx';
import Profile from './pages/Profile.jsx';

export default function App() {
  const { user, loading } = useAuth();
  if (loading) return <div className="center muted">Memuat…</div>;
  if (!user) return <Login title="Masuk ke ECC" />;
  return (
    <>
      <header className="navbar">
        <Link to="/" className="brand" style={{ textDecoration: 'none' }}>
          <span className="logo"><GraduationCap size={22} /></span><strong>ECC</strong>
        </Link>
        <UserMenu />
      </header>
      <main className="page narrow">
        <Routes>
          <Route index element={<Home />} />
          <Route path="profile" element={<Profile />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}
