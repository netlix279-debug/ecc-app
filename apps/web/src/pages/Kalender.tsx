import { useLocation } from 'react-router-dom';
import { Kalender, type EntriKalender, type TipeKalender } from '@ecc/ui';
import { api } from '../api';

const PUBLIK: TipeKalender[] = ['libur', 'kegiatan'];
const SISWA: TipeKalender[] = ['libur', 'kegiatan', 'kelas'];

/** Publik: libur dan kegiatan yang dibuka untuk umum. Siswa: ditambah kelasnya sendiri, lengkap dengan keterangan masuk atau libur. */
export default function KalenderPage({ publik = false }: { publik?: boolean }) {
  const { search } = useLocation();
  const muat = async (dari: string, sampai: string) => (await api<{ items: EntriKalender[] }>(`${publik ? '/public/kalender' : '/kalender'}?dari=${dari}&sampai=${sampai}`)).items;
  return <Kalender key={search} tipe={publik ? PUBLIK : SISWA} awal={new URLSearchParams(search).get('tanggal')} muat={muat} />;
}
