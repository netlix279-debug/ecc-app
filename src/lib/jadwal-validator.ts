export interface RentangJadwal {
  id?: string;
  guruId: string;
  hari: string;
  jamMulai: string; // Format "HH:mm", contoh "14:00"
  jamSelesai: string; // Format "HH:mm", contoh "15:30"
}

function keMenit(jam: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(jam.trim());
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  return hh * 60 + mm;
}

export function cekKonflikJadwalGuru(
  kandidat: RentangJadwal,
  jadwalTerdaftar: RentangJadwal[]
): { konflik: boolean; pesan?: string; jadwalBentrok?: RentangJadwal } {
  const mulaiBaru = keMenit(kandidat.jamMulai);
  const selesaiBaru = keMenit(kandidat.jamSelesai);

  if (mulaiBaru === null || selesaiBaru === null) {
    return {
      konflik: true,
      pesan: "Format jam harus HH:mm (contoh: 09:00 atau 14:30).",
    };
  }

  if (selesaiBaru <= mulaiBaru) {
    return {
      konflik: true,
      pesan: "Jam selesai harus lebih besar dari jam mulai.",
    };
  }

  for (const existing of jadwalTerdaftar) {
    if (kandidat.id && existing.id === kandidat.id) continue;
    if (existing.guruId !== kandidat.guruId) continue;
    if (existing.hari !== kandidat.hari) continue;

    const mulaiLama = keMenit(existing.jamMulai);
    const selesaiLama = keMenit(existing.jamSelesai);
    if (mulaiLama === null || selesaiLama === null) continue;

    // Dua rentang [mulaiBaru, selesaiBaru) dan [mulaiLama, selesaiLama) bertabrakan jika:
    const tumpangTindih = mulaiBaru < selesaiLama && selesaiBaru > mulaiLama;
    if (tumpangTindih) {
      return {
        konflik: true,
        jadwalBentrok: existing,
        pesan: `Konflik jadwal guru pada hari ${existing.hari} (${existing.jamMulai} - ${existing.jamSelesai}).`,
      };
    }
  }

  return { konflik: false };
}