import { CircleStop, Gift } from 'lucide-react';
import Aksi from '../components/Aksi';
import BelajarSiswa from '../components/BelajarSiswa';
import BiayaSiswa from '../components/BiayaSiswa';
import GantiLevel, { type TujuanLevel } from '../components/GantiLevel';
import DaftarUlang from '../components/DaftarUlang';
import JadwalSiswa from '../components/JadwalSiswa';
import { Drawer, ui } from '../components/Ui';
import { KartuSiswa } from './Tagihan';
import { IsianSekolah, rupiah as rp, tgl, useSekolah } from '@ecc/ui';
import { BarisKosong } from '../components/Kosong';
import Loading from '../components/Loading';
import { useEffect, useState } from 'react';
import { ASAL_INFO, CUTI_MAKS_BULAN, TUJUAN_KURSUS, WALI_HUBUNGAN, batasLahir, tandaPrivat } from '@ecc/shared';
import { api } from '../api';
import Field from '../components/Field';
import { useForm } from '../form';
import { useAuth } from '../auth';
import { mengurusSiswa } from '../menu';
import { dariUrl, Pager, SearchBox, usePaged } from '../paging';
import ExportButton from '../components/ExportButton';
import { useLookups } from './Lookups';

/** Guru dan Koordinator Level hanya menerima yang diperlukan untuk mengajar: nama, umur, kelas di sekolah, tujuan kursus, dan wali. Kolom lainnya tidak ada. */
interface Siswa {
  umur: number | null;  id: string; no_induk: string; nama: string; tgl_lahir: string; jenis_kelamin: 'L' | 'P' | null; alamat: string | null; hp: string | null; email: string;
  sekolah: string | null; wali_nama: string | null; wali_hp: string | null; wali_hubungan: string | null;
  kelas_sekolah: string | null; asal_info: string | null; tujuan_kursus: string | null; setuju_promosi: boolean; status: 'active' | 'inactive'; punya_akun: boolean; cuti: boolean; perlu_daftar_ulang: boolean; program_aktif?: string | null;
}
interface Enr { id: string; program_id: number; program: string; level_id: string; level: string; status: string; gratis: boolean; masa_gratis: boolean; privat: boolean; mulai: string }

const ENR_STATUS: Record<string, string> = { active: 'Aktif', berhenti: 'Berhenti', selesai: 'Selesai' };
const FIELDS: [keyof Siswa, string, string][] = [
  ['nama', 'Nama', 'text'], ['tgl_lahir', 'Tanggal lahir', 'date'], ['email', 'Email', 'email'], ['hp', 'No. HP', 'tel'], ['kelas_sekolah', 'Kelas di sekolah', 'text'], ['sekolah', 'Sekolah', 'text'], ['alamat', 'Alamat', 'text'],
  ['asal_info', 'Tahu ECC dari', 'pilih'], ['tujuan_kursus', 'Tujuan kursus', 'pilih'],
  ['wali_nama', 'Nama wali', 'text'], ['wali_hp', 'HP wali', 'tel'], ['wali_hubungan', 'Hubungan wali', 'pilih'],
];
const PILIHAN: Partial<Record<keyof Siswa, readonly string[]>> = { wali_hubungan: WALI_HUBUNGAN, asal_info: ASAL_INFO, tujuan_kursus: TUJUAN_KURSUS };
const PANJANG: Partial<Record<keyof Siswa, number>> = { alamat: 300 };

const adaBiodata = (s: Siswa) => 'email' in s;
const labelStatus = (s: Siswa) => (s.status !== 'active' ? 'Nonaktif' : s.cuti ? 'Cuti' : 'Aktif');
const StatusSiswa = ({ s }: { s: Siswa }) => <span className={`status ${s.status !== 'active' ? 'inactive' : s.cuti ? 'pending' : 'approved'}`}>{labelStatus(s)}</span>;

/** Judul daftar kosong menurut saringan statusnya. */
const KOSONG: Record<string, string> = { active: 'Tidak ada siswa aktif', inactive: 'Tidak ada siswa nonaktif', gratis_habis: 'Tidak ada siswa yang pertemuan gratisnya habis', privat_habis: 'Tidak ada paket privat yang hampir habis' };
type Tab = 'program' | 'tagihan' | 'belajar' | 'biodata';

function Detail({ id, onChanged }: { id: string; onChanged: () => void }) {
  const auth = useAuth();
  const { hasRole, allowed } = auth;
  const [d, setD] = useState<{ item: Siswa; enrollments: Enr[] } | null>(null);
  const [form, setForm] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState('');
  const fm = useForm();
  const [add, setAdd] = useState({ program_id: '', level_id: '' });
  const [ver, setVer] = useState(0);
  const [ganti, setGanti] = useState<TujuanLevel | null>(null);
  const [kartu, setKartu] = useState(false);
  const [tab, setTab] = useState<Tab>('program');
  const [daftarUlang, setDaftarUlang] = useState(false);
  const lk = useLookups();
  const sekolah = useSekolah(api);
  const canEdit = mengurusSiswa(auth);
  // ganti level ikut membuat tagihan, jadi hanya yang boleh menagih
  const canTagih = allowed('tagihan', 'create');
  const isAdmin = hasRole('SA', 'Admin');

  const load = () => api<{ item: Siswa; enrollments: Enr[] }>(`/siswa/${id}`).then(setD).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]);
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); await load(); setVer((v) => v + 1); onChanged(); } catch (e) { setError((e as Error).message); } };

  const save = fm.submit(async () => {
    const patch = Object.fromEntries(Object.entries(form!).filter(([k, v]) => (v || null) !== ((d!.item as any)[k] || null)).map(([k, v]) => [k, v || null]));
    if (!Object.keys(patch).length) return setForm(null);
    await api(`/siswa/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
    setForm(null); await load(); onChanged();
  });
  const ubahGratis = async (e: Enr) => {
    const alasan = e.gratis ? undefined : await ui.ask({ title: 'Jadikan program ini gratis?', message: `${e.program} - ${e.level} untuk ${d!.item.nama}. Biaya kursus berikutnya mendapat diskon penuh.`, label: 'Alasan', required: true, confirmLabel: 'Tandai gratis' });
    if (alasan === null) return;
    run(() => api(`/siswa/enrollments/${e.id}`, { method: 'PATCH', body: JSON.stringify({ gratis: !e.gratis, alasan }) }));
  };
  if (!d) return <div className="panel">{error ? <p className="error">{error}</p> : <Loading />}</div>;
  if (kartu) return <KartuSiswa siswaId={id} onKembali={() => setKartu(false)} />;
  const s = d.item;
  const siswaAktif = s.status === 'active', bisaUbah = canEdit && siswaAktif;
  /** Siswa berhenti: tagihan bulan mendatang yang belum dibayar ditawarkan untuk ikut dibatalkan. */
  const batalkanTagihan = async (enrollmentId?: string) => {
    const x = await api<{ n: number; total: number }>(`/siswa/${id}/tagihan-mendatang${enrollmentId ? `?enrollment_id=${enrollmentId}` : ''}`).catch(() => ({ n: 0, total: 0 }));
    return x.n > 0 && ui.confirm({ title: `Batalkan juga ${x.n} tagihan bulan mendatang?`, message: `Totalnya ${rp(x.total)} dan belum dibayar. Tagihan sampai bulan ini tetap ada.`, confirmLabel: 'Batalkan tagihannya', batalLabel: 'Biarkan' });
  };
  const ubahStatus = async () => {
    const aktif = s.status === 'active';
    if (!aktif && s.perlu_daftar_ulang) return setDaftarUlang(true);
    if (await ui.confirm({ title: aktif ? 'Nonaktifkan siswa?' : 'Aktifkan kembali siswa?', message: aktif ? 'Akun login siswa ikut dinonaktifkan.' : undefined, confirmLabel: aktif ? 'Nonaktifkan' : 'Aktifkan', danger: aktif }))
{
      const batalkan_tagihan = aktif && await batalkanTagihan();
      run(() => api(`/siswa/${id}/status`, { method: 'POST', body: JSON.stringify({ status: aktif ? 'inactive' : 'active', ...(batalkan_tagihan && { batalkan_tagihan }) }) }));
    }
  };
  const ubahPromosi = async () => {
    const ya = !s.setuju_promosi;
    if (await ui.confirm({ title: ya ? `${s.nama} bersedia menerima info promo?` : `Hentikan info promo untuk ${s.nama}?`, message: ya ? 'Pastikan siswa atau walinya sudah menyetujuinya.' : 'Siswa atau walinya boleh berubah pikiran kapan saja.', confirmLabel: ya ? 'Sudah setuju' : 'Hentikan' }))
      run(() => api(`/siswa/${id}/promosi`, { method: 'PUT', body: JSON.stringify({ setuju: ya }) }));
  };
  const levels = lk.levels.filter((l) => l.group === Number(add.program_id));
  const tabs = ([
    ['program', 'Program dan jadwal', true],
    ['tagihan', 'Tagihan', allowed('tagihan', 'read')],
    ['belajar', allowed('nilai', 'read') ? 'Kehadiran dan nilai' : 'Kehadiran', allowed('absensi', 'read')],
    ['biodata', 'Biodata', true],
  ] as [Tab, string, boolean][]).filter(([, , boleh]) => boleh);
  return (
    <div className="panel stack">
      <div className="toolbar"><h2 style={{ margin: 0 }}>{s.nama} <span className="badge">{s.no_induk}</span> <StatusSiswa s={s} /></h2></div>
      {error && <p className="error" role="alert">{error}</p>}
      {s.perlu_daftar_ulang && <p className="muted" style={{ margin: 0 }}>Nonaktif karena cuti lebih dari {CUTI_MAKS_BULAN} bulan. Biaya registrasi harus dibayar lagi sebelum diaktifkan.</p>}
      {daftarUlang && <DaftarUlang id={id} nama={s.nama} onClose={() => setDaftarUlang(false)} onDone={() => run(async () => setDaftarUlang(false))} />}
      <div className="tabs" role="tablist" aria-label="Detail siswa">{tabs.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{label}</button>)}</div>
      {ganti && <GantiLevel {...ganti} onClose={() => setGanti(null)} onDone={() => run(async () => setGanti(null))} />}
      {tab === 'program' && <>
      {canEdit && !siswaAktif && <p className="notice">Siswa ini nonaktif. Aktifkan dulu di tab Biodata (oleh Admin atau SA) untuk mengubah level, jadwal, atau menambah program.</p>}
      <table>
        <thead><tr><th>Program</th><th>Level</th><th>Mulai</th><th>Status</th><th>Gratis</th>{canEdit && <th className="kol-aksi">Aksi</th>}</tr></thead>
        <tbody>
          {d.enrollments.length === 0 && <tr><td colSpan={6} className="muted">Belum ada program.</td></tr>}
          {d.enrollments.map((e) => (
            <tr key={e.id} className={e.status === 'active' ? '' : 'dim'}>
              <td>{e.program}{tandaPrivat(e.privat, e.level) && <span className="badge">privat</span>}</td>
              <td>{canTagih && siswaAktif && e.status === 'active'
                ? <select aria-label={`Level ${e.program}`} value={e.level_id} onChange={(ev) => setGanti({ enrollmentId: e.id, levelId: ev.target.value, levelNama: ev.target.selectedOptions[0]!.text })}>
                    {!lk.levels.some((l) => l.value === e.level_id) && <option value={e.level_id}>{e.level}</option>}
                    {lk.levels.filter((l) => l.group === e.program_id).map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                  </select> : e.level}</td>
              <td>{tgl(e.mulai)}</td><td><span className={`status ${e.status === 'active' ? 'approved' : 'inactive'}`}>{ENR_STATUS[e.status] ?? e.status}</span></td><td>{e.gratis ? 'Ya' : e.masa_gratis && e.status === 'active' ? 'Pertemuan awal' : '-'}</td>
              {canEdit && <td><div className="actions">
                {e.status === 'active' && <Aksi ikon={CircleStop} label="Hentikan program" bahaya tanya={{ judul: `Hentikan ${e.program} - ${e.level}?`, isi: `${s.nama} tidak lagi mengikuti program ini.` }} onClick={() => run(async () => { const batalkan_tagihan = await batalkanTagihan(e.id); await api(`/siswa/enrollments/${e.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'berhenti', ...(batalkan_tagihan && { batalkan_tagihan }) }) }); })} />}
                {siswaAktif && e.status === 'active' && allowed('keringanan', 'update') && <Aksi ikon={Gift} label={e.gratis ? 'Batal gratis' : 'Tandai gratis'} tanya={e.gratis ? { judul: 'Batalkan program gratis?', isi: `${e.program} - ${e.level} untuk ${s.nama}. Biaya kursus berikutnya ditagih seperti biasa.` } : undefined} onClick={() => ubahGratis(e)} />}
              </div></td>}
            </tr>
          ))}
        </tbody>
      </table>
      {bisaUbah && d.enrollments.some((e) => e.status === 'active') && <h3>Jadwal siswa</h3>}
      {bisaUbah && d.enrollments.filter((e) => e.status === 'active').map((e) => <JadwalSiswa key={e.id} enrollmentId={e.id} judul={`${e.program} - ${e.level}${tandaPrivat(e.privat, e.level) ? ' (privat)' : ''}`} version={ver} />)}
      {bisaUbah && (
        <div className="actions">
          <select aria-label="Program" value={add.program_id} onChange={(e) => setAdd({ ...add, program_id: e.target.value, level_id: '' })}><option value="">Program…</option>{lk.programs.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
          <select aria-label="Level" value={add.level_id} onChange={(e) => setAdd({ ...add, level_id: e.target.value })} disabled={!add.program_id}><option value="">Level…</option>{levels.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select>
          <button disabled={!add.level_id} onClick={() => run(async () => { await api(`/siswa/${id}/enrollments`, { method: 'POST', body: JSON.stringify({ program_id: Number(add.program_id), level_id: add.level_id }) }); setAdd({ program_id: '', level_id: '' }); })}>Tambah program</button>
        </div>
      )}
      </>}
      {tab === 'tagihan' && <>
        <div className="actions"><button onClick={() => setKartu(true)}>Kartu bayaran</button></div>
      {canTagih && <BiayaSiswa siswaId={id} siswaAktif={siswaAktif} version={ver} onChanged={() => run(async () => {})} />}
      </>}
      {tab === 'belajar' && <BelajarSiswa siswaId={id} />}
      {tab === 'biodata' && (form ? (
        <form onSubmit={save} className="stack" noValidate>
          <div className="grid2">{FIELDS.map(([k, label, type]) => k === 'sekolah' ? null : k === 'kelas_sekolah'
            ? <IsianSekolah key={k} kelas={form.kelas_sekolah ?? ''} sekolah={form.sekolah ?? ''} daftar={sekolah} errors={fm.errors} onChange={(v) => setForm({ ...form, ...v })} />
            : <Field key={k} label={label} name={k} hint={k === 'email' && !isAdmin ? 'Dipakai siswa untuk masuk. Hanya Admin atau SA yang dapat mengubahnya.' : undefined} error={fm.errors[k]}>{type === 'pilih'
            ? <select value={form[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })}><option value="">—</option>{PILIHAN[k]!.map((h) => <option key={h} value={h}>{h}</option>)}</select>
            : <input type={type} disabled={k === 'email' && !isAdmin} {...(k === 'tgl_lahir' ? batasLahir() : {})} required={k === 'tgl_lahir'} data-kind={k === 'tgl_lahir' && form[k] !== s.tgl_lahir ? 'lahir' : k === 'nama' || k === 'wali_nama' ? 'nama' : undefined} data-label={k === 'wali_nama' ? 'Nama wali' : undefined} maxLength={PANJANG[k] ?? 120} value={form[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />}</Field>)}</div>
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <div className="actions"><button className="primary" disabled={fm.busy}>Simpan</button><button type="button" onClick={() => { fm.clear(); setForm(null); }}>Batal</button></div>
        </form>
      ) : (
        <>
          <dl className="kv">{!adaBiodata(s) && <div><dt>Umur</dt><dd>{s.umur === null ? '-' : `${s.umur} tahun`}</dd></div>}{FIELDS.filter(([k]) => k !== 'nama' && k in s).map(([k, label]) => <div key={k}><dt>{label}</dt><dd>{k === 'tgl_lahir' ? tgl(s.tgl_lahir) : (s[k] as string) || '-'}</dd></div>)}{adaBiodata(s) && <><div><dt>Akun login</dt><dd>{s.punya_akun ? 'Ada' : 'Belum ada'}</dd></div><div><dt>Info promo ECC</dt><dd>{s.setuju_promosi ? 'Bersedia' : 'Tidak bersedia'}</dd></div></>}</dl>
          <div className="actions">
            {canEdit && <button onClick={() => setForm(Object.fromEntries(FIELDS.map(([k]) => [k, s[k] ?? ''])))}>Ubah data</button>}
            {canEdit && <button onClick={ubahPromosi}>{s.setuju_promosi ? 'Hentikan info promo' : 'Izinkan info promo'}</button>}
            {isAdmin && <button className={s.status === 'active' ? 'danger' : ''} onClick={ubahStatus}>{s.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}</button>}
          </div>
        </>
      ))}
    </div>
  );
}

export default function SiswaPage() {
  const { allowed, cakupan } = useAuth();
  const c = cakupan('siswa', 'read'), biodata = c === 'all' || c === 'program';
  const [status, setStatus] = useState(dariUrl('status') || 'all');
  const list = usePaged<Siswa, { canWrite: boolean }>('/siswa', { status }, dariUrl('q'));
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="stack">
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder={biodata ? 'Cari nama, no. induk, email, HP…' : 'Cari nama, no. induk…'} />
        <div className="actions">
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="all">Semua status</option><option value="active">Aktif</option><option value="inactive">Nonaktif</option><option value="gratis_habis">Pertemuan gratis habis</option><option value="privat_habis">Paket privat hampir habis</option></select>
          {allowed('unduh_siswa', 'read') && <ExportButton<Pick<Siswa, 'no_induk' | 'nama' | 'status' | 'program_aktif'>> path="/siswa/unduh" params={{ status: status.endsWith('_habis') ? 'active' : status }} q={list.q} filename="siswa" columns={[
            ['No. induk', (r) => r.no_induk], ['Nama', (r) => r.nama], ['Program aktif', (r) => r.program_aktif], ['Status', (r) => (r.status === 'active' ? 'Aktif' : 'Nonaktif')],
          ]} />}
        </div>
      </div>
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {open && <Drawer onClose={() => setOpen(null)}><Detail id={open} onChanged={list.reload} /></Drawer>}
      <div className="panel scroll"><table data-kartu="Nama,Program aktif,Status">
        <thead><tr><th>No. induk</th><th>Nama</th><th>Program aktif</th>{biodata ? <><th>HP</th><th>Email</th></> : <><th>Umur</th><th>HP wali</th></>}<th>Status</th></tr></thead>
        <tbody>
          {list.data && list.items.length === 0 && (list.q
            ? <BarisKosong kolom={6} judul="Tidak ada siswa yang cocok" tombol="Hapus pencarian" onClick={() => list.setQ('')}>{biodata ? 'Coba nama, nomor induk, email, atau nomor HP.' : 'Coba nama atau nomor induk.'}</BarisKosong>
            : status !== 'all' ? <BarisKosong kolom={6} judul={KOSONG[status]!} tombol="Tampilkan semua siswa" onClick={() => setStatus('all')} />
            : <BarisKosong kolom={6} judul="Belum ada siswa" {...(list.data.canWrite ? { tombol: 'Buka Registrasi', ke: '/registrasi' } : {})}>Siswa muncul di sini setelah pendaftarannya disetujui.</BarisKosong>)}
          {list.items.map((s) => (
            <tr key={s.id} className="row-click" tabIndex={0} onClick={() => setOpen(s.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(s.id)}>
              <td>{s.no_induk}</td><td>{s.nama}</td><td>{s.program_aktif ?? '-'}</td>{biodata ? <><td>{s.hp ?? '-'}</td><td>{s.email ?? '-'}</td></> : <><td>{s.umur === null ? '-' : `${s.umur} tahun`}</td><td>{s.wali_hp ?? '-'}</td></>}
              <td><StatusSiswa s={s} /></td>
            </tr>
          ))}
        </tbody>
      </table><Pager data={list.data} onPage={list.setPage} /></div>
    </section>
  );
}
