import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ui } from './Ui';

interface Props {
  ikon: LucideIcon;
  /** Nama aksi: teks saat kursor diarahkan, dibaca pembaca layar, dan tampil di samping ikon pada HP. */
  label: string;
  /** Popup klarifikasi sebelum aksi dijalankan. Hanya aksi yang sekadar menampilkan data (Lihat) yang boleh tanpa ini. */
  tanya?: { judul: string; isi?: ReactNode; tombol?: string };
  bahaya?: boolean;
  disabled?: boolean;
  onClick: () => unknown;
}

/** Tombol aksi di baris tabel: ikon saja agar tabel ringkas, dengan popup klarifikasi untuk mencegah salah klik. */
export default function Aksi({ ikon: Ikon, label, tanya, bahaya, disabled, onClick }: Props) {
  const klik = async () => {
    if (tanya && !(await ui.confirm({ title: tanya.judul, message: tanya.isi, confirmLabel: tanya.tombol ?? label, danger: bahaya }))) return;
    onClick();
  };
  return (
    <button type="button" className={'aksi' + (bahaya ? ' bahaya' : '')} title={label} disabled={disabled} onClick={klik}>
      <Ikon size={18} aria-hidden /><span className="aksi-label">{label}</span>
    </button>
  );
}
