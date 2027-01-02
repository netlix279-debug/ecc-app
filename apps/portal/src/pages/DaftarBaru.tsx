import { barisBayar, konfirmasiUang } from '../components/konfirmasiUang';
import { ArrowLeft, CircleHelp } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { InputRupiah, prepareBukti, RegistrasiForm, RingkasanBiaya, rupiah as rp, useDataPendaftaran, type BiayaPick, type KonteksStaf, type Upload } from '@ecc/ui';
import { PRIVAT, TIPE_LABEL } from '@ecc/shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { useJagaIsian } from '../jaga';
import { alamatPanduan } from '../alamatPanduan';
import Field from '../components/Field';
import Loading from '../components/Loading';
import { barisTagihan, hitung, isiKeputusan, JadwalProgram, jadwalKurang, KEPUTUSAN_KOSONG, PutusanBiaya, type DataDaftar, type Keputusan } from '../components/KeputusanDaftar';

interface Hasil { nama: string; kode: string; no_induk: string; /** null = belum punya akun */ email_masuk: string | null; /** yang diketik staf */ email: string; /** tidak dikirim ke Staff */ total?: number; dibayar?: number }

/**
 * Pendaftaran yang diinput staf: satu halaman penuh berisi data siswa dan semua yang dulu diisi di halaman persetujuan.
 * Begitu disimpan, siswanya langsung aktif dan tagihannya dibuat; tidak ada persetujuan sesudahnya (keputusan pemilik).
 */
export default function DaftarBaru() {
  const nav = useNavigate();
  const [kotor, setKotor] = useState(false);
  const [hasil, setHasil] = useState<Hasil | null>(null);
  const [ke, setKe] = useState(0);
  useJagaIsian(kotor ? 'Pendaftaran ini' : '');
  useEffect(() => { document.title = 'Pendaftaran baru - ECC Portal'; return () => { document.title = 'ECC Portal'; }; }, []);
  const selesai = (h: Hasil) => { setKotor(false); setHasil(h); window.scrollTo({ top: 0 }); };
  return (
    <div className="penuh">
      <header className="navbar">
        <div className="nav-left"><Link className="icon-btn" to="/registrasi" aria-label="Kembali ke Registrasi" title="Kembali ke Registrasi"><ArrowLeft size={20} /></Link><h1 className="page-title">Pendaftaran baru</h1></div>
        <a className="icon-btn" href={alamatPanduan('/registrasi')} target="_blank" rel="noreferrer" aria-label="User manual" title="User manual (tab baru)"><CircleHelp size={20} /></a>
      </header>
      <main className="page" id="isi">
        {hasil
          ? <Selesai h={hasil} onLagi={() => { setHasil(null); setKe(ke + 1); }} />
          : <div onInput={() => setKotor(true)}><Formulir key={ke} onSelesai={selesai} onBatal={() => nav('/registrasi')} /></div>}
      </main>
    </div>
  );
}

function Selesai({ h, onLagi }: { h: Hasil; onLagi: () => void }) {
  const { allowed } = useAuth();
  const sisa = (h.total ?? 0) - (h.dibayar ?? 0);
  return (
    <div className="panel stack selesai" role="status">
      <h2 style={{ margin: 0 }}>{h.nama} sudah terdaftar</h2>
      <dl className="kv">
        <div><dt>No. induk</dt><dd>{h.no_induk}</dd></div>
        <div><dt>Kode pendaftaran</dt><dd>{h.kode}</dd></div>
        <div><dt>Email untuk masuk</dt><dd>{h.email_masuk ?? 'Belum punya akun (password tidak diisi)'}</dd></div>
        {h.total !== undefined && <><div><dt>Total tagihan</dt><dd>{rp(h.total)}</dd></div><div><dt>Diterima</dt><dd>{rp(h.dibayar ?? 0)}</dd></div><div><dt>Sisa</dt><dd>{sisa > 0 ? rp(sisa) : 'Lunas'}</dd></div></>}
      </dl>
      {h.email_masuk && h.email && h.email_masuk !== h.email && <p className="notice">{h.email} sudah dipakai akun lain, jadi siswa ini masuk dengan {h.email_masuk}. Beri tahu siswa atau walinya.</p>}
      <p className="muted" style={{ margin: 0 }}>{h.total === undefined ? 'Tagihannya sudah dibuat. Arahkan siswa ke Front Office untuk membayar.' : sisa > 0 ? 'Sisanya tercatat sebagai tagihan terbuka.' : 'Siswa sudah aktif.'}</p>
      <div className="actions">
        <button className="primary" onClick={onLagi}>Daftarkan siswa lain</button>
        <Link className="btn-buka" to={`/siswa?q=${encodeURIComponent(h.no_induk)}`}>Lihat data siswa</Link>
        {allowed('tagihan', 'read') && <Link className="btn-buka" to={`/tagihan?q=${encodeURIComponent(h.nama)}`}>Lihat tagihan</Link>}
      </div>
    </div>
  );
}

const kunci = (p: BiayaPick[]) => p.map((x) => `${x.program_id}:${x.level_id}`).join(',');

function Formulir({ onSelesai, onBatal }: { onSelesai: (h: Hasil) => void; onBatal: () => void }) {
  const { allowed } = useAuth();
  const canDiskon = allowed('diskon_daftar', 'update'), canGratis = allowed('buku_gratis', 'update'), canBebas = allowed('keringanan', 'update'), terimaUang = allowed('pembayaran', 'create');
  const { info, sekolah, error, muat } = useDataPendaftaran(api);
  const [k, setK] = useState<Keputusan>(KEPUTUSAN_KOSONG);
  const ubah = (x: Partial<Keputusan>) => setK((y) => ({ ...y, ...x }));
  const [waive, setWaive] = useState(false);
  /** Isian jumlah dibuat ulang setelah "Isi sesuai total", supaya pesan kesalahan lamanya hilang. */
  const [pas, setPas] = useState(0);
  const [bukti, setBukti] = useState<Upload | null>(null);
  const [galatBukti, setGalatBukti] = useState('');
  const [data, setData] = useState<{ kunci: string; d: DataDaftar } | null>(null);
  const [galat, setGalat] = useState('');
  const diminta = useRef('');
  const muatPilihan = useCallback((picks: BiayaPick[]) => {
    const key = kunci(picks);
    diminta.current = key; setGalat('');
    if (!key) return setData(null);
    api<DataDaftar>(`/registrasi/pilihan?picks=${key}`).then((d) => diminta.current === key && setData({ kunci: key, d })).catch((e) => diminta.current === key && setGalat((e as Error).message));
  }, []);

  if (!info) return <div className="panel stack">{error ? <><p className="error" role="alert">{error}</p><div><button onClick={muat}>Coba lagi</button></div></> : <Loading />}</div>;

  const untuk = (picks: BiayaPick[]) => (data && data.kunci === kunci(picks) && picks.length ? data.d : null);
  const angka = (c: Pick<KonteksStaf, 'picks' | 'buku'>) => {
    const d = untuk(c.picks);
    if (!d) return null;
    const registrasi = waive ? 0 : d.biaya_registrasi;
    const h = hitung(d, c.picks, c.buku, k, registrasi);
    const nilai = k.dibayar === 'total' ? String(h.total) : k.dibayar ?? (bukti || h.total === 0 ? String(h.total) : '');
    return { d, registrasi, ...h, nilai };
  };
  const tungguData = (c: Pick<KonteksStaf, 'picks'>) => galat ? <p className="error" role="alert">{galat} <button type="button" className="link" onClick={() => muatPilihan(c.picks)}>Coba lagi</button></p> : <Loading />;
  const pilihFile = async (f: File | undefined) => { if (!f) return; setGalatBukti(''); try { setBukti(await prepareBukti(f)); } catch (e) { setGalatBukti((e as Error).message); } };

  return (
    <RegistrasiForm mode="staf" info={info} sekolah={sekolah} onCancel={onBatal} isianStaf={{
      onPicks: muatPilihan,
      jadwal: (p) => {
        const i = data?.d.items.find((x) => x.program_id === p.program_id && x.level_id === p.level_id);
        return i ? <JadwalProgram i={i} privat={p.tipe === PRIVAT} k={k} ubah={ubah} /> : tungguData({ picks: [p] });
      },
      biaya: (c) => {
        const a = angka(c);
        if (!c.picks.length) return <p className="hint">Pilih program dan level untuk melihat rincian biaya.</p>;
        if (!a) return tungguData(c);
        return (
          <>
            {canBebas && a.d.biaya_registrasi > 0 && <label className="check"><input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} />Bebaskan biaya registrasi</label>}
            <RingkasanBiaya key={`${data!.kunci}-${a.registrasi}-${k.periode}`} picks={c.picks} buku={c.buku} onBuku={c.onBuku} onTipe={c.onTipe} bolehGratis={canGratis}
              loadBiaya={async () => ({ ...a.d, biaya_registrasi: a.registrasi, periode: k.periode ? `${k.periode}-01` : a.d.periode })} />
            <PutusanBiaya d={a.d} picks={c.picks} buku={c.buku} k={k} ubah={ubah} canDiskon={canDiskon} errors={c.errors} />
          </>
        );
      },
      bayar: (c) => {
        const a = angka(c);
        return (
          <>
            {terimaUang ? a && (
              <>
                <Field key={pas} label="Jumlah yang diterima (Rp) *" name="dibayar" hint={`Total tagihan ${rp(a.total)}. Kurang dari total: sisanya menjadi tagihan terbuka.`} error={k.dibayar === 'total' ? '' : c.errors.dibayar}>
                  <InputRupiah required min={bukti ? 0 : Math.min(a.registrasi, a.total)} max={a.total} value={a.nilai} onChange={(dibayar) => ubah({ dibayar })} />
                </Field>
                {a.total > 0 && a.nilai !== String(a.total) && <div><button type="button" onClick={() => { ubah({ dibayar: 'total' }); setPas(pas + 1); }}>Isi sesuai total</button></div>}
              </>
            ) : <p className="info-tunai">Tagihannya dibuat belum lunas. Front Office mencatat pembayarannya di menu Tagihan.</p>}
            <div className="field">
              <label>{bukti ? 'Ganti bukti pembayaran' : 'Bukti pembayaran, bila ada (JPG, PNG, atau PDF)'}<input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => { void pilihFile(e.target.files?.[0]); e.target.value = ''; }} /></label>
              {bukti && <small className="hint">{bukti.nama} <button type="button" className="link" onClick={() => setBukti(null)}>Hapus</button></small>}
              {galatBukti && <small className="field-error" role="alert">{galatBukti}</small>}
            </div>
          </>
        );
      },
      ringkasan: (c) => {
        const a = angka(c), terima = Number(a?.nilai) || 0;
        return (
          <div className="ringkas-daftar">
            <h2>Ringkasan</h2>
            <p className="rinci"><strong>{c.nama.trim() || 'Nama belum diisi'}</strong></p>
            {a ? <ul className="rinci">{a.d.items.map((i) => { const t = c.picks.find((p) => p.program_id === i.program_id)?.tipe ?? 'bulanan'; return <li key={i.program_id}>{i.program} - {i.level}{!i.placement && !i.pertemuan_gratis && <small className="muted"> {TIPE_LABEL[t]}</small>}</li>; })}</ul> : <p className="muted rinci">Program belum dipilih.</p>}
            {a && <dl>
              {a.potongan > 0 && <div className="rinci"><dt>Diskon</dt><dd>-{rp(a.potongan)}</dd></div>}
              <div className="total"><dt>Total</dt><dd>{rp(a.total)}</dd></div>
              {terimaUang && <><div className="rinci"><dt>Diterima</dt><dd>{rp(terima)}</dd></div><div><dt>Sisa</dt><dd>{rp(Math.max(0, a.total - terima))}</dd></div></>}
            </dl>}
          </div>
        );
      },
    }} onSubmit={async (body, c) => {
      const a = angka(c);
      if (!a) throw new Error('Rincian biaya belum termuat. Tunggu sebentar, lalu simpan lagi.');
      const kurang = jadwalKurang(a.d, k);
      if (kurang) throw new Error(kurang);
      const terima = terimaUang ? Number(a.nilai) || 0 : 0;
      if (!(await konfirmasiUang({ title: 'Simpan pendaftaran ini?', untuk: String(body.nama), baris: [...barisTagihan(a.d, c.picks, c.buku, k, a.registrasi), ...barisBayar(a.total, terima, String(body.metode ?? ''))], catatan: 'Siswa langsung aktif dan tagihannya dibuat.', confirmLabel: 'Simpan pendaftaran' }))) return;
      const r = await api<Omit<Hasil, 'nama' | 'email'>>('/registrasi', { method: 'POST', body: JSON.stringify({ ...body, ...(bukti ? { bukti } : {}), ...(waive ? { waive } : {}), ...isiKeputusan(a.d, c.picks, c.buku, k, terima) }) });
      onSelesai({ ...r, nama: String(body.nama), email: String(body.email ?? '').trim().toLowerCase() });
    }} />
  );
}
