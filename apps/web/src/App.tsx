import { ROLES } from '@ecc/shared';

export default function App() {
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 24 }}>
      <h1>ECC Pendaftaran dan Siswa</h1>
      <p>Fase 0: fondasi. Peran terdaftar: {ROLES.join(', ')}.</p>
    </main>
  );
}
