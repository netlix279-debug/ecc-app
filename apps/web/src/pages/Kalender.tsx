import { useLocation } from 'react-router-dom';
import { Kalender, type EntriKalender } from '@ecc/ui';
import { api } from '../api';

/** Kalender siswa: libur, kegiatan, dan kelasnya sendiri, lengkap dengan keterangan masuk atau libur. */
export default function KalenderPage() {
  const { search } = useLocation();
  const muat = async (dari: string, sampai: string) => (await api<{ items: EntriKalender[] }>(`/kalender?dari=${dari}&sampai=${sampai}`)).items;
  return <Kalender key={search} awal={new URLSearchParams(search).get('tanggal')} muat={muat} bukaKelas />;
}
