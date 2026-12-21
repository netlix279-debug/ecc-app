import { useEffect, useState } from 'react';
import { api } from './api';

let cache: Promise<{ kontak_wa: string; info_pembayaran: string }> | null = null;
/** Info publik (nomor WhatsApp admin dan petunjuk pembayaran). Diambil sekali per sesi; gagal memuat tidak mengganggu halaman. */
export function usePublicInfo() {
  const [d, setD] = useState<{ kontak_wa: string; info_pembayaran: string } | null>(null);
  useEffect(() => {
    cache ??= api<{ kontak_wa?: string; info_pembayaran?: string }>('/public/info').then((x) => ({ kontak_wa: x.kontak_wa ?? '', info_pembayaran: x.info_pembayaran ?? '' }));
    let alive = true;
    cache.then((x) => alive && setD(x)).catch(() => { cache = null; });
    return () => { alive = false; };
  }, []);
  return d;
}
export const waLink = (nomor: string, teks: string) => `https://wa.me/${nomor.replace(/\D/g, '')}?text=${encodeURIComponent(teks)}`;
