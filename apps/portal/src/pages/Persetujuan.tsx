import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import Loading from '../components/Loading';
import { useAntrean } from '../components/antrean';
import { tabSetuju, type JenisSetuju } from '../persetujuan';
import Approvals from './Approvals';
import { DaftarKoreksi } from '../components/Koreksi';
import { CutiMenunggu } from './Cuti';
import { PayrollMenunggu } from './Payroll';
import { PengeluaranMenunggu } from './Pengeluaran';
import PerubahanSiswa from './PerubahanSiswa';
import Pesan from './Pesan';
import Registrasi from './Registrasi';
import { KlaimQueue } from './Tagihan';
import { OpnameMenunggu } from './StockOpname';
import { UsulanMenunggu } from './Tarif';
import { SelisihMenunggu } from './TutupBuku';

const ISI: Record<JenisSetuju, () => ReactNode> = {
  registrasi: () => <Registrasi menunggu />,
  bayar: () => <KlaimQueue />,
  pengeluaran: () => <PengeluaranMenunggu />,
  payroll: () => <PayrollMenunggu />,
  koreksi: () => <DaftarKoreksi menunggu />,
  selisih: () => <SelisihMenunggu />,
  siswa: () => <PerubahanSiswa />,
  cuti: () => <CutiMenunggu />,
  master: () => <Approvals />,
  opname: () => <OpnameMenunggu />,
  pesan: () => <Pesan jenis="umum" menunggu />,
  pengingat: () => <Pesan jenis="tagihan" menunggu />,
  tarif: () => <UsulanMenunggu />,
};

/** Satu tempat untuk semua yang menunggu keputusan, satu tab per jenis. Tanpa `?jenis=` terbuka jenis pertama yang ada isinya. */
export default function Persetujuan() {
  const auth = useAuth();
  const antrean = useAntrean();
  const [sp, setSp] = useSearchParams();
  const tabs = tabSetuju(auth);
  const tab = tabs.find((t) => t.key === sp.get('jenis'));
  // jumlahnya gagal dimuat bukan alasan halaman ini tertahan
  const [tunggu, setTunggu] = useState(true);
  useEffect(() => { const t = setTimeout(() => setTunggu(false), 3000); return () => clearTimeout(t); }, []);
  const awal = tabs.find((t) => (antrean?.[t.antrean] ?? 0) > 0) ?? tabs[0]!;
  const siap = !!antrean || !tunggu;
  useEffect(() => { if (!tab && siap) setSp({ jenis: awal.key }, { replace: true }); }, [tab, siap, awal.key, setSp]);
  if (!tab) return <Loading />;
  return (
    <section className="stack">
      {tabs.length > 1 && <div className="tabs semua" role="tablist" aria-label="Jenis persetujuan">
        {tabs.map((t) => { const n = antrean?.[t.antrean] ?? 0; return <button key={t.key} role="tab" aria-selected={t === tab} className={t === tab ? 'active' : ''} onClick={() => setSp({ jenis: t.key })}>{t.label}{n > 0 && <span className="jml menunggu" aria-label={`${n} menunggu`}>{n}</span>}</button>; })}
      </div>}
      <div className="stack" key={tab.key}>{ISI[tab.key]()}</div>
    </section>
  );
}
