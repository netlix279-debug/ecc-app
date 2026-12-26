import { METODE_LABEL, SIMPAN_PENDAFTAR_HARI, TIPE_LABEL, type MetodeBayar, type TipeDaftar } from '@ecc/shared';
import { BarisKosong } from '../components/Kosong';
import Loading from '../components/Loading';
import { useEffect, useState } from 'react';
import { api, apiBlob } from '../api';
import { useAuth } from '../auth';
import { dariUrl, Pager, SearchBox, usePaged } from '../paging';
import { STATUS_LABEL } from '../resources';
import { RegistrasiForm, prepareBukti, rupiah as rp, tgl, useDataPendaftaran, useRealtime } from '@ecc/ui';
import { Drawer, ui } from '../components/Ui';
import ApprovePanel from '../components/ApprovePanel';

interface Row { id: string; kode: string; status: string; nama: string; email: string; hp: string | null; biaya: number; dibebaskan: boolean; /** ada biaya yang perlu dibuktikan */ perlu_bukti: boolean; has_bukti: boolean; metode: MetodeBayar | null; requested_by: string | null; requested_by_name: string | null; created_at: string; reason: string | null }
interface Detail { item: Row & Record<string, any>; programs: { program: string; level: string; tipe: string }[]; canDecide: boolean; /** kenapa tidak bisa diputuskan */ alasan: string | null; canDiskon: boolean }
function Bukti({ id }: { id: string }) {
  const [url, setUrl] = useState('');
  const [type, setType] = useState('');
  useEffect(() => {
    let u = '';
    apiBlob(`/registrasi/${id}/bukti`).then((b) => { u = URL.createObjectURL(b); setUrl(u); setType(b.type); }).catch(() => setUrl(''));
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [id]);
  if (!url) return <Loading text="Memuat bukti…" />;
  return type === 'application/pdf' ? <a href={url} target="_blank" rel="noreferrer">Buka bukti (PDF)</a> : <img className="bukti" src={url} alt="Bukti pembayaran" />;
}

function DetailPanel({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { user, allowed } = useAuth();
  // Staff cukup tahu buktinya sudah ada atau belum
  const lihatUang = allowed('pembayaran', 'read');
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [waive, setWaive] = useState(false);
  const load = () => api<Detail>(`/registrasi/${id}`).then(setD).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]);
  useRealtime(['registrasi'], load);
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); await load(); onChanged(); } catch (e) { setError((e as Error).message); } };
  if (!d) return <div className="panel">{error ? <p className="error">{error}</p> : <Loading />}</div>;
  const r = d.item;
  const decide = async (decision: 'reject' | 'revise') => {
    const tolak = decision === 'reject';
    const reason = await ui.ask({ title: tolak ? `Tolak pendaftaran ${r.nama}?` : `Minta revisi untuk ${r.nama}`, label: tolak ? 'Alasan penolakan' : 'Catatan revisi', message: tolak ? 'Alasan ini terlihat oleh pendaftar saat cek status.' : 'Catatan ini terlihat oleh pendaftar saat cek status.', required: true, confirmLabel: tolak ? 'Tolak pendaftaran' : 'Kirim catatan', danger: tolak });
    if (reason) run(async () => { await api(`/registrasi/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision, reason }) }); ui.toast(tolak ? 'Pendaftaran ditolak.' : 'Revisi diminta.'); });
  };
  const upload = async (f: File | undefined) => { if (f) run(async () => { await api(`/registrasi/${id}/bukti`, { method: 'POST', body: JSON.stringify(await prepareBukti(f)) }); ui.toast('Bukti pembayaran diunggah.'); }); };
  const pending = r.status === 'pending';
  const bolehPutus = d.canDecide;
  const bolehUnggah = allowed('registrasi', 'update');
  const bisaUnggah = pending || r.status === 'needs_revision';
  const perluBukti = r.perlu_bukti;
  const ada = (...k: string[]) => k.some((x) => x in r);
  const tanpaBukti = perluBukti && !r.has_bukti && !waive;
  const pilihFile = (label: string) => <label>{label}<input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label>;
  const dihapus = r.email === '';
  const periksa = (
    <>
      {dihapus && <p className="muted">Data pribadi dan bukti bayar pendaftar ini sudah dihapus otomatis, {SIMPAN_PENDAFTAR_HARI} hari setelah pendaftarannya ditolak atau dibatalkan.</p>}
      <dl className="kv">
        {[...(ada('email') && !dihapus ? [['Email', r.email], ['HP', r.hp], ['Tanggal lahir', tgl(r.tgl_lahir)], ['Jenis kelamin', { L: 'Laki-laki', P: 'Perempuan' }[r.jenis_kelamin as string]], ['Sekolah', r.sekolah], ['Kelas di sekolah', r.kelas_sekolah], ['Alamat', r.alamat], ['Tahu ECC dari', r.asal_info], ['Tujuan kursus', r.tujuan_kursus], ['Wali', r.wali_nama ? `${r.wali_nama} (${r.wali_hubungan ?? '-'}) ${r.wali_hp ?? ''}` : null]] : []), ...(ada('biaya') ? [['Biaya registrasi', r.dibebaskan ? 'Dibebaskan' : rp(r.biaya)]] : []), ['Dibuat oleh', r.requested_by_name ?? 'Pendaftar (web)'],
          ...(ada('email') && !dihapus ? [['Persetujuan data', !r.setuju_at ? 'Belum tercatat' : r.setuju_cara === 'lisan' ? `Lisan oleh ${r.setuju_nama ?? '-'}, ${tgl(r.setuju_at)}, dibacakan ${r.setuju_petugas ?? 'petugas'}` : `Lewat formulir oleh ${r.setuju_nama ?? '-'}, ${tgl(r.setuju_at)}`], ['Info promo', r.setuju_promosi ? 'Bersedia' : 'Tidak bersedia']] : [])]
          .filter(([, v]) => v).map(([k, v]) => <div key={k as string}><dt>{k}</dt><dd>{v as string}</dd></div>)}
        <div><dt>Program</dt><dd>{d.programs.map((p) => `${p.program} - ${p.level} (${TIPE_LABEL[p.tipe as TipeDaftar] ?? 'Bulanan'})`).join(', ')}</dd></div>
      </dl>
      {perluBukti && lihatUang && <p><strong>Cara bayar:</strong> {r.metode ? METODE_LABEL[r.metode] : 'belum dipilih pendaftar'}</p>}
      {r.reason && <p className="muted">Catatan: {r.reason}</p>}
      <h3>Bukti pembayaran</h3>
      {r.has_bukti ? <>{lihatUang ? <Bukti id={id} /> : <p style={{ margin: 0 }}>Sudah ada bukti.</p>}{bisaUnggah && bolehUnggah && pilihFile('Ganti bukti (JPG, PNG, atau PDF)')}</> : !perluBukti ? <p className="muted">Tidak diperlukan.</p>
        : pending && bolehPutus ? (
          <div className="peringatan stack">
            <strong>Belum ada bukti pembayaran</strong>
            <span>Bukti tidak wajib. Pastikan uangnya sudah diterima, lalu isi jumlahnya di langkah Biaya.</span>
            {!waive && pilihFile('Unggah bukti bila ada (JPG, PNG, atau PDF)')}
            {d.canDiskon && <label className="check"><input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} />{waive ? 'Biaya registrasi dibebaskan' : 'Bebaskan biaya registrasi'}</label>}
          </div>
        ) : <><p className="muted">Belum ada bukti pembayaran.</p>{bisaUnggah && bolehUnggah && pilihFile('Unggah bukti (JPG, PNG, atau PDF)')}</>}
      {pending && bolehPutus && d.canDiskon && perluBukti && r.has_bukti && <label className="check"><input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} />Bebaskan biaya registrasi</label>}
    </>
  );
  return (
    <div className="panel stack">
      <div className="toolbar"><h2 style={{ margin: 0 }}>{r.nama} <span className="badge">{r.kode}</span> <span className={`status ${r.status}`}>{STATUS_LABEL[r.status]}</span></h2></div>
      {error && <p className="error" role="alert">{error}</p>}
      {pending && bolehPutus ? (
        <ApprovePanel id={id} canDiskon={d.canDiskon} waive={waive || r.dibebaskan} adaBukti={r.has_bukti} tanpaBukti={tanpaBukti} metode={r.metode} periksa={periksa}
          tombolLain={<><button onClick={() => decide('revise')}>Minta revisi</button><button className="danger" onClick={() => decide('reject')}>Tolak</button></>}
          onSubmit={async (body) => { await api(`/registrasi/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision: 'approve', waive, ...body }) }); ui.toast(`${r.nama} disetujui. Akun siswa aktif dan tagihan dibuat.`); await load(); onChanged(); }} />
      ) : periksa}
      {pending && !bolehPutus && d.alasan && <p className="muted">{d.alasan}</p>}
      {pending && r.requested_by === user?.id && <div><button onClick={async () => (await ui.confirm({ title: 'Batalkan pendaftaran?', confirmLabel: 'Batalkan pendaftaran', danger: true })) && run(async () => { await api(`/registrasi/${id}/cancel`, { method: 'POST' }); ui.toast('Pendaftaran dibatalkan.'); })}>Batalkan</button></div>}
    </div>
  );
}

function CreateForm({ onDone }: { onDone: () => void }) {
  const { info, jadwal, sekolah, loadBiaya, error, muat } = useDataPendaftaran(api);
  return (
    <div className="panel stack">
      <h2>Pendaftaran baru</h2>
      {!info ? (error ? <div className="stack"><p className="error" role="alert">{error}</p><div><button onClick={muat}>Coba lagi</button></div></div> : <Loading />) : (
        <RegistrasiForm mode="staf" info={info} jadwal={jadwal} sekolah={sekolah} loadBiaya={loadBiaya} onCancel={onDone} onSubmit={async (body) => {
          const r = await api<{ kode: string }>('/registrasi', { method: 'POST', body: JSON.stringify(body) });
          ui.toast(`Pendaftaran dibuat. Kode ${r.kode ?? ''}`.trim());
          onDone();
        }} />
      )}
    </div>
  );
}

/** `menunggu` = isi tab di halaman Persetujuan: hanya yang menunggu keputusan. `?baru=1` langsung membuka formulir. */
export default function Registrasi({ menunggu = false }: { menunggu?: boolean }) {
  const { allowed } = useAuth();
  const biodata = allowed('siswa', 'read'), uang = allowed('pembayaran', 'read');
  const kolom = 5 + (biodata ? 1 : 0) + (uang ? 1 : 0);
  const [status, setStatus] = useState(menunggu ? 'pending' : dariUrl('status', 'pending'));
  const list = usePaged<Row, { canCreate: boolean }>('/registrasi', { status }, dariUrl('q'));
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(!menunggu && allowed('registrasi', 'create') && dariUrl('baru') === '1');
  return (
    <section className="stack">
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder={biodata ? 'Cari nama, email, kode, HP…' : 'Cari nama atau kode…'} />
        {!menunggu && <div className="actions">
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="pending">Menunggu</option><option value="needs_revision">Perlu revisi</option><option value="approved">Disetujui</option><option value="rejected">Ditolak</option><option value="all">Semua</option>
          </select>
          {list.data?.canCreate && !creating && <button className="primary" onClick={() => setCreating(true)}>Pendaftaran baru</button>}
        </div>}
      </div>
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {creating && <Drawer isian onClose={() => setCreating(false)}><CreateForm onDone={() => { setCreating(false); list.reload(); }} /></Drawer>}
      {open && <Drawer onClose={() => setOpen(null)}><DetailPanel id={open} onChanged={list.reload} /></Drawer>}
      <div className="panel scroll"><table data-kartu="Nama,Pembayaran,Status">
        <thead><tr><th>Kode</th><th>Nama</th>{biodata && <th>Email</th>}{uang && <th>Biaya</th>}<th>Pembayaran</th><th>Masuk</th><th>Status</th></tr></thead>
        <tbody>
          {list.data && list.items.length === 0 && (list.q
            ? <BarisKosong kolom={kolom} judul="Tidak ada yang cocok" tombol="Hapus pencarian" onClick={() => list.setQ('')}>Pilih Semua di saringan status bila pendaftarannya sudah diputuskan.</BarisKosong>
            : <BarisKosong kolom={kolom} judul={status === 'pending' ? 'Tidak ada pendaftaran yang menunggu' : 'Tidak ada pendaftaran'} {...(list.data.canCreate && !creating && !menunggu ? { tombol: 'Pendaftaran baru', onClick: () => setCreating(true) } : {})}>Pendaftaran dari web muncul di sini. Pendaftar yang datang ke kantor bisa Anda daftarkan sendiri.</BarisKosong>)}
          {list.items.map((r) => (
            <tr key={r.id} className="row-click" tabIndex={0} onClick={() => setOpen(r.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(r.id)}>
              <td>{r.kode}</td><td>{r.nama}</td>{biodata && <td>{r.email}</td>}{uang && <td>{r.dibebaskan ? 'Dibebaskan' : rp(r.biaya)}</td>}<td>{r.metode ? METODE_LABEL[r.metode] : ''}{r.metode && <br />}{!r.perlu_bukti && !r.has_bukti ? 'Tidak perlu' : uang ? (r.has_bukti ? 'Ada bukti' : 'Tanpa bukti') : r.has_bukti ? 'Sudah ada bukti' : 'Belum ada bukti'}</td>
              <td>{tgl(r.created_at)}</td><td><span className={`status ${r.status}`}>{STATUS_LABEL[r.status]}</span></td>
            </tr>
          ))}
        </tbody>
      </table><Pager data={list.data} onPage={list.setPage} /></div>
    </section>
  );
}
