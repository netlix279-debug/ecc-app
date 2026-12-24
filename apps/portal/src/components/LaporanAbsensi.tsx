import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { downloadCsv, tanggalPanjang, tgl, toCsv } from '@ecc/ui';
import { api } from '../api';
import type { Kelas } from './BerandaPeran';
import { BarisKosong } from './Kosong';
import Loading from './Loading';
import PilihTanggal, { hariIni } from './PilihTanggal';

interface Absen {
  siswa_id: string; nama: string; no_induk: string; program: string; level: string; guru: string; jam_mulai: string; status: 'izin' | 'sakit' | 'alpa'; catatan: string | null;
  berturut: number; tanggal_absen: string[];
}
interface Laporan { tanggal: string; libur: string | null; kelas: Kelas[]; tidak_masuk: Absen[] }
const LABEL = { izin: 'Izin', sakit: 'Sakit', alpa: 'Alpa' };
/** Batas sorotan dari pemilik: lebih dari 1 kali berturut-turut, atau lebih dari 2 kali dalam sebulan (30 hari). */
const beruntun = (r: Absen) => r.berturut > 1;
const sering = (r: Absen) => r.tanggal_absen.length > 2;
const perlu = (r: Absen) => beruntun(r) || sering(r);
const pendek = (iso: string) => tgl(iso).replace(/ \d{4}$/, '');

export default function LaporanAbsensi() {
  const [tanggal, setTanggal] = useState(hariIni());
  const [d, setD] = useState<Laporan | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let batal = false;
    setError('');
    api<Laporan>(`/akademik/absensi/laporan?tanggal=${tanggal}`).then((x) => { if (!batal) setD(x); }).catch((e) => { if (!batal) { setD(null); setError(e.message); } });
    return () => { batal = true; };
  }, [tanggal]);
  const kelas = d?.kelas ?? [];
  const jumlah = (k: 'hadir' | 'izin' | 'sakit' | 'alpa') => kelas.reduce((n, x) => n + x[k], 0);
  const belum = kelas.filter((k) => !k.terisi && !k.ditiadakan && !k.libur && k.peserta > 0);
  const absen = [...(d?.tidak_masuk ?? [])].sort((a, b) => Number(perlu(b)) - Number(perlu(a)) || b.berturut - a.berturut || b.tanggal_absen.length - a.tanggal_absen.length);
  const disorot = absen.filter(perlu).length;
  const ekspor = () => downloadCsv(`absensi-${tanggal}.csv`, toCsv(absen, [
    ['Tanggal', () => tanggal], ['No. induk', (r) => r.no_induk], ['Siswa', (r) => r.nama], ['Program', (r) => r.program], ['Level', (r) => r.level], ['Guru', (r) => r.guru], ['Status', (r) => LABEL[r.status]],
    ['Berturut-turut', (r) => r.berturut], ['Tidak masuk 30 hari', (r) => r.tanggal_absen.length], ['Perlu perhatian', (r) => (perlu(r) ? 'Ya' : '')]]));
  return (
    <section className="stack">
      <PilihTanggal value={tanggal} onChange={setTanggal} />
      {error && <p className="error" role="alert">{error}</p>}
      {!d ? !error && <Loading /> : (
        <>
          {d.libur && <p className="notice" role="status">{tanggalPanjang(d.tanggal)} libur: {d.libur}.</p>}
          <div className="stats ringkas">
            <div className="stat"><span className="muted">Hadir</span><strong>{jumlah('hadir')}</strong></div>
            <div className="stat"><span className="muted">Tidak masuk</span><strong>{absen.length}</strong><small className="muted">{absen.filter((r) => r.status === 'izin').length} izin, {absen.filter((r) => r.status === 'sakit').length} sakit, {absen.filter((r) => r.status === 'alpa').length} alpa</small></div>
            <div className="stat"><span className="muted">Perlu perhatian</span><strong>{disorot}</strong><small className="muted">sering tidak masuk</small></div>
            <div className="stat"><span className="muted">Kelas belum diisi</span><strong>{belum.length}</strong><small className="muted">dari {kelas.filter((k) => !k.ditiadakan && !k.libur).length} kelas</small></div>
          </div>
          <div className="panel stack">
            <div className="toolbar"><h2 style={{ margin: 0 }}>Siswa tidak masuk</h2>{absen.length > 0 && <button onClick={ekspor}><Download size={16} aria-hidden /> Ekspor CSV</button>}</div>
            {absen.length > 0 && <p className="muted" style={{ margin: 0 }}>Disorot bila tidak masuk 2 kali atau lebih berturut-turut, atau 3 kali atau lebih dalam 30 hari terakhir. Izin, sakit, dan alpa semuanya dihitung.</p>}
            <div className="scroll"><table data-kartu="Siswa,Kelas,Perhatian,Status">
              <thead><tr><th>Siswa</th><th>Kelas</th><th>Status</th><th>Perhatian</th><th>Tidak masuk 30 hari</th></tr></thead>
              <tbody>
                {absen.length === 0 && <BarisKosong kolom={5} judul={kelas.some((k) => k.terisi) ? 'Semua siswa hadir' : 'Belum ada absensi pada tanggal ini'} />}
                {absen.map((r) => (
                  <tr key={r.siswa_id + r.program + r.jam_mulai} className={perlu(r) ? 'sorot' : ''}>
                    <td><span>{r.nama}<br /><small className="muted">{r.no_induk}</small></span></td>
                    <td><span>{r.program} {r.level}<br /><small className="muted">{r.jam_mulai}, {r.guru}</small></span></td>
                    <td><span className={`status ${r.status === 'alpa' ? 'rejected' : 'pending'}`}>{LABEL[r.status]}</span></td>
                    <td><span>{beruntun(r) && <span className="status sorotan">{r.berturut}x berturut-turut</span>}{sering(r) && <span className="status sorotan">{r.tanggal_absen.length}x dalam 30 hari</span>}{!perlu(r) && '-'}</span></td>
                    <td><span>{r.tanggal_absen.length}x<br /><small className="muted">{r.tanggal_absen.map(pendek).join(', ')}</small></span></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
          <div className="panel stack">
            <h2 style={{ margin: 0 }}>Rekap per kelas</h2>
            <div className="scroll"><table data-kartu="Kelas,Jam,Absensi">
              <thead><tr><th>Kelas</th><th>Jam</th><th>Guru</th><th>Hadir</th><th>Izin</th><th>Sakit</th><th>Alpa</th><th>Absensi</th></tr></thead>
              <tbody>
                {kelas.length === 0 && <BarisKosong kolom={8} judul="Tidak ada kelas pada tanggal ini" />}
                {kelas.map((k) => (
                  <tr key={k.jadwal_id}><td>{k.program} {k.level}</td><td className="nw">{k.jam_mulai}-{k.jam_selesai}</td><td>{k.guru}</td><td>{k.hadir}</td><td>{k.izin}</td><td>{k.sakit}</td><td>{k.alpa}</td>
                    <td>{k.terisi ? <span className="status approved">Terisi</span> : k.ditiadakan ? <span className="status">Ditiadakan</span> : k.libur ? <span className="status">Libur</span> : k.peserta === 0 ? <span className="status">Belum ada siswa</span> : <span className="status pending">Belum diisi</span>}</td></tr>
                ))}
              </tbody>
            </table></div>
          </div>
        </>
      )}
    </section>
  );
}
