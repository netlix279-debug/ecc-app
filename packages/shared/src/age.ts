/** Umur penuh (tahun) pada tanggal `today`. `iso` = YYYY-MM-DD; kosong atau tidak valid mengembalikan NaN. */
export function ageOf(iso: string, today = new Date()): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return NaN;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  let a = today.getFullYear() - y;
  if (today.getMonth() + 1 < mo || (today.getMonth() + 1 === mo && today.getDate() < d)) a--;
  return a;
}
/** Di bawah 18 tahun wajib punya data wali. Tanggal belum diisi dianggap dewasa (wali tidak ditampilkan dulu). */
export const isMinor = (iso: string) => { const a = ageOf(iso); return !Number.isNaN(a) && a < 18; };
