import { useEffect, useState } from 'react';
import { api } from '../api';
import Loading from './Loading';
import PilihJadwal, { jadwalLabel, type OpsiJadwal } from './PilihJadwal';
import { ui } from './Ui';

/** Jadwal yang diikuti siswa pada satu program aktif; bisa diisi belakangan atau dipindah oleh yang mengurus data siswa. */
export default function JadwalSiswa({ enrollmentId, judul, version }: { enrollmentId: string; judul: string; version: number }) {
  const [d, setD] = useState<{ opsi: OpsiJadwal[]; dipilih: string[] } | null>(null);
  const [edit, setEdit] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api<{ opsi: OpsiJadwal[]; dipilih: string[] }>(`/siswa/enrollments/${enrollmentId}/jadwal`).then(setD).catch((e) => setError(e.message));
  useEffect(() => { setEdit(null); load(); }, [enrollmentId, version]);
  if (!d) return error ? <p className="error" role="alert">{error}</p> : <Loading />;
  const simpan = async () => {
    setBusy(true); setError('');
    try {
      await api(`/siswa/enrollments/${enrollmentId}/jadwal`, { method: 'PUT', body: JSON.stringify({ jadwal_ids: edit }) });
      await load(); setEdit(null); ui.toast('Jadwal siswa disimpan.');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="card-lite" role="group" aria-label={`Jadwal ${judul}`}>
      <p><strong>{judul}</strong></p>
      {edit ? <PilihJadwal opsi={d.opsi} dipilih={edit} semula={d.dipilih} onChange={setEdit} />
        : <p className="muted">{d.opsi.length === 0 ? 'Belum ada jadwal aktif untuk level ini.' : d.dipilih.length ? d.opsi.filter((j) => d.dipilih.includes(j.id)).map((j) => `${jadwalLabel(j)} (${j.guru})`).join(', ') : 'Jadwal belum dipilih.'}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {d.opsi.length > 0 && <div className="actions">{edit
        ? <><button className="primary" disabled={busy} onClick={simpan}>Simpan</button><button disabled={busy} onClick={() => { setEdit(null); setError(''); }}>Batal</button></>
        : <button onClick={() => setEdit(d.dipilih)}>{d.dipilih.length ? 'Ubah jadwal' : 'Pilih jadwal'}</button>}</div>}
    </div>
  );
}
