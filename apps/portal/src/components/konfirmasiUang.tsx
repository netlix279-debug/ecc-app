import { METODE_LABEL, type MetodeBayar } from '@ecc/shared';
import { RingkasUang, rupiah as rp, type BarisUang, type RingkasUangProps } from '@ecc/ui';
import { ui } from './Ui';

/** Popup sebelum tagihan dibuat atau diubah, atau uang dicatat. Semua tombol yang mengubah uang memakai ini (permintaan pemilik). */
export const konfirmasiUang = ({ title, confirmLabel, danger, ...isi }: RingkasUangProps & { title: string; confirmLabel: string; danger?: boolean }) =>
  ui.confirm({ title, confirmLabel, danger, message: <RingkasUang {...isi} /> });

/** Baris penutup: total tagihan, uang yang diterima sekarang, cara bayarnya, dan sisanya. */
export const barisBayar = (total: number, diterima: number, metode?: string | null): BarisUang[] => [
  ['Total tagihan', rp(total), true], ['Diterima sekarang', rp(diterima)],
  diterima > 0 && !!metode && ['Cara bayar', METODE_LABEL[metode as MetodeBayar] ?? metode], ['Sisa', rp(Math.max(0, total - diterima)), true],
];
