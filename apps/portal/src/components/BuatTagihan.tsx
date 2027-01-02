import { bulanSingkat, geserBulan, isiRentang, PRIVAT, TIPE_LABEL, type RentangBulan } from '@ecc/shared';
import { useEffect, useRef, useState } from 'react';
import { bukaKwitansi, hariIniWib, InputRupiah, PilihBulan, PilihMetode, rupiah as rp, tgl, type BarisUang } from '@ecc/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { useForm } from '../form';
import Field from './Field';
import { barisBayar, konfirmasiUang } from './konfirmasiUang';
import Loading from './Loading';

export type JenisTagihan = 'course_fee' | 'buku' | 'ujian' | 'lainnya';
export interface SiswaHit { id: string; nama: string; no_induk: string; program_aktif?: string | null; /** Tanggal daftar, batas awal bulan tagihan. */ daftar?: string }
interface Buku { id: string; judul: string; harga: number; stok: number; dibeli: boolean; untuk?: string }
interface BukuSiswa { program: { id: string; program: string; level: string; buku: Buku[] }[]; lain: Buku[] }
interface Kwitansi { id: string; nomor: string; siswa_nama: string; no_induk: string; deskripsi: string; tanggal: string; jumlah: number; metode: string; dicatat_oleh: string | null; total_tagihan: number; sisa_setelah: number }

const JENIS: [JenisTagihan, string][] = [['course_fee', 'Biaya kursus'], ['buku', 'Buku'], ['ujian', 'Ujian / try out'], ['lainnya', 'Lain-lain']];

/** Siswa dipilih lebih dulu; isian lain baru muncul setelahnya. `semua` = termasuk siswa nonaktif, untuk melihat tagihan lama. */
export function PilihSiswa({ onPilih, error, label = 'Nama siswa *', semua = false }: { onPilih: (s: SiswaHit) => void; error?: string; label?: string; semua?: boolean }) {
  const [cari, setCari] = useState('');
  const [hits, setHits] = useState<SiswaHit[] | null>(null);
  useEffect(() => {
    const q = cari.trim();
    if (q.length < 2) return setHits(null);
    let live = true;
    const t = setTimeout(() => api<{ items: SiswaHit[] }>(`/siswa?q=${encodeURIComponent(q)}&pageSize=8${semua ? '' : '&status=active'}`).then((d) => { if (live) setHits(d.items); }).catch(() => { if (live) setHits([]); }), 250);
    return () => { live = false; clearTimeout(t); };
  }, [cari, semua]);
  return (
    <>
      <Field label={label} name="siswa_id" hint="Ketik nama atau nomor induk, lalu pilih siswanya" error={error}><input type="search" autoFocus={!semua} autoComplete="off" value={cari} onChange={(e) => setCari(e.target.value)} /></Field>
      {hits?.length === 0 && <p className="muted" style={{ margin: 0 }}>Tidak ada siswa{!semua && ' aktif'} yang cocok.</p>}
      {!!hits?.length && <ul className="plain">{hits.map((s) => <li key={s.id}><button type="button" className="pilih-siswa" onClick={() => onPilih(s)}><strong>{s.nama}</strong><small className="muted">{s.no_induk}{s.program_aktif && `, ${s.program_aktif}`}</small></button></li>)}</ul>}
    </>
  );
}

/** Buku level siswa tampil langsung per program dan dicentang sendiri oleh staf (keputusan pemilik); buku di luar levelnya lewat "Buku lain". `pilih`: buku_id ke jumlah. */
function PilihBuku({ data, pilih, onPilih, error }: { data: BukuSiswa; pilih: Record<string, string>; onPilih: (p: Record<string, string>) => void; error?: string }) {
  const ubah = (id: string, qty: string | null) => { const x = { ...pilih }; if (qty === null) delete x[id]; else x[id] = qty; onPilih(x); };
  const baris = (b: Buku) => (
    <li key={b.id} className="klaim-row jual-buku">
      <label className="check"><input type="checkbox" checked={b.id in pilih} disabled={b.stok < 1} onChange={(e) => ubah(b.id, e.target.checked ? '1' : null)} />
        <span><strong>{b.judul}</strong><br /><small className="muted">{rp(b.harga)}, {b.stok < 1 ? 'stok habis' : `stok ${b.stok}`}{b.dibeli && ', sudah pernah dibeli'}</small></span></label>
      {b.id in pilih && <input type="number" aria-label={`Jumlah ${b.judul}`} name={`qty-${b.id}`} min={1} max={Math.min(100, b.stok)} required value={pilih[b.id]} onChange={(e) => ubah(b.id, e.target.value)} />}
    </li>
  );
  const lainDipilih = data.lain.filter((b) => b.id in pilih);
  return (
    <div className="stack">
      {data.program.map((p) => (
        <div key={p.id} className="stack"><h4 style={{ margin: 0 }}>{p.program} - {p.level}</h4>
          {p.buku.length ? <ul className="plain">{p.buku.map(baris)}</ul> : <p className="muted" style={{ margin: 0 }}>Belum ada buku untuk level ini, atau harganya belum diisi.</p>}</div>
      ))}
      {data.program.length === 0 && <p className="muted" style={{ margin: 0 }}>Siswa ini tidak punya program aktif. Pilih bukunya di bawah.</p>}
      {lainDipilih.length > 0 && <ul className="plain">{lainDipilih.map(baris)}</ul>}
      {data.lain.some((b) => !(b.id in pilih)) && <Field label="Buku lain" name="buku_lain" hint="Untuk buku di luar level siswa"><select value="" onChange={(e) => e.target.value && ubah(e.target.value, '1')}>
        <option value="">Pilih buku lain</option>{data.lain.filter((b) => !(b.id in pilih)).map((b) => <option key={b.id} value={b.id} disabled={b.stok < 1}>{b.judul}{b.untuk && ` (${b.untuk})`} - {rp(b.harga)}, {b.stok < 1 ? 'stok habis' : `stok ${b.stok}`}</option>)}</select></Field>}
      {error && <p className="field-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </div>
  );
}

/** Buat tagihan satu siswa, dan bila uangnya langsung diterima, pembayaran serta kwitansinya sekaligus. */
export default function BuatTagihan({ awal, onDone, onChanged, onClose }: { awal: JenisTagihan; onDone: (m: string) => void; onChanged: () => void; onClose: () => void }) {
  const fm = useForm();
  const [siswa, setSiswa] = useState<SiswaHit | null>(null);
  const [jenis, setJenis] = useState<JenisTagihan>(awal);
  const [f, setF] = useState({ enrollment_id: '', ujian_id: '', keterangan: '', jumlah: '', jatuh_tempo: '', program_id: '' });
  // koordinator hanya menagih programnya, jadi tagihannya selalu milik satu program
  const satuProgram = useAuth().cakupan('tagihan', 'create') === 'program';
  const [enr, setEnr] = useState<{ id: string; program_id: number; program: string; level: string; gratis: boolean; privat: boolean; diskon: number; harga_privat: number | null; opsi: { tipe: string; bulan: number; harga: number }[]; /** Bulan (YYYY-MM) yang sudah ditagih. */ tertagih: string[] }[]>([]);
  const [cuti, setCuti] = useState<string[]>([]);
  /** Bulan yang dipilih; null = bulan pertama yang belum ditagih. */
  const [rentang, setRentang] = useState<RentangBulan | null>(null);
  const [tahun, setTahun] = useState<number | null>(null);
  const [buku, setBuku] = useState<BukuSiswa | null>(null);
  const [pilih, setPilih] = useState<Record<string, string>>({});
  const [ujians, setUjians] = useState<{ id: string; nama: string; biaya: number }[]>([]);
  const [lunas, setLunas] = useState(true);
  const [byr, setByr] = useState({ metode: '', tanggal: hariIniWib() });
  const [gagal, setGagal] = useState('');
  const [selesai, setSelesai] = useState<Kwitansi[] | null>(null);
  const pilihProgram = (id: string) => { setF((x) => ({ ...x, enrollment_id: id })); setRentang(null); setTahun(null); fm.clear(); };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  useEffect(() => { api<{ items: typeof ujians }>('/akademik/ujian?pageSize=500').then((d) => setUjians(d.items.filter((u) => u.biaya > 0))).catch(() => {}); }, []);
  const kini = useRef(''); // jawaban untuk siswa yang sudah diganti diabaikan
  const muatBuku = (id: string) => api<BukuSiswa>(`/keuangan/siswa/${id}/buku`).then((d) => { if (kini.current === id) setBuku(d); });
  const pilihSiswa = (s: SiswaHit) => {
    kini.current = s.id; setSiswa(s); setEnr([]); setBuku(null); setPilih({}); setGagal(''); fm.clear();
    Promise.all([
      api<{ items: typeof enr; tanggal_daftar: string; cuti: string[] }>(`/keuangan/siswa/${s.id}/enrollment`).then((d) => { if (kini.current !== s.id) return; setEnr(d.items); setCuti(d.cuti); setRentang(null); setTahun(null); setSiswa({ ...s, daftar: d.tanggal_daftar }); setF((x) => ({ ...x, enrollment_id: d.items[0]?.id ?? '', program_id: '' })); }),
      muatBuku(s.id),
    ]).catch((e) => setGagal(e.message));
  };
  const lagi = () => { setSelesai(null); setSiswa(null); setPilih({}); setF({ ...f, keterangan: '', jumlah: '', jatuh_tempo: '', ujian_id: '' }); setByr({ metode: '', tanggal: hariIniWib() }); fm.clear(); };

  const prog = enr.find((e) => e.id === f.enrollment_id), privat = !!prog?.privat;
  const bulanIni = hariIniWib().slice(0, 7), akhir = geserBulan(bulanIni, 12), daftar = siswa?.daftar?.slice(0, 7) ?? bulanIni;
  const alasanMati = (b: string) => (b < daftar || b > akhir ? '-' : prog?.tertagih.includes(b) ? 'Sudah ditagih' : cuti.includes(b) ? 'Cuti' : undefined);
  const bebas = Array.from({ length: 13 }, (_, i) => geserBulan(bulanIni, i)).find((b) => !alasanMati(b));
  const pilihan: RentangBulan | null = rentang ?? (bebas ? { mulai: bebas, jumlah: 1 } : null);
  const opsi = prog?.opsi.find((o) => o.bulan === pilihan?.jumlah);
  const thn = tahun ?? Number((pilihan?.mulai ?? bulanIni).slice(0, 4));
  const bulanThn = Array.from({ length: 12 }, (_, i) => `${thn}-${String(i + 1).padStart(2, '0')}`);
  // aturannya sama dengan server: diskon siswa hanya memotong tagihan satu bulan
  const totalKursus = !opsi ? null : prog!.gratis ? 0 : opsi.bulan === 1 ? Math.max(0, opsi.harga - prog!.diskon) : opsi.harga;
  const semuaBuku = buku ? [...buku.program.flatMap((p) => p.buku), ...buku.lain] : [];
  const harga = new Map(semuaBuku.map((b) => [b.id, b.harga]));
  const total = jenis === 'buku' ? Object.entries(pilih).reduce((n, [id, q]) => n + (harga.get(id) ?? 0) * (Number(q) || 0), 0)
    : jenis === 'ujian' ? ujians.find((u) => u.id === f.ujian_id)?.biaya ?? 0 : jenis === 'lainnya' ? Number(f.jumlah) || 0 : 0;
  // biaya kursus dihitung server dari tarif dan diskon, jadi pembayarannya dicatat dari rincian tagihan
  const bisaLunas = jenis !== 'course_fee', bayar = bisaLunas && lunas;

  if (selesai) return (
    <div className="panel stack">
      <h2 style={{ margin: 0 }}>Pembayaran tersimpan</h2>
      <p style={{ margin: 0 }}><strong>{rp(selesai.reduce((n, k) => n + k.jumlah, 0))}</strong> dari {siswa?.nama} sudah dicatat lunas.</p>
      <ul className="plain">{selesai.map((k) => <li key={k.id} className="klaim-row"><div className="toolbar"><span>{k.deskripsi}<br /><strong>{rp(k.jumlah)}</strong></span>
        <button type="button" onClick={() => bukaKwitansi({ nomor: k.nomor, siswa: k.siswa_nama, noInduk: k.no_induk, deskripsi: k.deskripsi, tanggal: k.tanggal, jumlah: k.jumlah, metode: k.metode, dicatatOleh: k.dicatat_oleh, totalTagihan: k.total_tagihan, sisa: k.sisa_setelah })}>Lihat kwitansi</button></div></li>)}</ul>
      <div className="actions"><button type="button" className="primary" onClick={onClose}>Selesai</button><button type="button" onClick={lagi}>Buat untuk siswa lain</button></div>
    </div>
  );
  return (
    <form className="panel stack" noValidate onSubmit={fm.submit(async () => {
      if (!siswa) return fm.setErrors({ siswa_id: 'Pilih siswa terlebih dahulu' });
      if (jenis === 'course_fee' && !privat && !f.enrollment_id) return fm.setErrors({ enrollment_id: 'Pilih program' });
      if (jenis === 'course_fee' && !privat && (!pilihan || !opsi)) return fm.setErrors({ periode: pilihan ? 'Tarif untuk jumlah bulan ini belum diatur' : 'Pilih bulannya' });
      if (jenis === 'buku' && !Object.keys(pilih).length) return fm.setErrors({ items: 'Pilih minimal satu buku' });
      const isi = jenis === 'course_fee' ? privat ? { enrollment_id: f.enrollment_id, tipe: PRIVAT } : { enrollment_id: f.enrollment_id, tipe: opsi?.tipe, periode: pilihan?.mulai }
        : jenis === 'buku' ? { items: Object.entries(pilih).map(([buku_id, qty]) => ({ buku_id, qty: Number(qty) })) }
        : jenis === 'ujian' ? { ujian_id: f.ujian_id }
        : { keterangan: f.keterangan, jumlah: Number(f.jumlah), jatuh_tempo: (!bayar && f.jatuh_tempo) || undefined, program_id: f.program_id ? Number(f.program_id) : undefined };
      const kursus = privat ? (prog!.gratis ? 0 : prog!.harga_privat) : totalKursus;
      const rinci: BarisUang[] = jenis === 'course_fee' ? [[`${prog?.program} - ${prog?.level}`, privat ? TIPE_LABEL[PRIVAT] : `${bulanSingkat(pilihan!.mulai)}${pilihan!.jumlah > 1 ? ` s.d. ${bulanSingkat(geserBulan(pilihan!.mulai, pilihan!.jumlah - 1))}` : ''}`],
        opsi?.bulan === 1 && !prog!.gratis && prog!.diskon > 0 && ['Sudah dikurangi diskon', rp(prog!.diskon)], ['Total tagihan', kursus === null ? 'Tarif belum diatur' : rp(kursus), true]]
        : [...(jenis === 'buku' ? Object.entries(pilih).map(([id, q]): BarisUang => [`${semuaBuku.find((b) => b.id === id)?.judul} x ${q}`, rp((harga.get(id) ?? 0) * Number(q))]) : [[jenis === 'ujian' ? ujians.find((u) => u.id === f.ujian_id)?.nama : f.keterangan, rp(total)] as const]), ...barisBayar(total, bayar ? total : 0, byr.metode), bayar && ['Tanggal bayar', tgl(byr.tanggal)]];
      if (!(await konfirmasiUang({ title: bayar ? 'Catat pembayaran ini?' : 'Buat tagihan ini?', untuk: `${siswa.nama}, ${siswa.no_induk}`, baris: rinci, catatan: bayar ? 'Tagihannya langsung lunas dan kwitansinya dibuat.' : 'Belum ada uang yang dicatat.', confirmLabel: bayar ? 'Simpan dan catat lunas' : 'Buat tagihan' }))) return;
      try {
        const r = await api<{ kwitansi: Kwitansi[] }>('/keuangan/tagihan', { method: 'POST', body: JSON.stringify({ jenis, siswa_id: siswa.id, ...isi, ...(bayar ? { bayar: { ...byr, total } } : {}) }) });
        if (bayar) { setSelesai(r.kwitansi); onChanged(); } else onDone('Tagihan dibuat.');
      } catch (e) { if (jenis === 'buku') await muatBuku(siswa.id).catch(() => {}); throw e; }
    })}>
      <h2 style={{ margin: 0 }}>{awal === 'buku' ? 'Jual buku' : 'Buat tagihan'}</h2>
      {!siswa ? <PilihSiswa onPilih={pilihSiswa} error={fm.errors.siswa_id} /> : <>
        <div className="card-lite"><div className="toolbar"><span><strong>{siswa.nama}</strong><br /><small className="muted">{siswa.no_induk}{enr.length > 0 && `, ${enr.map((e) => `${e.program} - ${e.level}`).join(', ')}`}</small></span><button type="button" onClick={lagi}>Ganti siswa</button></div></div>
        {fm.errors.siswa_id && <p className="error" role="alert">{fm.errors.siswa_id}</p>}
        {gagal && <p className="error" role="alert">{gagal}</p>}
        {awal !== 'buku' && <Field label="Jenis *" name="jenis"><select value={jenis} onChange={(e) => { fm.clear(); setJenis(e.target.value as JenisTagihan); }}>{JENIS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>}
        {jenis === 'course_fee' && <div className="grid2">
          <Field label="Program *" name="enrollment_id" error={fm.errors.enrollment_id}><select required value={f.enrollment_id} onChange={(e) => pilihProgram(e.target.value)}><option value="">Pilih program</option>{enr.map((e) => <option key={e.id} value={e.id}>{e.program} - {e.level}{e.privat ? ' (privat)' : ''}{e.gratis ? ' (gratis)' : ''}</option>)}</select></Field>
          {privat ? <p className="muted">Paket berikutnya: {TIPE_LABEL[PRIVAT]}, sesuai tarif privat levelnya.{fm.errors.tipe && <span className="field-error" role="alert" style={{ display: 'block' }}>{fm.errors.tipe}</span>}</p> : null}
        </div>}
        {jenis === 'course_fee' && prog && !privat && <div className="card-lite stack">
          <div className="toolbar"><strong>Pilih bulan yang ditagih</strong>
            <div className="kb-tahun"><button type="button" aria-label="Tahun sebelumnya" disabled={thn <= Number(daftar.slice(0, 4))} onClick={() => setTahun(thn - 1)}>‹</button><strong aria-live="polite">{thn}</strong>
              <button type="button" aria-label="Tahun berikutnya" disabled={thn >= Number(akhir.slice(0, 4))} onClick={() => setTahun(thn + 1)}>›</button></div></div>
          <PilihBulan label="Bulan yang ditagih" bulan={bulanThn} maks={Math.max(1, ...prog.opsi.map((o) => o.bulan))} value={pilihan ?? { mulai: bulanIni, jumlah: 0 }} onChange={(r) => { setRentang(r); fm.clear(); }}
            mati={Object.fromEntries([...bulanThn, ...(pilihan ? isiRentang({ mulai: geserBulan(pilihan.mulai, -12), jumlah: 30 }) : [])].flatMap((b) => { const x = alasanMati(b); return x ? [[b, x]] : []; }))} error={fm.errors.periode ?? fm.errors.tipe} />
          <small className="muted">Bulannya harus berurutan.{siswa.daftar && ` Siswa mendaftar ${tgl(siswa.daftar)}.`}</small>
          {pilihan && <div className="toolbar"><span>{bulanSingkat(pilihan.mulai)}{pilihan.jumlah > 1 && ` s.d. ${bulanSingkat(geserBulan(pilihan.mulai, pilihan.jumlah - 1))}`}{opsi && opsi.bulan > 1 && <><br /><small className="muted">{opsi.bulan} bulan x {rp(opsi.harga / opsi.bulan)}</small></>}{opsi?.bulan === 1 && !prog.gratis && prog.diskon > 0 && <><br /><small className="muted">Sudah dikurangi diskon {rp(prog.diskon)}</small></>}</span>
            <strong style={{ fontSize: 20, flex: 'none', marginLeft: 'auto' }}>{totalKursus === null ? 'Tarif belum diatur' : rp(totalKursus)}</strong></div>}
        </div>}
        {jenis === 'buku' && (buku ? <PilihBuku data={buku} pilih={pilih} onPilih={setPilih} error={fm.errors.items ?? fm.errors.qty ?? fm.errors.buku_id} /> : !gagal && <Loading />)}
        {jenis === 'ujian' && <Field label="Ujian / try out *" name="ujian_id" hint="Siswa harus terdaftar sebagai peserta" error={fm.errors.ujian_id}><select required value={f.ujian_id} onChange={set('ujian_id')}><option value="">Pilih</option>{ujians.map((u) => <option key={u.id} value={u.id}>{u.nama} - {rp(u.biaya)}</option>)}</select></Field>}
        {jenis === 'lainnya' && <div className="grid2">
          <Field label="Keterangan *" name="keterangan" hint="Tampil di tagihan dan kwitansi siswa" error={fm.errors.keterangan}><input required minLength={3} maxLength={150} placeholder="mis. Seragam, sertifikat" value={f.keterangan} onChange={set('keterangan')} /></Field>
          <Field label="Nominal (Rp) *" name="jumlah" error={fm.errors.jumlah}><InputRupiah min={1} required value={f.jumlah} onChange={(jumlah) => setF({ ...f, jumlah })} /></Field>
          {enr.length > 1 && <Field label={satuProgram ? 'Program *' : 'Program'} name="program_id" error={fm.errors.program_id}><select required={satuProgram} value={f.program_id} onChange={set('program_id')}><option value="">{satuProgram ? 'Pilih program' : 'Semua program siswa ini'}</option>{enr.map((e) => <option key={e.id} value={e.program_id}>{e.program}</option>)}</select></Field>}
          {!bayar && <Field label="Jatuh tempo" name="jatuh_tempo" hint="Kosongkan untuk 7 hari dari sekarang" error={fm.errors.jatuh_tempo}><input type="date" min={siswa.daftar} value={f.jatuh_tempo} onChange={set('jatuh_tempo')} /></Field>}
        </div>}
        {bisaLunas && <div className="card-lite">
          <div className="toolbar"><span>Total</span><strong style={{ fontSize: 20, flex: 'none', marginLeft: 'auto' }}>{rp(total)}</strong></div>
          <label className="check"><input type="checkbox" checked={lunas} onChange={(e) => setLunas(e.target.checked)} />Sudah dibayar lunas sekarang</label>
          {lunas ? <>
            <PilihMetode label="Cara bayar *" value={byr.metode} onChange={(metode) => setByr({ ...byr, metode })} error={fm.errors.metode} />
            <Field label="Tanggal bayar *" name="tanggal" error={fm.errors.tanggal}><input type="date" required max={hariIniWib()} value={byr.tanggal} onChange={(e) => setByr({ ...byr, tanggal: e.target.value })} /></Field>
          </> : <small className="muted">Tagihan muncul di akun siswa. Pembayaran sebagian dicatat dari rincian tagihannya.</small>}
        </div>}
        {(fm.error || fm.errors.total) && <p className="error" role="alert">{fm.error || fm.errors.total}</p>}
        <div className="actions"><button className="primary" disabled={fm.busy || (jenis === 'buku' && !buku)}>{bayar ? 'Simpan dan catat lunas' : 'Buat tagihan'}</button><button type="button" onClick={onClose}>Batal</button></div>
      </>}
    </form>
  );
}
