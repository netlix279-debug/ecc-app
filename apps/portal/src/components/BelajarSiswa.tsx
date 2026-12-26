import { tgl } from '@ecc/ui';
import { useEffect, useState } from 'react';
import { api } from '../api';
import Loading from './Loading';

interface Program { id: string; program: string; level: string; aktif: boolean }
interface Absen extends Program { hadir: number; izin: number; sakit: number; alpa: number; total: number; terakhir: { tanggal: string; status: string }[] }
interface Nilai extends Program { komponen: { nama: string; bobot: number; nilai: number | null }[] }
const KATA: Record<string, string> = { hadir: 'Hadir', izin: 'Izin', sakit: 'Sakit', alpa: 'Alpa' };
const judul = (x: Program) => <p style={{ margin: 0 }}><strong>{x.program}</strong> - {x.level}{!x.aktif && <span className="muted"> (tidak aktif)</span>}</p>;

/** Kehadiran dan nilai seorang siswa per program. Bagian yang bukan hak pembacanya bernilai null dan tidak ditampilkan. */
export default function BelajarSiswa({ siswaId }: { siswaId: string }) {
  const [d, setD] = useState<{ absensi: Absen[] | null; nilai: Nilai[] | null } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api<{ absensi: Absen[] | null; nilai: Nilai[] | null }>(`/akademik/siswa/${siswaId}/belajar`).then(setD).catch((e) => setError(e.message)); }, [siswaId]);
  if (!d) return error ? <p className="error" role="alert">{error}</p> : <Loading />;
  return (
    <>
      {d.absensi && <>
        <h3>Kehadiran</h3>
        {d.absensi.length === 0 && <p className="muted" style={{ margin: 0 }}>Belum ada program.</p>}
        {d.absensi.map((a) => (
          <div className="card-lite" key={a.id}>
            {judul(a)}
            {a.total === 0 ? <p className="muted">Belum ada absensi.</p> : <>
              <p>Hadir <strong>{a.hadir} dari {a.total} pertemuan</strong> ({Math.round((a.hadir / a.total) * 100)}%). Izin {a.izin}, sakit {a.sakit}, alpa {a.alpa}.</p>
              <p className="muted">Terakhir: {a.terakhir.map((x) => `${tgl(x.tanggal)} ${KATA[x.status]?.toLowerCase() ?? x.status}`).join(', ')}</p>
            </>}
          </div>
        ))}
      </>}
      {d.nilai && <>
        <h3>Nilai</h3>
        {d.nilai.length === 0 && <p className="muted" style={{ margin: 0 }}>Belum ada program.</p>}
        {d.nilai.map((n) => (
          <div className="card-lite" key={n.id}>
            {judul(n)}
            {n.komponen.length === 0 ? <p className="muted">Komponen nilai level ini belum diatur.</p>
              : <table className="ringkas"><thead><tr><th>Komponen</th><th>Bobot</th><th>Nilai</th></tr></thead>
                <tbody>{n.komponen.map((k) => <tr key={k.nama}><td>{k.nama}</td><td>{k.bobot}%</td><td>{k.nilai ?? <span className="muted">Belum diisi</span>}</td></tr>)}</tbody></table>}
          </div>
        ))}
      </>}
    </>
  );
}
