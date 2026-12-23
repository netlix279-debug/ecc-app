import { useId } from 'react';
import { Banknote, Landmark, QrCode } from 'lucide-react';
import { METODE_BAYAR, METODE_LABEL, type MetodeBayar } from '@ecc/shared';

const IKON = { tunai: Banknote, qris: QrCode, transfer: Landmark };

/** Pilihan cara bayar: tunai, QRIS, atau transfer. Dipakai pendaftaran, pembayaran tagihan siswa, dan pencatatan staf. */
export default function PilihMetode({ value, onChange, label = 'Cara bayar', error, required = true }: {
  value: string; onChange: (m: MetodeBayar) => void; label?: string; error?: string; required?: boolean;
}) {
  const id = useId();
  return (
    <div className={'field metode' + (error && !value ? ' has-error' : '')} role="radiogroup" aria-labelledby={id}>
      <span id={id} className="metode-label">{label}</span>
      <div className="metode-opsi">
        {METODE_BAYAR.map((m) => {
          const Ikon = IKON[m];
          return (
            <label key={m}>
              <input type="radio" name="metode" value={m} required={required} checked={value === m} onChange={() => onChange(m)} aria-invalid={error && !value ? true : undefined} />
              <span><Ikon size={20} aria-hidden />{METODE_LABEL[m]}</span>
            </label>
          );
        })}
      </div>
      {error && !value && <small className="field-error" role="alert">{error}</small>}
    </div>
  );
}
