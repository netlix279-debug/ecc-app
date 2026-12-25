const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
/** Tanggal di zona WIB, juga untuk pengguna yang jamnya diatur ke zona lain. */
const wib = (v: string | Date) => new Date(new Date(v).getTime() + 7 * 36e5).toISOString();

/** "24 Apr 2027". Menerima tanggal (YYYY-MM-DD) atau waktu lengkap; kosong menjadi "-". */
export function tgl(v: string | Date | null | undefined): string {
  if (!v) return '-';
  const iso = typeof v === 'string' && v.length === 10 ? v : wib(v);
  return `${Number(iso.slice(8, 10))} ${BLN[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}
/** "24 Apr 2027, 13.05" */
export const tglJam = (v: string | Date | null | undefined): string => (v ? `${tgl(v)}, ${wib(v).slice(11, 16).replace(':', '.')}` : '-');

/** Selisih hari dari hari ini (WIB): negatif = sudah lewat. */
export const selisihHari = (iso: string): number => Math.round((Date.parse(iso.slice(0, 10)) - Date.parse(wib(new Date()).slice(0, 10))) / 864e5);

/** Keterangan jatuh tempo: "lewat 13 hari", "hari ini", "5 hari lagi". Kosong bila masih lebih dari seminggu. */
export function ketTempo(iso: string): string {
  const n = selisihHari(iso);
  return n < 0 ? `lewat ${-n} hari` : n === 0 ? 'hari ini' : n <= 7 ? `${n} hari lagi` : '';
}

export const rupiah = (n: number): string => (Math.round(n) < 0 ? '-' : '') + 'Rp ' + Math.abs(Math.round(n)).toLocaleString('id-ID');
