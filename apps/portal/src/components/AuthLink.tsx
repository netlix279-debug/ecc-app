import { Link } from 'react-router-dom';

/**
 * Tautan di bawah form masuk. Fokus input dipertahankan saat ditekan: tanpa ini, pesan "Wajib diisi" muncul ketika input
 * kehilangan fokus, tata letak bergeser, dan klik meleset dari tautannya.
 */
export default function AuthLink({ to, children }: { to: string; children: string }) {
  return <Link to={to} onMouseDown={(e) => e.preventDefault()}>{children}</Link>;
}
