import { useLocation } from 'react-router-dom';
import { MENU } from '../menu';

export default function Placeholder() {
  const { pathname } = useLocation();
  const item = MENU.flatMap((s) => s.items).find((i) => i.to === pathname);
  return (
    <div className="panel">
      <h2>{item?.label ?? 'Halaman'}</h2>
      <p className="muted">Modul ini belum dibuat{item?.phase ? ` dan dijadwalkan di ${item.phase}` : ''}. Menu dan hak aksesnya sudah aktif.</p>
    </div>
  );
}
