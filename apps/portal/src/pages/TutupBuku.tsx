import { InputRupiah, RingkasUang, rupiah as rp, tgl, tglJam, useRealtime } from '@ecc/ui';
import { Eye, LockKeyhole } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import AdaPersetujuan from '../components/AdaPersetujuan';
import Aksi from '../components/Aksi';
import Field from '../components/Field';
import Kosong, { BarisKosong } from '../components/Kosong';
import Loading from '../components/Loading';
import { Drawer, ui } from '../components/Ui';
import { useForm } from '../form';
import { Pager, Potong, usePaged } from '../paging';

interface Tutup {
  id: string; dari: string; tanggal: string; status: string; selisih: number; koreksi: number; catatan: string | null; hasil: string | null; ditutup_oleh_nama: string | null; ditutup_at: string; diperiksa_oleh_nama: string | null; diperiksa_at: string | null;
  dibuka_oleh_nama: string | null; dibuka_at: string | null; dibuka_alasan: string | null; milik: boolean; boleh_periksa: boolean; boleh_buka: boolean;
  /** false = angka selain selisih tidak dikirim untuk peran ini */
  rinci: boolean; kas_awal: number; uang_fisik: number; belum_tercatat: number; disetor: number; tunai_masuk: number; tunai_keluar: number; qris: number; transfer: number;
  keluar?: { nomor: string; keterangan: string; jumlah: number; oleh: string | null }[]; koreksi_rinci?: { alasan: string; decided_at: string; jumlah: number }[]; penerima?: { nama: string | null; tunai: number; n: number }[];
  /** hitungan yang sempat dilihat selisihnya, lalu diganti sebelum ditutup */
  hitungan?: { uang_fisik: number; belum_tercatat: number; selisih: number; pada: string }[];
}
interface Siap { hari_ini: string; dari: string; pertama: boolean; kas_awal: number | null; sudah: boolean; menunggu: { pendaftaran_tunai: number; konfirmasi_tunai: number; pengeluaran_loket: number } }
const STATUS: Record<string, [string, string]> = { cocok: ['Cocok', 'approved'], perlu_diperiksa: ['Perlu diperiksa', 'pending'], diperiksa: ['Sudah diperiksa', 'approved'], dibuka: ['Dibuka lagi', 'cancelled'] };
const hari = (x: { dari: string; tanggal: string }) => (x.dari === x.tanggal ? tgl(x.tanggal) : `${tgl(x.dari)} sampai ${tgl(x.tanggal)}`);
const selisih = (n: number) => (n === 0 ? 'Tidak ada selisih' : `${n > 0 ? 'Lebih' : 'Kurang'} ${rp(Math.abs(n))}`);

type Hitung = Pick<Tutup, 'dari' | 'tanggal' | 'kas_awal' | 'uang_fisik' | 'belum_tercatat' | 'disetor' | 'tunai_masuk' | 'tunai_keluar' | 'qris' | 'transfer' | 'selisih'>;

/** Isi popup sebelum tutup buku: modal, uang masuk dan keluar, isi laci, lalu cocok atau tidak dan yang biasanya menyebabkan selisihnya. */
function RingkasTutup({ r, tunggu }: { r: Hitung; tunggu: [number, string, string][] }) {
  const kurang = r.selisih < 0;
  return (
    <div className="stack">
      <div className="dua-ringkas">
      <RingkasUang untuk="Uang di laci" baris={[
        ['Modal (uang awal di laci)', rp(r.kas_awal)], ['Cash diterima', rp(r.tunai_masuk)], ['Pengeluaran dari laci', rp(-r.tunai_keluar)], ['Seharusnya ada di laci', rp(r.kas_awal + r.tunai_masuk - r.tunai_keluar), true],
        ['Uang di laci, hasil hitungan', rp(r.uang_fisik)], r.belum_tercatat > 0 && ['Di antaranya belum tercatat', rp(r.belum_tercatat)], [r.selisih === 0 ? 'Cocok' : 'Selisih', selisih(r.selisih), true],
      ]} />
      <RingkasUang untuk="Bukan cash, dan setoran" baris={[['Transfer', rp(r.transfer)], ['QRIS', rp(r.qris)], ['Disetor dari laci', rp(r.disetor)], ['Tinggal di laci', rp(r.uang_fisik - r.belum_tercatat - r.disetor), true]]} />
      </div>
      {r.selisih !== 0 && <div className="peringatan"><strong>Uang di laci {kurang ? 'kurang' : 'lebih'} {rp(Math.abs(r.selisih))} dari catatan.</strong> Yang biasanya menyebabkannya:
        <ul>
          {tunggu.filter(([, , ke]) => ke.startsWith('/pengeluaran') === kurang).map(([n, l]) => <li key={l}>{n} {l}.</li>)}
          {kurang ? <><li>Pengeluaran cash belum dicatat.</li><li>Pembayaran QRIS atau transfer tercatat sebagai cash.</li><li>Uang kembalian terlalu banyak.</li></>
            : <><li>Pembayaran cash belum dicatat.</li><li>Pembayaran cash tercatat sebagai QRIS atau transfer.</li><li>Uang kembalian terlalu sedikit.</li></>}
          <li>Salah hitung. Klik Batal untuk menghitung ulang; hitungan ini tetap terlihat oleh pemeriksa.</li>
        </ul></div>}
      <p style={{ margin: 0 }}>Angkanya tidak bisa diubah setelah ini. Uang yang dicatat sesudahnya masuk hari berikutnya.</p>
    </div>
  );
}

/** Uang dihitung dulu, baru angka sistemnya tampil, supaya hitungannya jujur. */
function FormTutup({ s, onDone }: { s: Siap; onDone: (x: Tutup) => void }) {
  const fm = useForm();
  const [f, setF] = useState({ tanggal: s.hari_ini, kas_awal: '', uang_fisik: '', belum_tercatat: '0', disetor: '0', catatan: '' });
  const [adaBelum, setAdaBelum] = useState(false);
  const { menunggu: m } = s;
  const tunggu = [
    [m.pendaftaran_tunai, 'pendaftaran tunai belum disetujui', '/registrasi'], [m.konfirmasi_tunai, 'pembayaran tunai dari siswa belum diperiksa', '/approval?jenis=bayar'], [m.pengeluaran_loket, 'pengeluaran kas loket belum dicatat dibayar', '/pengeluaran?status=approved'],
  ].filter(([n]) => (n as number) > 0) as [number, string, string][];
  const sisa = Number(f.uang_fisik || 0) - Number(f.belum_tercatat || 0) - Number(f.disetor || 0);
  return (
    <form className="panel stack" noValidate onSubmit={fm.submit(async () => {
      const isi = { tanggal: f.tanggal, ...(s.pertama ? { kas_awal: Number(f.kas_awal) } : {}), uang_fisik: Number(f.uang_fisik), belum_tercatat: adaBelum ? Number(f.belum_tercatat || 0) : 0, disetor: Number(f.disetor || 0), catatan: f.catatan || undefined };
      const r = await api<Hitung>('/tutup-buku/ringkasan', { method: 'POST', body: JSON.stringify(isi) });
      const tanya = { title: `Tutup buku ${hari(r)}?`, message: <RingkasTutup r={r} tunggu={tunggu} />, confirmLabel: 'Tutup buku', lebar: true };
      const catatan = r.selisih === 0 ? (await ui.confirm(tanya)) && f.catatan : await ui.ask({ ...tanya, label: 'Kenapa ada selisih? *', required: true, maxLength: 500, awal: f.catatan });
      if (catatan === false || catatan === null) return;
      const x = await api<Tutup>('/tutup-buku', { method: 'POST', body: JSON.stringify({ ...isi, catatan: catatan || undefined, selisih: r.selisih }) });
      ui.toast(x.selisih === 0 ? 'Buku ditutup. Uangnya cocok.' : 'Buku ditutup. Selisihnya menunggu diperiksa.'); onDone(x);
    })}>
      <div><h2 style={{ margin: 0 }}>Tutup buku {hari({ dari: s.dari, tanggal: s.hari_ini })}</h2>{s.dari < s.hari_ini && <span className="muted">Hari yang terlewat ikut ditutup sekaligus.</span>}</div>
      {tunggu.length > 0 && <div className="notice"><strong>Selesaikan dulu bila uangnya sudah berpindah:</strong><ul style={{ margin: '4px 0 0' }}>{tunggu.map(([n, l, ke]) => <li key={ke}><Link to={ke}>{n} {l}</Link></li>)}</ul></div>}
      <div className="grid2">
        {s.dari < s.hari_ini && <Field label="Tutup sampai tanggal *" name="tanggal" error={fm.errors.tanggal}><input type="date" required min={s.dari} max={s.hari_ini} value={f.tanggal} onChange={(e) => setF({ ...f, tanggal: e.target.value })} /></Field>}
        {s.pertama && <Field label="Uang di loket saat hari dimulai (Rp) *" name="kas_awal" hint="Hanya ditanya sekali. Berikutnya terisi dari sisa hari sebelumnya." error={fm.errors.kas_awal}><InputRupiah required value={f.kas_awal} onChange={(kas_awal) => setF({ ...f, kas_awal })} /></Field>}
        <Field label="Uang tunai di loket sekarang (Rp) *" name="uang_fisik" hint="Hitung semua uang di laci, termasuk uang kembalian" error={fm.errors.uang_fisik}><InputRupiah required value={f.uang_fisik} onChange={(uang_fisik) => setF({ ...f, uang_fisik })} /></Field>
        <Field label="Disetor dari uang itu (Rp)" name="disetor" hint="Ke kas kantor atau bank. Isi 0 bila tidak ada." error={fm.errors.disetor}><InputRupiah max={Number(f.uang_fisik || 0)} value={f.disetor} onChange={(disetor) => setF({ ...f, disetor })} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={adaBelum} onChange={(e) => setAdaBelum(e.target.checked)} />Ada uang di laci yang memang belum tercatat di portal</label>
      {adaBelum && <Field label="Jumlah yang belum tercatat (Rp) *" name="belum_tercatat" hint="Misalnya uang pendaftaran yang belum disetujui" error={fm.errors.belum_tercatat}><InputRupiah min={1} max={Number(f.uang_fisik || 0)} required value={f.belum_tercatat} onChange={(belum_tercatat) => setF({ ...f, belum_tercatat })} /></Field>}
      <Field label={adaBelum ? 'Uang apa yang belum tercatat *' : 'Catatan'} name="catatan" error={fm.errors.catatan}><input required={adaBelum} maxLength={500} value={f.catatan} onChange={(e) => setF({ ...f, catatan: e.target.value })} /></Field>
      {f.uang_fisik !== '' && sisa >= 0 && <p className="muted" style={{ margin: 0 }}>Uang yang tinggal di loket untuk hari berikutnya: <strong>{rp(sisa)}</strong></p>}
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div><button className="primary tombol-ikon" disabled={fm.busy}><LockKeyhole size={16} aria-hidden />Tutup buku</button></div>
    </form>
  );
}

function RincianTutup({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [d, setD] = useState<Tutup | null>(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => { api<Tutup>(`/tutup-buku/${id}`).then((x) => { setD(x); setErr(''); }).catch((e) => setErr(e.message)); }, [id, tick]);
  if (!d) return <div className="panel">{err ? <p className="error" role="alert">{err}</p> : <Loading />}</div>;
  const kirim = async (method: string, path: string, body: object, ok: string) => { try { await api(`/tutup-buku/${id}/${path}`, { method, body: JSON.stringify(body) }); ui.toast(ok); onChanged(); } catch (e) { ui.toast((e as Error).message, 'error'); } setTick((t) => t + 1); };
  const catat = async () => { const catatan = await ui.ask({ title: 'Jelaskan selisihnya', message: selisih(d.selisih), label: 'Penjelasan', required: true, confirmLabel: 'Simpan' }); if (catatan) kirim('PATCH', 'catatan', { catatan }, 'Penjelasan disimpan.'); };
  const periksa = async () => { const hasil = await ui.ask({ title: 'Selesai diperiksa?', message: `${hari(d)}. ${selisih(d.selisih)}.`, label: 'Hasil pemeriksaan', required: true, minLength: 3, confirmLabel: 'Tandai sudah diperiksa' }); if (hasil) kirim('POST', 'periksa', { hasil }, 'Tutup buku sudah diperiksa.'); };
  const buka = async () => { const alasan = await ui.ask({ title: `Buka lagi ${hari(d)}?`, message: 'Harinya harus dihitung dan ditutup ulang. Hanya untuk salah hitung; pembayaran yang salah dicatat cukup dikoreksi.', label: 'Alasan', required: true, minLength: 3, confirmLabel: 'Buka lagi', danger: true }); if (alasan) kirim('POST', 'buka', { alasan }, 'Harinya dibuka lagi.'); };
  const [l, c] = STATUS[d.status] ?? [d.status, ''];
  const seharusnya = d.kas_awal + d.tunai_masuk - d.tunai_keluar;
  const baris = (k: string, v: string, tebal = false) => <li key={k}><span>{tebal ? <strong>{k}</strong> : k}</span><b>{v}</b></li>;
  return (
    <div className="panel stack">
      <div><h2 style={{ margin: 0 }}>{hari(d)} <span className={`status ${c}`}>{l}</span></h2><span className="muted">Ditutup {d.ditutup_oleh_nama ?? '-'}, {tglJam(d.ditutup_at)}</span></div>
      <div className="card-lite"><div className="tg-angka"><div className="utama"><span>Selisih</span><b>{selisih(d.selisih)}</b></div>{d.koreksi !== 0 && <div><span>Setelah koreksi</span><b>{selisih(d.selisih - d.koreksi)}</b></div>}</div>
        {d.catatan && <span>Penjelasan: {d.catatan}</span>}{d.hasil && <span>Hasil pemeriksaan: {d.hasil} <span className="muted">({d.diperiksa_oleh_nama ?? '-'}, {tglJam(d.diperiksa_at)})</span></span>}
        {d.dibuka_at && <span>Dibuka lagi: {d.dibuka_alasan} <span className="muted">({d.dibuka_oleh_nama ?? '-'}, {tglJam(d.dibuka_at)})</span></span>}</div>
      {(d.boleh_periksa || d.boleh_buka || (d.milik && d.status === 'perlu_diperiksa')) && <div className="actions">
        {d.boleh_periksa && <button className="primary" onClick={periksa}>Tandai sudah diperiksa</button>}
        {d.milik && d.status === 'perlu_diperiksa' && <button className={d.boleh_periksa ? '' : 'primary'} onClick={catat}>{d.catatan ? 'Ubah penjelasan' : 'Jelaskan selisihnya'}</button>}
        {d.boleh_buka && <button onClick={buka}>Buka lagi</button>}
      </div>}
      {!d.rinci ? <p className="muted" style={{ margin: 0 }}>Rincian uangnya hanya tampil pada hari buku ditutup.</p> : <>
        <h3 style={{ margin: 0 }}>Uang tunai di loket</h3>
        <ul className="baris">{baris('Uang awal', rp(d.kas_awal))}{baris('Diterima dari siswa', rp(d.tunai_masuk))}{baris('Keluar untuk pengeluaran', rp(-d.tunai_keluar))}{baris('Seharusnya ada', rp(seharusnya), true)}{baris('Hasil hitungan', rp(d.uang_fisik), true)}
          {d.belum_tercatat > 0 && baris('Di antaranya belum tercatat', rp(d.belum_tercatat))}{baris('Disetor', rp(d.disetor))}{baris('Tinggal di loket', rp(d.uang_fisik - d.belum_tercatat - d.disetor))}</ul>
        <h3 style={{ margin: 0 }}>Bukan tunai</h3>
        <ul className="baris">{baris('QRIS', rp(d.qris))}{baris('Transfer bank', rp(d.transfer))}</ul>
        <small className="muted">Cocokkan dengan mutasi rekening. Tidak ikut menghitung selisih.</small>
      </>}
      {!!d.hitungan?.length && <><h3 style={{ margin: 0 }}>Hitungan sebelum diganti</h3><ul className="baris">{d.hitungan.map((x, i) => <li key={i}><span>{rp(x.uang_fisik)}{x.belum_tercatat > 0 && `, ${rp(x.belum_tercatat)} belum tercatat`}<br /><small className="muted">{tglJam(x.pada)}</small></span><b>{selisih(x.selisih)}</b></li>)}</ul><small className="muted">Dimasukkan lebih dulu, lalu diganti setelah selisihnya terlihat.</small></>}
      {!!d.penerima?.length && <><h3 style={{ margin: 0 }}>Tunai menurut penerima</h3><ul className="baris">{d.penerima.map((x) => baris(`${x.nama ?? '-'}, ${x.n} pembayaran`, rp(x.tunai)))}</ul></>}
      {!!d.keluar?.length && <><h3 style={{ margin: 0 }}>Keluar dari loket</h3><ul className="baris">{d.keluar.map((x, i) => <li key={i}><span>{x.keterangan}<br /><small className="muted">{x.nomor}, {x.oleh ?? '-'}</small></span><b>{rp(x.jumlah)}</b></li>)}</ul></>}
      {!!d.koreksi_rinci?.length && <><h3 style={{ margin: 0 }}>Koreksi setelah ditutup</h3><ul className="baris">{d.koreksi_rinci.map((x, i) => <li key={i}><span>{x.alasan}<br /><small className="muted">{tglJam(x.decided_at)}</small></span><b>{rp(x.jumlah)}</b></li>)}</ul></>}
    </div>
  );
}

/** Isi tab Selisih kas di halaman Persetujuan. */
export function SelisihMenunggu() {
  const list = usePaged<Tutup>('/tutup-buku', { status: 'perlu_diperiksa', pageSize: '50' });
  const [sel, setSel] = useState<string | null>(null);
  const rows = list.items.filter((x) => x.boleh_periksa);
  return (
    <section className="panel stack">
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {!list.data ? <Loading /> : !rows.length && <Kosong judul="Tidak ada selisih kas yang perlu diperiksa">Tutup buku yang uangnya tidak cocok, atau ada uang yang belum tercatat, muncul di sini.</Kosong>}
      <Potong rows={rows}>{(isi, pager) => <>{isi.map((x) => <div key={x.id} className="klaim-row"><div className="toolbar"><span><strong>{selisih(x.selisih)}</strong>, {hari(x)}<br /><small className="muted">Ditutup {x.ditutup_oleh_nama ?? '-'}. {x.catatan ? `Penjelasan: ${x.catatan}` : 'Belum ada penjelasan.'}</small></span><button onClick={() => setSel(x.id)}>Periksa</button></div></div>)}{pager}</>}</Potong>
      {sel && <Drawer onClose={() => setSel(null)}><RincianTutup id={sel} onChanged={list.reload} /></Drawer>}
    </section>
  );
}

export default function TutupBuku() {
  const { allowed } = useAuth();
  const menutup = allowed('tutup_buku', 'create');
  const list = usePaged<Tutup>('/tutup-buku');
  const [siap, setSiap] = useState<Siap | null>(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const muat = useCallback(() => { if (menutup) api<Siap>('/tutup-buku/siap').then((x) => { setSiap(x); setErr(''); }).catch((e) => setErr(e.message)); }, [menutup]);
  useEffect(muat, [muat]);
  useRealtime(['tutup-buku', 'pengeluaran', 'registrasi', 'keuangan'], muat);
  const segar = () => { muat(); list.reload(); };
  return (
    <section className="stack">
      <AdaPersetujuan jenis="selisih" isi="selisih kas" />
      {err && <p className="error" role="alert">{err}</p>}
      {menutup && siap && (siap.sudah ? <p className="notice">Buku hari ini sudah ditutup. Uang yang dicatat sekarang masuk hari berikutnya.</p>
        : <FormTutup key={siap.dari} s={siap} onDone={(x) => { segar(); setSel(x.id); }} />)}
      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Riwayat tutup buku</h3>
        {list.error && <p className="error" role="alert">{list.error}</p>}
        <table data-kartu="Tanggal,Selisih,Status">
          <thead><tr><th>Tanggal</th><th>Selisih</th><th>Status</th><th>Ditutup oleh</th><th className="kol-aksi">Aksi</th></tr></thead>
          <tbody>
            {list.data && !list.items.length && <BarisKosong kolom={5} judul="Belum ada tutup buku">Front Office menghitung uang di loket setiap akhir hari, lalu menutup bukunya di sini.</BarisKosong>}
            {list.items.map((x) => { const [l, c] = STATUS[x.status] ?? [x.status, '']; return (
              <tr key={x.id} className={x.status === 'dibuka' ? 'dim' : ''}><td>{hari(x)}</td><td>{selisih(x.selisih)}</td><td><span className={`status ${c}`}>{l}</span></td><td>{x.ditutup_oleh_nama ?? '-'}<br /><small className="muted">{tglJam(x.ditutup_at)}</small></td>
                <td><div className="actions"><Aksi ikon={Eye} label="Lihat rincian" onClick={() => setSel(x.id)} /></div></td></tr>); })}
          </tbody>
        </table>
        <Pager data={list.data} onPage={list.setPage} />
      </div>
      {sel && <Drawer onClose={() => setSel(null)}><RincianTutup key={sel} id={sel} onChanged={segar} /></Drawer>}
    </section>
  );
}
