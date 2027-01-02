import { useEffect, useState } from 'react';
import { InputRupiah, PilihMetode, RingkasanBiaya, rupiah as rp, type BiayaPick, type PilihanBuku, type TipeDaftar } from '@ecc/ui';
import { PRIVAT } from '@ecc/shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { useForm } from '../form';
import type { useLookups } from '../pages/Lookups';
import Field from './Field';
import { barisTagihan, hitung, isiKeputusan, JadwalProgram, jadwalKurang, KEPUTUSAN_KOSONG, PutusanBiaya, type DataDaftar, type Keputusan } from './KeputusanDaftar';
import { barisBayar, konfirmasiUang } from './konfirmasiUang';
import Loading from './Loading';
import { ui } from './Ui';

interface Data extends DataDaftar { buku_dimiliki: string[] }

/** Menambah program siswa lama di satu tempat: level, jadwal, biaya kursus, buku, dan uang yang diterima. Tagihannya langsung dibuat. */
export default function TambahProgram({ siswaId, aktif, lk, onDone }: { siswaId: string; /** Program yang sedang diikuti; tidak bisa dipilih lagi. */ aktif: number[]; lk: ReturnType<typeof useLookups>; onDone: () => void }) {
  const [pid, setPid] = useState('');
  const [lid, setLid] = useState('');
  const levels = lk.levels.filter((l) => l.group === Number(pid));
  const selesai = () => { setPid(''); setLid(''); onDone(); };
  return (
    <div className="stack">
      <h3 style={{ marginBottom: 0 }}>Tambah program</h3>
      <div className="actions">
        <select aria-label="Program" value={pid} onChange={(e) => { setPid(e.target.value); setLid(''); }}><option value="">Program…</option>{lk.programs.map((p) => <option key={p.value} value={p.value} disabled={aktif.includes(Number(p.value))}>{p.label}{aktif.includes(Number(p.value)) ? ' (sedang diikuti)' : ''}</option>)}</select>
        <select aria-label="Level" value={lid} onChange={(e) => setLid(e.target.value)} disabled={!pid}><option value="">Level…</option>{levels.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select>
      </div>
      {lid && <Rincian key={lid} siswaId={siswaId} pid={Number(pid)} lid={lid} onBatal={() => { setPid(''); setLid(''); }} onDone={selesai} />}
    </div>
  );
}

function Rincian({ siswaId, pid, lid, onBatal, onDone }: { siswaId: string; pid: number; lid: string; onBatal: () => void; onDone: () => void }) {
  const { allowed } = useAuth();
  const terimaUang = allowed('pembayaran', 'create');
  const fm = useForm();
  const [d, setD] = useState<Data | null>(null);
  const [galat, setGalat] = useState('');
  const [tipe, setTipe] = useState<TipeDaftar>('bulanan');
  const [buku, setBuku] = useState<Record<string, PilihanBuku>>({});
  const [k, setK] = useState<Keputusan>(KEPUTUSAN_KOSONG);
  const [metode, setMetode] = useState('');
  const ubah = (x: Partial<Keputusan>) => setK((y) => ({ ...y, ...x }));
  const muat = () => { setGalat(''); api<Data>(`/siswa/${siswaId}/program-baru?program_id=${pid}&level_id=${lid}`).then((r) => { setD(r); setTipe(r.items[0]!.tipe ?? 'bulanan'); }).catch((e) => setGalat((e as Error).message)); };
  useEffect(muat, []);
  if (!d) return galat ? <p className="error" role="alert">{galat} <button type="button" className="link" onClick={muat}>Coba lagi</button></p> : <Loading />;

  const i = d.items[0]!;
  const picks: BiayaPick[] = [{ program_id: pid, level_id: lid, tipe }];
  const { total, potongan } = hitung(d, picks, buku, k, 0);
  // 'total' mengikuti rinciannya, jadi tetap pas bila buku atau diskonnya diubah sesudahnya
  const nilai = k.dibayar === 'total' ? String(total) : k.dibayar ?? '';
  const dibayar = terimaUang ? Number(nilai) || 0 : 0;
  const simpan = fm.submit(async () => {
    const kurang = jadwalKurang(d, k);
    if (kurang) return fm.setError(kurang);
    if (!(await konfirmasiUang({ title: `Tambah ${i.program} - ${i.level}?`, baris: [...barisTagihan(d, picks, buku, k, null), ...barisBayar(total, dibayar, metode)], catatan: 'Programnya langsung aktif dan tagihannya dibuat.', confirmLabel: 'Tambah program' }))) return;
    const { diskon, jadwal, dibayar: _b, ...isi } = isiKeputusan(d, picks, buku, k, dibayar);
    const r = await api<{ tagihan_baru: number; peringatan: string[] }>(`/siswa/${siswaId}/enrollments`, {
      method: 'POST',
      body: JSON.stringify({ program_id: pid, level_id: lid, tipe, ...isi, jadwal_ids: jadwal[0]!.jadwal_ids, ...(diskon[0] ? { diskon: { nominal: diskon[0].nominal, alasan: diskon[0].alasan } } : {}), ...(dibayar > 0 ? { dibayar, metode } : {}) }),
    });
    ui.toast(['Program ditambahkan.', r.tagihan_baru ? `${r.tagihan_baru} tagihan baru dibuat${dibayar > 0 ? ' dan pembayarannya dicatat' : ''}.` : 'Belum ada tagihan baru.', ...r.peringatan].join(' '));
    onDone();
  });
  return (
    <form className="card-lite stack" onSubmit={simpan} noValidate aria-label={`Tambah ${i.program} - ${i.level}`}>
      {(!i.placement || i.jadwal.length > 0) && <div className="stack"><JadwalProgram i={i} privat={tipe === PRIVAT} k={k} ubah={ubah} /></div>}
      <strong>Biaya kursus dan buku</strong>
      <RingkasanBiaya key={k.periode} tanpaRegistrasi picks={picks} buku={buku} onBuku={(id, p) => setBuku({ ...buku, [id]: p })} onTipe={(_, t) => setTipe(t)} bolehGratis={allowed('buku_gratis', 'update')}
        loadBiaya={async () => ({ ...d, periode: k.periode ? `${k.periode}-01` : d.periode })} />
      {d.buku_dimiliki.length > 0 && <p className="muted" style={{ margin: 0 }}>Sudah pernah ditagihkan: {d.buku_dimiliki.join(', ')}.</p>}
      <PutusanBiaya d={d} picks={picks} buku={buku} k={k} ubah={ubah} canDiskon={allowed('diskon_daftar', 'update')} errors={fm.errors} />
      {potongan > 0 && <p style={{ margin: 0 }}>Total setelah diskon {rp(potongan)}: <strong>{rp(total)}</strong></p>}
      {total > 0 && (terimaUang ? (
        <>
          <Field label="Jumlah yang diterima sekarang (Rp)" name="dibayar" hint={`Total ${rp(total)}. Kosongkan bila belum dibayar; tagihannya tetap dibuat.`} error={k.dibayar === 'total' ? '' : fm.errors.dibayar}>
            <InputRupiah max={total} value={nilai} onChange={(v) => ubah({ dibayar: v })} />
          </Field>
          {dibayar !== total && <div><button type="button" onClick={() => ubah({ dibayar: 'total' })}>Isi sesuai total</button></div>}
          {dibayar > 0 && <PilihMetode value={metode} onChange={setMetode} label="Cara bayar *" error={fm.errors.metode} />}
        </>
      ) : <p className="muted" style={{ margin: 0 }}>Tagihannya dibuat belum lunas. Front Office mencatat pembayarannya di menu Tagihan.</p>)}
      {fm.error && <p className="error" role="alert">{fm.error}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy}>{fm.busy ? 'Menyimpan…' : 'Tambah program'}</button><button type="button" disabled={fm.busy} onClick={onBatal}>Batal</button></div>
    </form>
  );
}
