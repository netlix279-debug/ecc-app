import { ChevronLeft, ChevronRight } from 'lucide-react';
import { InputTanggal, tanggalPanjang } from '@ecc/ui';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const hariIni = () => iso(new Date());
const geser = (tanggal: string, n: number) => { const [y, m, d] = tanggal.split('-').map(Number); return iso(new Date(y!, m! - 1, d! + n)); };

/** Pemilih tanggal dengan tombol hari sebelum dan sesudahnya. Tidak bisa melewati hari ini. */
export default function PilihTanggal({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const kini = hariIni();
  return (
    <div className="panel pilih-tanggal">
      <button className="icon-btn" aria-label="Hari sebelumnya" onClick={() => onChange(geser(value, -1))}><ChevronLeft size={20} /></button>
      <InputTanggal aria-label="Tanggal" required value={value} max={kini} onChange={(e) => { const v = e.target.value; if (v && v >= '2000-01-01' && v <= kini) onChange(v); }} />
      <button className="icon-btn" aria-label="Hari berikutnya" disabled={value >= kini} onClick={() => onChange(geser(value, 1))}><ChevronRight size={20} /></button>
      <strong>{tanggalPanjang(value)}{value === kini && ' (hari ini)'}</strong>
      {value !== kini && <button onClick={() => onChange(kini)}>Hari ini</button>}
    </div>
  );
}
