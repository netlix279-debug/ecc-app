import { useEffect, useState } from 'react';
import { api } from '../api';
import { HARI, type Source } from '../resources';

export interface Option { value: string | number; label: string; group?: number | string; code?: string }
export type Lookups = Record<Source, Option[]>;

const empty: Lookups = { programs: [], levels: [], guru: [], ruang: [], hari: HARI.slice(1).map((l, i) => ({ value: i + 1, label: l })) };

/** Memuat data rujukan untuk dropdown. Gagal memuat satu sumber (mis. tanpa hak baca) tidak menghentikan halaman. */
export function useLookups(reload = 0): Lookups {
  const [data, setData] = useState<Lookups>(empty);
  useEffect(() => {
    const safe = <T,>(p: Promise<T>) => p.catch(() => null);
    Promise.all([
      safe(api<{ programs: { id: number; code: string; name: string }[] }>('/master/programs')),
      safe(api<{ items: { id: string; program_id: number; nama: string; status: string }[] }>('/master/level?pageSize=500')),
      safe(api<{ items: { id: string; nama: string; status: string }[] }>('/master/guru?pageSize=500')),
      safe(api<{ items: { id: string; kode: string; aktif: boolean }[] }>('/master/ruang?pageSize=500')),
    ]).then(([p, l, g, r]) =>
      setData({
        ...empty,
        programs: p?.programs.map((x) => ({ value: x.id, label: x.name, code: x.code })) ?? [],
        levels: l?.items.filter((x) => x.status === 'approved').map((x) => ({ value: x.id, label: x.nama, group: x.program_id })) ?? [],
        guru: g?.items.filter((x) => x.status === 'approved').map((x) => ({ value: x.id, label: x.nama })) ?? [],
        ruang: r?.items.filter((x) => x.aktif).map((x) => ({ value: x.id, label: x.kode })) ?? [],
      }),
    );
  }, [reload]);
  return data;
}
