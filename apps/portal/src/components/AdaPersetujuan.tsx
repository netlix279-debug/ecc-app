import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { alamatSetuju, PERSETUJUAN, type JenisSetuju } from '../persetujuan';
import { useAntrean } from './antrean';

/** Baris di halaman modul bila ada yang menunggu keputusan pengguna ini. Keputusannya sendiri diambil di halaman Persetujuan. `isi` misalnya "pengajuan cuti". */
export default function AdaPersetujuan({ jenis, isi }: { jenis: JenisSetuju; isi: string }) {
  const auth = useAuth();
  const antrean = useAntrean();
  const t = PERSETUJUAN.find((x) => x.key === jenis)!;
  const n = antrean?.[t.antrean] ?? 0;
  if (!n || !t.visible(auth)) return null;
  return <div className="jenis-bar ada-setuju"><span>{n} {isi} menunggu keputusan Anda.</span><Link className="btn-buka" to={alamatSetuju(jenis)}>Buka Persetujuan</Link></div>;
}
