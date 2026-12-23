export interface JadwalPublik { level_id: string; level: string; hari: number; jam_mulai: string; jam_selesai: string }
const HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

/** Daftar hari dan jam kelas, digabung per jam: "Senin dan Kamis 13.00-14.30". */
export default function JadwalLevel({ jadwal }: { jadwal: JadwalPublik[] }) {
  const perJam = new Map<string, number[]>();
  for (const j of jadwal) {
    const jam = `${j.jam_mulai}-${j.jam_selesai}`.replace(/:/g, '.');
    const h = perJam.get(jam) ?? [];
    if (!h.includes(j.hari)) h.push(j.hari);
    perJam.set(jam, h);
  }
  const hari = (h: number[]) => { const n = [...h].sort((a, b) => a - b).map((x) => HARI[x]); return n.length > 1 ? `${n.slice(0, -1).join(', ')} dan ${n.at(-1)}` : n[0]; };
  return <ul className="jadwal-level">{[...perJam].sort(([a], [b]) => a.localeCompare(b)).map(([jam, h]) => <li key={jam}><span>{hari(h)}</span><b>{jam}</b></li>)}</ul>;
}
