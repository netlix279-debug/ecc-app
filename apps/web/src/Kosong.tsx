import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/** Halaman tanpa data: arti kosongnya dan satu langkah berikutnya. */
export default function Kosong({ judul, children, ke, tombol }: { judul: string; children: ReactNode; ke?: string; tombol?: string }) {
  return <div className="kosong"><strong>{judul}</strong><p>{children}</p>{ke && tombol && <Link className="btn-link" to={ke}>{tombol}</Link>}</div>;
}
