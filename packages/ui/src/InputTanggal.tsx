import type { InputHTMLAttributes } from 'react';
import { tgl } from './format';

/** Isian tanggal yang terbaca "25 Des 2026" di semua browser. `Field` memakainya otomatis untuk `<input type="date">`. */
export default function InputTanggal(props: InputHTMLAttributes<HTMLInputElement>) {
  const isi = typeof props.value === 'string' ? props.value : '';
  return <span className="tgl-isi" data-teks={isi ? tgl(isi) : 'Pilih tanggal'} data-kosong={isi ? undefined : ''}><input {...props} type="date" /></span>;
}
