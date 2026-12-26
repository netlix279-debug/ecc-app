/** Pilihan bulan yang berurutan: bulan pertama (YYYY-MM) dan banyaknya. */
export interface RentangBulan { mulai: string; jumlah: number }

const NAMA = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const urut = (b: string) => Number(b.slice(0, 4)) * 12 + Number(b.slice(5, 7)) - 1;
const dariUrut = (n: number) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
/** Bulan (YYYY-MM) setelah digeser n bulan. */
export const geserBulan = (b: string, n: number) => dariUrut(urut(b) + n);
/** "Jan 2027" */
export const bulanSingkat = (b: string) => `${NAMA[Number(b.slice(5, 7)) - 1]} ${b.slice(0, 4)}`;
export const isiRentang = (r: RentangBulan) => Array.from({ length: r.jumlah }, (_, i) => geserBulan(r.mulai, i));

/**
 * Rentang baru setelah satu kotak bulan diklik. Bulannya selalu berurutan dan paling sedikit satu.
 * Klik di luar rentang memperpanjangnya; klik ujungnya melepas bulan itu; klik di tengahnya memotong sampai bulan itu.
 * `tetap`: bulan pertama tidak bisa diganti. Bila tidak tetap dan rentangnya tidak bisa diperpanjang sampai sana, pilihan dimulai lagi dari bulan yang diklik.
 */
export function klikBulan(kini: RentangBulan, klik: string, o: { maks: number; tetap?: boolean; boleh?: (r: RentangBulan) => boolean }): RentangBulan {
  const a = urut(kini.mulai), b = a + kini.jumlah - 1, k = urut(klik);
  const boleh = (r: RentangBulan) => r.jumlah >= 1 && r.jumlah <= o.maks && (o.boleh?.(r) ?? true);
  const satu = { mulai: klik, jumlah: 1 };
  if (k >= a && k <= b) {
    if (k === a) return kini.jumlah > 1 && !o.tetap ? { mulai: geserBulan(kini.mulai, 1), jumlah: kini.jumlah - 1 } : { mulai: kini.mulai, jumlah: 1 };
    let jumlah = k === b ? k - a : k - a + 1;
    while (jumlah > 1 && !boleh({ mulai: kini.mulai, jumlah })) jumlah--;
    return { mulai: kini.mulai, jumlah };
  }
  const baru = k > b ? { mulai: kini.mulai, jumlah: k - a + 1 } : { mulai: klik, jumlah: b - k + 1 };
  if (o.tetap) return k > b && boleh(baru) ? baru : kini;
  return boleh(baru) ? baru : satu;
}
