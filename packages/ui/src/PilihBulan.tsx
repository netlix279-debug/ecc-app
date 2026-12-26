import { bulanSingkat, isiRentang, klikBulan, type RentangBulan } from '@ecc/shared';

/**
 * Kotak nama bulan untuk memilih satu atau beberapa bulan yang berurutan.
 * `mati`: bulan yang tidak bisa dipilih beserta alasannya. `boleh`: jumlah bulan yang ada harganya.
 */
export default function PilihBulan({ label, bulan, value, onChange, maks, tetap, mati = {}, boleh, error }: {
  label: string; bulan: string[]; value: RentangBulan; onChange: (r: RentangBulan) => void; maks: number;
  /** Bulan pertama sudah ditentukan dan selalu terpilih. */
  tetap?: boolean; mati?: Record<string, string>; boleh?: (jumlah: number) => boolean; error?: string;
}) {
  const dipilih = new Set(isiRentang(value));
  const aturan = { maks, tetap, boleh: (r: RentangBulan) => (boleh?.(r.jumlah) ?? true) && !isiRentang(r).some((b) => mati[b]) };
  return (
    <div className={'pb' + (error ? ' has-error' : '')} role="group" aria-label={label}>
      <div className="pb-grid">
        {bulan.map((b, i) => {
          const pilih = dipilih.has(b), alasan = mati[b] ?? (tetap && !pilih && boleh && !boleh(i + 1) ? 'Belum ada tarif' : undefined);
          return (
            <button key={b} type="button" className="pb-kotak" aria-pressed={pilih} disabled={!!alasan && !pilih} onClick={() => onChange(klikBulan(value, b, aturan))}>
              <b>{bulanSingkat(b).split(' ')[0]}</b><span>{alasan && !pilih ? alasan : b.slice(0, 4)}</span>
            </button>
          );
        })}
      </div>
      {error && <small className="field-error" role="alert">{error}</small>}
    </div>
  );
}
