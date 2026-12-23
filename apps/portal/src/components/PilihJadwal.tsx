import { HARI } from '../resources';

export interface OpsiJadwal {
  id: string; hari: number; jam_mulai: string; jam_selesai: string; tanggal_mulai: string; tanggal_selesai: string;
  guru: string; ruang: string; kapasitas: number | null; terisi: number;
}
const tgl = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
export const jadwalLabel = (j: OpsiJadwal) => `${HARI[j.hari]} ${j.jam_mulai}-${j.jam_selesai}`;

/** Daftar jadwal satu level. Jadwal penuh tidak bisa dipilih, kecuali memang sudah diikuti siswa ini (`semula`). */
export default function PilihJadwal({ opsi, dipilih, semula = [], onChange }: { opsi: OpsiJadwal[]; dipilih: string[]; semula?: string[]; onChange: (ids: string[]) => void }) {
  return (
    <>
      {opsi.map((j) => {
        const penuh = j.kapasitas !== null && j.terisi >= j.kapasitas && !semula.includes(j.id);
        return (
          <label key={j.id} className="check">
            <input type="checkbox" disabled={penuh} checked={dipilih.includes(j.id)} onChange={(e) => onChange(e.target.checked ? [...dipilih, j.id] : dipilih.filter((x) => x !== j.id))} />
            <span><strong>{jadwalLabel(j)}</strong> · {j.guru} · Ruang {j.ruang} · {penuh ? 'penuh ' : 'terisi '}{j.terisi}{j.kapasitas !== null && `/${j.kapasitas}`}
              <br /><small className="muted">{tgl(j.tanggal_mulai)} s.d. {tgl(j.tanggal_selesai)}</small></span>
          </label>
        );
      })}
    </>
  );
}
