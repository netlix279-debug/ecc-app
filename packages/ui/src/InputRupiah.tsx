import { useLayoutEffect, useRef, useState, type InputHTMLAttributes } from 'react';

const digit = (s: string) => s.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
const ribuan = (d: string) => d.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Isian rupiah: titik ribuan muncul selama mengetik. Nilai yang diterima dan dikirim hanya angkanya ("1500000"), kosong = "". */
export default function InputRupiah({ value, onChange, min = 0, max, onBlur, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'min' | 'max' | 'type'> & {
  value: string | number | null | undefined; onChange: (angka: string) => void; min?: number; max?: number;
}) {
  const ref = useRef<HTMLInputElement>(null);
  // jumlah angka di kanan kursor, supaya kursor tidak melompat saat titiknya bergeser
  const kanan = useRef<number | null>(null);
  // selama angka depan sedang diganti (50.000 -> 0.000 -> 10.000), nol di depan dipertahankan sampai kursor keluar
  const [mentah, setMentah] = useState<string | null>(null);
  const angka = digit(String(value ?? ''));
  const tampil = ribuan(mentah !== null && digit(mentah) === angka ? mentah : angka);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || kanan.current === null) return;
    let i = el.value.length, n = kanan.current;
    while (i > 0 && n > 0) if (/\d/.test(el.value[--i]!)) n--;
    kanan.current = null;
    if (document.activeElement === el) el.setSelectionRange(i, i);
  });
  return (
    <input {...rest} ref={ref} type="text" inputMode="numeric" autoComplete="off" data-kind="rupiah" data-min={min} data-max={max} value={tampil}
      onBlur={(e) => { setMentah(null); onBlur?.(e); }}
      onChange={(e) => { const el = e.target; const n = el.value.slice(el.selectionStart ?? el.value.length).replace(/\D/g, '').length; kanan.current = n; setMentah(n > 0 ? el.value.replace(/\D/g, '') : null); onChange(digit(el.value)); }} />
  );
}
