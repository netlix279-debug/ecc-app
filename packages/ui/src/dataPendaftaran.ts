import { useCallback, useEffect, useState } from 'react';
import type { JadwalPublik } from './JadwalLevel';
import type { RegInfo } from './RegistrasiForm';
import type { BiayaResp, Pick } from './RingkasanBiaya';

type Api = <T>(path: string) => Promise<T>;

/** Sumber data formulir pendaftaran. Dipakai portal dan web publik supaya program, level, jadwal, dan biayanya selalu sama. */
export function useDataPendaftaran(api: Api) {
  const [info, setInfo] = useState<RegInfo | null>(null);
  const [jadwal, setJadwal] = useState<JadwalPublik[]>();
  const [error, setError] = useState('');
  const muat = useCallback(() => {
    setError('');
    api<RegInfo>('/public/info').then(setInfo).catch((e) => setError((e as Error).message));
    // tanpa jadwal pun formulir tetap bisa diisi, jadi kegagalannya diabaikan
    api<{ programs: { jadwal: JadwalPublik[] }[] }>('/public/program').then((r) => setJadwal(r.programs.flatMap((p) => p.jadwal))).catch(() => {});
  }, [api]);
  useEffect(muat, [muat]);
  const loadBiaya = (p: Pick[]) => api<BiayaResp>(`/public/biaya?picks=${p.map((x) => `${x.program_id}:${x.level_id}`).join(',')}`);
  return { info, jadwal, loadBiaya, error, muat };
}
