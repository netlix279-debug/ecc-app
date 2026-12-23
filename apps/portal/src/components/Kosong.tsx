import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface Props { judul: string; children?: ReactNode; tombol?: string; ke?: string; onClick?: () => void }
/** Keadaan kosong: arti kosongnya dan satu langkah berikutnya. */
export default function Kosong({ judul, children, tombol, ke, onClick }: Props) {
  return (
    <div className="kosong">
      <strong>{judul}</strong>{children && <p>{children}</p>}
      {tombol && (ke ? <Link className="btn-buka" to={ke}>{tombol}</Link> : <button type="button" className="primary" onClick={onClick}>{tombol}</button>)}
    </div>
  );
}
/** Sama, untuk di dalam tabel. */
export const BarisKosong = ({ kolom, ...p }: Props & { kolom: number }) => <tr className="baris-kosong"><td colSpan={kolom}><Kosong {...p} /></td></tr>;
