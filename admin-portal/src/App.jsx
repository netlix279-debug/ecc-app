import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Layout from './components/Layout.jsx';
import Login from './components/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Users from './pages/Users.jsx';
import Roles from './pages/Roles.jsx';
import Profile from './pages/Profile.jsx';
import Placeholder from './pages/Placeholder.jsx';
import { Classes, SchoolProfile, Students, Subjects, Teachers } from './pages/school/pages.jsx';
import Schedule from './pages/school/Schedule.jsx';
import Attendance from './pages/school/Attendance.jsx';
import Grades from './pages/school/Grades.jsx';

function Guard({ perm, children }) {
  const { can } = useAuth();
  return can(perm) ? children : <p className="error">Anda tidak memiliki akses ke halaman ini.</p>;
}

export default function App() {
  const { user, loading, can, logout } = useAuth();
  if (loading) return <div className="center muted">Memuat…</div>;
  if (!user) return <Login title="Portal Admin ECC" />;
  if (!can('portal.access'))
    return (
      <div className="center">
        <div className="login solo">
          <h1>Akses ditolak</h1>
          <p className="sub">Akun ini tidak memiliki akses ke Portal Admin.</p>
          <button className="btn" onClick={logout}>Keluar</button>
        </div>
      </div>
    );
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Guard perm="dashboard.view"><Dashboard /></Guard>} />
        <Route path="school/profile" element={<Guard perm="school.read"><SchoolProfile /></Guard>} />
        <Route path="school/classes" element={<Guard perm="school.read"><Classes /></Guard>} />
        <Route path="school/students" element={<Guard perm="students.read"><Students /></Guard>} />
        <Route path="school/teachers" element={<Guard perm="teachers.read"><Teachers /></Guard>} />
        <Route path="school/subjects" element={<Guard perm="subjects.read"><Subjects /></Guard>} />
        <Route path="school/schedule" element={<Guard perm="subjects.read"><Schedule /></Guard>} />
        <Route path="school/attendance" element={<Guard perm="attendance.read"><Attendance /></Guard>} />
        <Route path="school/grades" element={<Guard perm="grades.read"><Grades /></Guard>} />
        <Route path="users" element={<Guard perm="users.read"><Users /></Guard>} />
        <Route path="roles" element={<Guard perm="roles.read"><Roles /></Guard>} />
        <Route path="settings" element={<Guard perm="settings.manage"><Placeholder title="Settings" /></Guard>} />
        <Route path="audit" element={<Guard perm="audit.read"><Placeholder title="Audit Log" /></Guard>} />
        <Route path="profile" element={<Profile />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
