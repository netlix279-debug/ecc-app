import { useAuth } from '../auth';

export default function Dashboard() {
  const { user, allowed } = useAuth();
  return (
    <div className="panel">
      <h2>Halo, {user?.name}</h2>
      <p className="muted">
        Ringkasan {allowed('dashboard_keuangan', 'read') ? 'keuangan dan siswa' : 'siswa'} akan tampil di sini (Fase 8).
        Gunakan menu di sebelah kiri untuk berpindah modul.
      </p>
    </div>
  );
}
