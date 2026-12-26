import { ROLE_LABEL, TUGAS_UJIAN, type Role, type TugasUjian } from '@ecc/shared';
import { Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useForm } from '../form';
import Aksi from './Aksi';
import Field from './Field';
import Loading from './Loading';
import { ui } from './Ui';

export interface Petugas { id: string; user_id: string; nama: string; tugas: TugasUjian; naskah: number; selesai: boolean; ditandai_oleh: string | null; menunjuk_sendiri: boolean; dinilai: number; guru_kelas: boolean; cuti: boolean }
interface Data { items: Petugas[]; canWrite: boolean; aktif: boolean; selesai: boolean }
interface Pilihan { id: string; nama: string; roles: Role[]; bentrok: string | null }

/** Pembuat soal, penguji, dan pengawas satu ujian. Nominal insentifnya tidak pernah tampil di sini. */
export default function PetugasUjian({ u, onChanged }: { u: { id: string; nama: string; peserta: number }; onChanged: () => void }) {
  const [d, setD] = useState<Data | null>(null);
  const [orang, setOrang] = useState<Pilihan[]>([]);
  const [error, setError] = useState('');
  const fm = useForm(), awal = { tugas: '', user_id: '', naskah: '1' };
  const [f, setF] = useState(awal);
  const muat = useCallback(() => {
    api<Data>(`/akademik/ujian/${u.id}/petugas`).then((x) => { setD(x); setError(''); if (x.canWrite) api<{ items: Pilihan[] }>(`/akademik/ujian/${u.id}/petugas/pilihan`).then((y) => setOrang(y.items)).catch(() => {}); }).catch((e) => setError(e.message));
  }, [u.id]);
  useEffect(muat, [muat]);
  const kirim = async (id: string, method: string, body: object | null, ok: string) => { try { await api(`/akademik/ujian-petugas/${id}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); ui.toast(ok); muat(); onChanged(); } catch (e) { ui.toast((e as Error).message, 'error'); } };
  if (!d) return <div className="panel">{error ? <p className="error" role="alert">{error}</p> : <Loading />}</div>;
  const cekBentrok = f.tugas === 'penguji' || f.tugas === 'pengawas';
  const keadaan = (p: Petugas): [string, string] => (p.tugas === 'penguji' ? [`${p.dinilai} dari ${u.peserta} siswa dinilai`, u.peserta > 0 && p.dinilai >= u.peserta ? 'approved' : 'pending'] : p.selesai ? [p.tugas === 'soal' ? 'Naskah selesai' : 'Hadir', 'approved'] : [p.tugas === 'soal' ? 'Belum selesai' : 'Belum ditandai hadir', 'pending']);
  return (
    <div className="panel stack">
      <h3 style={{ margin: 0 }}>Petugas: {u.nama}</h3>
      {error && <p className="error" role="alert">{error}</p>}
      {!d.items.length && <p className="muted" style={{ margin: 0 }}>Belum ada petugas yang ditunjuk.</p>}
      {d.items.map((p) => { const [l, c] = keadaan(p); return <div key={p.id} className="klaim-row"><div className="toolbar">
        <span><strong>{p.nama}</strong>, {TUGAS_UJIAN[p.tugas].toLowerCase()}{p.tugas === 'soal' && ` ${p.naskah} naskah`} <span className={`status ${c}`}>{l}</span>
          {p.guru_kelas && <><br /><small className="muted">Menguji kelas yang ia ajar sendiri. Pilih guru lain bila ada.</small></>}{p.cuti && <><br /><small className="error-teks">Sedang cuti pada tanggal ujian. Cari penggantinya.</small></>}{p.menunjuk_sendiri && d.canWrite && <><br /><small className="muted">Ditunjuk oleh dirinya sendiri.</small></>}</span>
        {d.canWrite && <div className="actions">
          {p.tugas !== 'penguji' && (p.selesai ? <button onClick={() => kirim(p.id, 'PATCH', { selesai: false }, 'Tandanya dibatalkan.')}>Batalkan tanda</button> : (p.tugas === 'soal' || d.selesai) && <button onClick={() => kirim(p.id, 'PATCH', { selesai: true }, p.tugas === 'soal' ? 'Naskah ditandai selesai.' : 'Ditandai hadir.')}>{p.tugas === 'soal' ? 'Naskah selesai' : 'Hadir'}</button>)}
          <Aksi ikon={Trash2} label="Hapus petugas" bahaya tanya={{ judul: `Hapus ${p.nama} dari ${TUGAS_UJIAN[p.tugas].toLowerCase()}?` }} onClick={() => kirim(p.id, 'DELETE', null, 'Petugas dihapus.')} /></div>}</div></div>; })}
      {d.canWrite && d.aktif && <form className="card-lite stack" noValidate onSubmit={fm.submit(async () => {
        await api(`/akademik/ujian/${u.id}/petugas`, { method: 'POST', body: JSON.stringify({ tugas: f.tugas, user_id: f.user_id, naskah: f.tugas === 'soal' ? Number(f.naskah) : undefined }) });
        ui.toast('Petugas ditunjuk.'); setF(awal); muat(); onChanged();
      })}>
        <h4 style={{ margin: 0 }}>Tunjuk petugas</h4>
        <div className="grid2">
          <Field label="Tugas *" name="tugas" error={fm.errors.tugas}><select required value={f.tugas} onChange={(e) => setF({ ...f, tugas: e.target.value })}><option value="">Pilih tugas</option>{Object.entries(TUGAS_UJIAN).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Orangnya *" name="user_id" error={fm.errors.user_id}><select required value={f.user_id} onChange={(e) => setF({ ...f, user_id: e.target.value })}><option value="">Pilih orang</option>{orang.map((o) => <option key={o.id} value={o.id} disabled={cekBentrok && !!o.bentrok}>{o.nama} ({o.roles.map((r) => ROLE_LABEL[r]).join(', ')}){cekBentrok && o.bentrok ? `, ${o.bentrok}` : ''}</option>)}</select></Field>
          {f.tugas === 'soal' && <Field label="Jumlah naskah *" name="naskah" hint="Berapa naskah soal yang ia buat" error={fm.errors.naskah}><input type="number" required min={1} max={20} value={f.naskah} onChange={(e) => setF({ ...f, naskah: e.target.value })} /></Field>}
        </div>
        {fm.error && <p className="error" role="alert">{fm.error}</p>}
        <div className="actions"><button className="primary" disabled={fm.busy}>Tunjuk</button></div>
      </form>}
      {d.canWrite && <p className="muted" style={{ margin: 0 }}>Tandai naskah yang sudah jadi, dan kehadiran pengawas setelah ujian selesai. Tanpa tanda itu, insentifnya tidak masuk gaji. Penguji dihitung dari siswa yang nilainya sudah diisi.</p>}
    </div>
  );
}
