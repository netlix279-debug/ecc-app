import { useCallback, useEffect, useState } from 'react';
import { canApproveOwn, canCreateRequest, isApprover } from '@ecc/shared';
import { useLocation } from 'react-router-dom';
import { bulanLabel, hariIniWib, rupiah, tanggalPanjang, tgl, useRealtime } from '@ecc/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { mengurusSiswa } from '../menu';
import AdaPersetujuan from '../components/AdaPersetujuan';
import Field from '../components/Field';
import GuruPengganti from '../components/GuruPengganti';
import Kosong from '../components/Kosong';
import Loading from '../components/Loading';
import SetujuiSemua from '../components/SetujuiSemua';
import { Drawer, ui } from '../components/Ui';
import { useForm } from '../form';
import { Pager, SearchBox, usePaged } from '../paging';

interface Kelas { jadwal_id: string; tanggal: string; jam_mulai: string; jam_selesai: string; program: string; level: string; ruang: string; status: 'belum' | 'diganti' | 'ditiadakan'; pengganti: string | null }
interface Pegawai { id: string; user_id: string; tanggal_mulai: string; tanggal_selesai: string; alasan: string | null; status: string; reason: string | null; created_at: string; nama: string; diputuskan_oleh: string | null; guru: boolean; kelas: Kelas[] }
interface Siswa {
  id: string; nama: string; no_induk: string; hp: string | null; wali_hp: string | null; program: string | null; bulan_mulai: string; lama: number; /** null = hanya untuk yang memutuskan */ alasan: string | null; status: string; reason: string | null; created_at: string;
  tanggal_mulai: string; tanggal_kembali: string | null; nonaktif: boolean; daftar_ulang: boolean; batas: string; pilihan_kembali: string[]; bisa_batal: boolean; /** null bila tidak boleh melihat tagihan */ belum_dibayar: number | null;
  dampak: { id: string; nomor: string; deskripsi: string; aksi: 'batal' | 'geser'; sampai: string | null }[];
}
const STATUS: Record<string, [string, string]> = { pending: ['Menunggu', 'pending'], approved: ['Disetujui', 'approved'], rejected: ['Ditolak', 'rejected'], cancelled: ['Dibatalkan', 'inactive'] };
const rentang = (a: string, b: string) => (a === b ? tanggalPanjang(a) : `${tgl(a)} s.d. ${tgl(b)}`);
const sehariSebelum = (iso: string) => new Date(Date.parse(iso) - 864e5).toISOString().slice(0, 10);
const bulanAkhir = (c: Siswa) => { const d = new Date(`${c.bulan_mulai}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + Math.max(c.lama, 1) - 1); return d.toISOString().slice(0, 10); };
const bulanCuti = (c: Siswa) => (c.lama === 0 ? 'Tidak ada, masuk lagi sebelum bulannya mulai' : c.lama === 1 ? bulanLabel(c.bulan_mulai) : `${bulanLabel(c.bulan_mulai)} s.d. ${bulanLabel(bulanAkhir(c))}`);

/** Menjalankan aksi lalu memuat ulang; kesalahannya tampil sebagai toast. */
function useAksi(muat: () => void) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); ui.toast(ok); } catch (e) { ui.toast((e as Error).message, 'error'); } finally { setBusy(false); muat(); }
  };
  return { busy, run };
}
const kirim = (url: string, body?: object) => api(url, { method: 'POST', body: body && JSON.stringify(body) });

async function putuskan(url: string, nama: string, isi: string, run: ReturnType<typeof useAksi>['run'], setuju: boolean) {
  if (setuju) { if (await ui.confirm({ title: `Setujui cuti ${nama}?`, message: isi, confirmLabel: 'Setujui' })) await run(() => kirim(url, { decision: 'approve' }), 'Cuti disetujui.'); return; }
  const reason = await ui.ask({ title: `Tolak cuti ${nama}?`, message: `${nama} akan melihat alasan ini.`, label: 'Alasan penolakan', required: true, confirmLabel: 'Tolak', danger: true });
  if (reason) await run(() => kirim(url, { decision: 'reject', reason }), 'Pengajuan ditolak.');
}

function KelasTerdampak({ c, atur, onAtur }: { c: Pegawai; atur: boolean; onAtur: (k: Kelas) => void }) {
  if (!c.guru || !['pending', 'approved'].includes(c.status)) return null;
  if (c.kelas.length === 0) return <p className="muted" style={{ margin: 0 }}>Tidak ada kelas pada tanggal itu.</p>;
  const belum = c.kelas.filter((k) => k.status === 'belum' && k.tanggal >= hariIniWib()).length;
  return (
    <details open={c.status === 'approved' && belum > 0}>
      <summary>{c.kelas.length} kelas terdampak{belum > 0 && `, ${belum} belum ada pengganti`}</summary>
      <ul className="kelas-list" style={{ marginTop: 12 }}>{c.kelas.map((k) => (
        <li key={k.jadwal_id + k.tanggal}>
          <div><strong>{tanggalPanjang(k.tanggal)}, {k.jam_mulai}-{k.jam_selesai}</strong><span>{k.program} {k.level}, ruang {k.ruang}{k.pengganti && `, digantikan ${k.pengganti}`}</span></div>
          <span className={`status ${k.status === 'belum' ? 'pending' : k.status === 'diganti' ? 'approved' : 'inactive'}`}>{{ belum: 'Belum ada pengganti', diganti: 'Diganti', ditiadakan: 'Ditiadakan' }[k.status]}</span>
          {atur && c.status === 'approved' && k.tanggal >= hariIniWib() && <button onClick={() => onAtur(k)}>{k.status === 'belum' ? 'Atur pengganti' : 'Ubah pengganti'}</button>}
        </li>))}</ul>
    </details>
  );
}

function CutiSaya() {
  const fm = useForm();
  const [items, setItems] = useState<Pegawai[] | null>(null);
  const [err, setErr] = useState('');
  const kosong = { tanggal_mulai: '', tanggal_selesai: '', alasan: '' };
  const [f, setF] = useState(kosong);
  const muat = useCallback(() => { api<{ items: Pegawai[] }>('/cuti/pegawai/saya').then((r) => { setItems(r.items); setErr(''); }).catch((e) => setErr(e.message)); }, []);
  useEffect(muat, [muat]);
  useRealtime(['cuti', 'pertemuan'], muat);
  const { busy, run } = useAksi(muat);
  const ajukan = fm.submit(async () => { await kirim('/cuti/pegawai', f); ui.toast('Pengajuan cuti terkirim.'); setF(kosong); muat(); });
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!items) return <Loading />;
  const menunggu = items.some((c) => c.status === 'pending');
  return (
    <>
      {menunggu ? <p className="panel muted">Pengajuan Anda sedang menunggu keputusan. Pengajuan baru bisa dibuat setelah itu.</p> : (
        <form className="panel" onSubmit={ajukan} noValidate>
          <h2>Ajukan cuti</h2>
          <div className="grid2">
            <Field label="Tanggal mulai *" name="tanggal_mulai" error={fm.errors.tanggal_mulai}><input type="date" required min={hariIniWib()} value={f.tanggal_mulai} onChange={(e) => setF({ ...f, tanggal_mulai: e.target.value, tanggal_selesai: f.tanggal_selesai < e.target.value ? e.target.value : f.tanggal_selesai })} /></Field>
            <Field label="Tanggal selesai *" name="tanggal_selesai" error={fm.errors.tanggal_selesai}><input type="date" required min={f.tanggal_mulai || hariIniWib()} value={f.tanggal_selesai} onChange={(e) => setF({ ...f, tanggal_selesai: e.target.value })} /></Field>
          </div>
          <Field label="Alasan * (terlihat oleh yang memutuskan cuti Anda)" name="alasan" error={fm.errors.alasan}><textarea rows={2} required minLength={3} maxLength={300} value={f.alasan} onChange={(e) => setF({ ...f, alasan: e.target.value })} /></Field>
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <div className="actions"><button className="primary" disabled={fm.busy}>Ajukan cuti</button></div>
        </form>
      )}
      {items.length === 0 && <div className="panel"><Kosong judul="Belum pernah mengajukan cuti">Hasil pengajuan Anda muncul di sini.</Kosong></div>}
      {items.map((c) => { const [l, cls] = STATUS[c.status]!; return (
        <div className="panel stack" key={c.id}>
          <div className="toolbar"><strong>{rentang(c.tanggal_mulai, c.tanggal_selesai)}</strong><span className={'status ' + cls}>{l}</span></div>
          <p style={{ margin: 0 }}>{c.alasan}</p>
          {c.reason && <p className="muted" style={{ margin: 0 }}>Alasan penolakan: {c.reason}</p>}
          <KelasTerdampak c={c} atur={false} onAtur={() => {}} />
          {(c.status === 'pending' || (c.status === 'approved' && hariIniWib() < c.tanggal_mulai)) && <div className="actions"><button disabled={busy} onClick={async () => (await ui.confirm({ title: 'Batalkan cuti ini?', message: rentang(c.tanggal_mulai, c.tanggal_selesai), confirmLabel: 'Batalkan cuti', danger: true })) && run(() => kirim(`/cuti/pegawai/${c.id}/batal`), 'Cuti dibatalkan.')}>Batalkan</button></div>}
        </div>); })}
    </>
  );
}

function CutiPegawai({ admin, menunggu = false }: { admin: boolean; menunggu?: boolean }) {
  const { user, allowed } = useAuth();
  const sendiri = canApproveOwn(user?.roles ?? [], 'cuti_pegawai');
  const [status, setStatus] = useState(menunggu ? 'pending' : 'approved');
  const list = usePaged<Pegawai, { canCancel: boolean }>('/cuti/pegawai', { status });
  const [atur, setAtur] = useState<{ c: Pegawai; k: Kelas } | null>(null);
  const { busy, run } = useAksi(list.reload);
  return (
    <>
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {menunggu ? <h2 style={{ margin: 0 }}>Guru dan staf</h2> : <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari nama…" />
        <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}>{admin && <option value="pending">Menunggu</option>}<option value="approved">Disetujui, belum selesai</option>{admin && <option value="rejected">Ditolak</option>}<option value="all">Semua</option></select>
      </div>}
      {menunggu && admin && <SetujuiSemua dasar="/cuti/pegawai" benda="pengajuan cuti" akibat="Kelas guru yang cuti perlu diatur penggantinya setelah ini." topik={['cuti']} versi={list.data} onSelesai={list.reload} />}
      {atur && <Drawer isian onClose={() => setAtur(null)}><GuruPengganti jadwalId={atur.k.jadwal_id} tanggal={atur.k.tanggal} judul={`${atur.k.program} ${atur.k.level}`} cutiSampai={atur.k.status === 'belum' ? atur.c.tanggal_selesai : undefined} onClose={() => setAtur(null)} onDone={() => { setAtur(null); list.reload(); }} /></Drawer>}
      {list.data && list.items.length === 0 && <div className="panel"><Kosong judul={menunggu ? 'Tidak ada yang menunggu' : 'Tidak ada cuti guru atau staf'}>{admin ? 'Cuti yang diajukan guru dan staf muncul di sini.' : 'Cuti guru yang sudah disetujui muncul di sini, supaya kelasnya bisa diatur.'}</Kosong></div>}
      {list.items.map((c) => { const [l, cls] = STATUS[c.status]!; return (
        <div className="panel stack" key={c.id}>
          <div className="toolbar"><strong>{c.nama} <span className="badge">{c.guru ? 'Guru' : 'Staf'}</span></strong><span className={'status ' + cls}>{l}</span></div>
          <p style={{ margin: 0 }}>{rentang(c.tanggal_mulai, c.tanggal_selesai)}{c.alasan && <><br /><span className="muted">{c.alasan}</span></>}</p>
          {c.reason && <p className="muted" style={{ margin: 0 }}>Alasan penolakan: {c.reason}</p>}
          <KelasTerdampak c={c} atur={allowed('jadwal', 'update')} onAtur={(k) => setAtur({ c, k })} />
          {admin && c.status === 'pending' && c.user_id === user?.id && !sendiri && <p className="muted" style={{ margin: 0 }}>Ini pengajuan Anda sendiri, jadi orang lain yang memutuskan.</p>}
          {admin && c.status === 'pending' && (c.user_id !== user?.id || sendiri) && <div className="actions">
            <button className="primary" disabled={busy} onClick={() => putuskan(`/cuti/pegawai/${c.id}/decide`, c.nama, `${rentang(c.tanggal_mulai, c.tanggal_selesai)}.${c.kelas.length ? ` ${c.kelas.length} kelas perlu diatur penggantinya setelah ini.` : ''}`, run, true)}>Setujui</button>
            <button className="danger" disabled={busy} onClick={() => putuskan(`/cuti/pegawai/${c.id}/decide`, c.nama, '', run, false)}>Tolak</button>
          </div>}
          {list.data?.canCancel && c.status === 'approved' && hariIniWib() <= c.tanggal_selesai && <div className="actions"><button disabled={busy} onClick={async () => (await ui.confirm({ title: `Batalkan cuti ${c.nama}?`, message: 'Guru pengganti yang sudah ditunjuk tidak ikut berubah. Kembalikan lewat Kalender bila perlu.', confirmLabel: 'Batalkan cuti', danger: true })) && run(() => kirim(`/cuti/pegawai/${c.id}/batal`), 'Cuti dibatalkan.')}>Batalkan</button></div>}
        </div>); })}
      <Pager data={list.data} onPage={list.setPage} />
    </>
  );
}

function keadaan(c: Siswa): [string, string] {
  if (c.status !== 'approved') return STATUS[c.status]!;
  if (c.nonaktif) return c.daftar_ulang ? ['Sudah daftar ulang', 'approved'] : ['Lewat batas, nonaktif', 'rejected'];
  if (c.tanggal_kembali) return [`${c.tanggal_kembali > hariIniWib() ? 'Masuk' : 'Sudah masuk'} ${tgl(c.tanggal_kembali)}`, 'approved'];
  return hariIniWib() < c.tanggal_mulai ? ['Disetujui, belum mulai', 'approved'] : ['Sedang cuti', 'pending'];
}

function CutiSiswa({ menunggu = false }: { menunggu?: boolean }) {
  const [status, setStatus] = useState(menunggu ? 'pending' : 'berjalan');
  const list = usePaged<Siswa, { canDecide: boolean; canManage: boolean }>('/cuti/siswa', { status });
  const admin = list.data?.canDecide ?? false, urus = list.data?.canManage ?? false;
  const { busy, run } = useAksi(list.reload);
  const kembali = async (c: Siswa, tanggal: string) => {
    if (await ui.confirm({ title: `${c.nama} masuk lagi ${tgl(tanggal)}?`, message: `Biaya kursus ${bulanLabel(tanggal)} ditagihkan penuh, kecuali masih tercakup pembayaran sebelumnya.`, confirmLabel: 'Masuk lagi' }))
      run(() => kirim(`/cuti/siswa/${c.id}/kembali`, { tanggal }), 'Tanggal masuk tersimpan.');
  };
  return (
    <>
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {menunggu ? <h2 style={{ margin: 0 }}>Siswa</h2> : <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder="Cari siswa…" />
        <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="pending">Menunggu</option><option value="berjalan">Sedang cuti</option><option value="lewat">Lewat batas</option><option value="rejected">Ditolak</option><option value="all">Semua</option></select>
      </div>}
      {menunggu && admin && <SetujuiSemua dasar="/cuti/siswa" benda="pengajuan cuti" akibat="Tagihan bulan cuti yang belum dibayar dibatalkan, dan siswa tidak muncul di absensi selama cuti." topik={['cuti']} versi={list.data} onSelesai={list.reload} />}
      {list.data && list.items.length === 0 && <div className="panel"><Kosong judul={menunggu ? 'Tidak ada yang menunggu' : 'Tidak ada cuti siswa'}>Siswa mengajukan cuti dari menu Cuti di akunnya.</Kosong></div>}
      {list.items.map((c) => { const [l, cls] = keadaan(c); return (
        <div className="panel stack" key={c.id}>
          <div className="toolbar"><strong>{c.nama} <span className="muted">{c.no_induk}</span></strong><span className={'status ' + cls}>{l}</span></div>
          <dl className="kv" style={{ margin: 0 }}>
            <div><dt>Mulai cuti</dt><dd>{tgl(c.tanggal_mulai)}</dd></div>
            <div><dt>Bebas biaya kursus</dt><dd>{bulanCuti(c)}</dd></div>
            {c.alasan && <div><dt>Alasan</dt><dd>{c.alasan}</dd></div>}
            <div><dt>Program</dt><dd>{c.program ?? '-'}</dd></div>
            <div><dt>HP siswa / wali</dt><dd>{[c.hp, c.wali_hp].filter(Boolean).join(' / ') || '-'}</dd></div>
            {c.belum_dibayar !== null && <div><dt>Belum dibayar</dt><dd>{rupiah(c.belum_dibayar)}</dd></div>}
            {c.status === 'approved' && !c.tanggal_kembali && !c.nonaktif && <div><dt>Paling lambat masuk lagi</dt><dd>{tgl(sehariSebelum(c.batas))}</dd></div>}
          </dl>
          {c.status === 'pending' && <div>
            <strong>Tagihan bila disetujui</strong>
            {c.tanggal_mulai < c.bulan_mulai && <p style={{ margin: '4px 0 0' }}>{bulanLabel(c.tanggal_mulai)} tetap ditagih penuh karena cuti mulai di tengah bulan.</p>}
            {c.dampak.length === 0 ? <p className="muted" style={{ margin: '4px 0 0' }}>Tidak ada tagihan yang berubah. Bulan bebas biaya tidak akan ditagihkan.</p>
              : <ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>{c.dampak.map((d) => <li key={d.id}>{d.deskripsi}: {d.aksi === 'batal' ? 'dibatalkan' : `tetap berlaku, masanya mundur sampai ${bulanLabel(d.sampai!)}`}</li>)}</ul>}
          </div>}
          {c.reason && <p className="muted" style={{ margin: 0 }}>Alasan penolakan: {c.reason}</p>}
          {c.nonaktif && !c.daftar_ulang && <p className="muted" style={{ margin: 0 }}>Untuk mengaktifkan lagi, buka menu Siswa, buka rinciannya, lalu klik Aktifkan dan catat biaya registrasinya.</p>}
          <div className="actions">
            {admin && c.status === 'pending' && <>
              <button className="primary" disabled={busy} onClick={() => putuskan(`/cuti/siswa/${c.id}/decide`, c.nama, `Mulai ${tgl(c.tanggal_mulai)}, bebas biaya ${bulanCuti(c)}. Selama cuti siswa tidak muncul di absensi.`, run, true)}>Setujui</button>
              <button className="danger" disabled={busy} onClick={() => putuskan(`/cuti/siswa/${c.id}/decide`, c.nama, '', run, false)}>Tolak</button>
            </>}
            {urus && c.pilihan_kembali.map((d) => <button key={d} disabled={busy} onClick={() => kembali(c, d)}>Masuk lagi {d === hariIniWib() ? 'hari ini' : tgl(d)}</button>)}
            {urus && c.bisa_batal && c.status === 'approved' && <button disabled={busy} onClick={async () => (await ui.confirm({ title: `Batalkan cuti ${c.nama}?`, message: 'Tagihan yang ikut dibatalkan dibuat lagi.', confirmLabel: 'Batalkan cuti', danger: true })) && run(() => kirim(`/cuti/siswa/${c.id}/batal`), 'Cuti dibatalkan.')}>Batalkan</button>}
          </div>
        </div>); })}
      <Pager data={list.data} onPage={list.setPage} />
    </>
  );
}

/** Isi tab Cuti di halaman Persetujuan: cuti siswa dan pegawai yang menunggu keputusan. */
export function CutiMenunggu() {
  const roles = useAuth().user?.roles ?? [];
  return <>{isApprover(roles, 'cuti_siswa') && <CutiSiswa menunggu />}{isApprover(roles, 'cuti_pegawai') && <CutiPegawai admin menunggu />}</>;
}

type Tab = 'saya' | 'siswa' | 'pegawai';
/** `?tab=pengganti` (dari lonceng) langsung membuka cuti guru yang sudah disetujui. */
export default function Cuti() {
  const { search } = useLocation();
  return <Isi key={search} pengganti={new URLSearchParams(search).get('tab') === 'pengganti'} />;
}

function Isi({ pengganti }: { pengganti: boolean }) {
  const auth = useAuth();
  const roles = auth.user?.roles ?? [];
  const admin = isApprover(roles, 'cuti_pegawai');
  // yang mengatur guru pengganti, dan Koordinator Level untuk guru di levelnya, melihat cuti guru yang sudah disetujui
  const pegawai = admin || roles.includes('Staff') || roles.includes('KoorLevel');
  const tabs: [Tab, string][] = [...(mengurusSiswa(auth) ? [['siswa', 'Siswa']] as [Tab, string][] : []), ...(pegawai ? [['pegawai', admin ? 'Guru dan staf' : 'Guru']] as [Tab, string][] : []), ...(canCreateRequest(roles, 'cuti_pegawai') ? [['saya', 'Cuti saya']] as [Tab, string][] : [])];
  const [tab, setTab] = useState<Tab>(pengganti && pegawai ? 'pegawai' : tabs[0]![0]);
  return (
    <section className="stack">
      <AdaPersetujuan jenis="cuti" isi="pengajuan cuti" />
      {tabs.length > 1 && <div className="tabs" role="tablist" aria-label="Jenis cuti">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>}
      {tab === 'saya' ? <CutiSaya /> : tab === 'siswa' ? <CutiSiswa /> : <CutiPegawai admin={admin} />}
    </section>
  );
}
