import { konfirmasiUang } from './konfirmasiUang';
import { canCreateRequest, METODE_BAYAR, METODE_LABEL, SUMBER_KAS, type Role } from '@ecc/shared';
import { InputRupiah, rupiah as rp, tgl, tglJam } from '@ecc/ui';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { useForm } from '../form';
import { Pager, usePaged } from '../paging';
import { PilihSiswa, type SiswaHit } from './BuatTagihan';
import Field from './Field';
import Kosong from './Kosong';
import SetujuiSemua from './SetujuiSemua';
import { ui } from './Ui';

export const bolehKoreksi = (roles: readonly Role[] = []) => roles.includes('SA') || canCreateRequest(roles, 'koreksi_kas');
export const LABEL_KOREKSI: Record<string, string> = { salah_catat: 'Pembetulan salah catat', uang_kembali: 'Uang dikembalikan' };

/** Uang yang akan dibetulkan. `cara` = cara bayar untuk pembayaran siswa, atau asal uangnya untuk pengeluaran. */
export interface UangTercatat { id: string; /** negatif = uang kembali yang salah catat */ jumlah: number; cara: string; tanggal: string; dari: 'pembayaran' | 'pengeluaran' }
type Jenis = 'salah_catat' | 'hapus' | 'uang_kembali';

export function FormKoreksi({ u, onDone, onBatal }: { u: UangTercatat; onDone: () => void; onBatal: () => void }) {
  const fm = useForm();
  const siswa = u.dari === 'pembayaran';
  const kembali = u.jumlah < 0;
  const awal = { jenis: '' as Jenis | '', jumlah: String(u.jumlah), cara: u.cara, alasan: '', tagihan_id: '' };
  const [f, setF] = useState(awal);
  const [pindah, setPindah] = useState(false);
  const [ke, setKe] = useState<SiswaHit | null>(null);
  const [tagihan, setTagihan] = useState<{ id: string; nomor: string; deskripsi: string; sisa: number }[] | null>(null);
  useEffect(() => { setTagihan(null); if (ke) api<{ items: NonNullable<typeof tagihan> }>(`/keuangan/tagihan?siswa_id=${ke.id}&status=belum_lunas&pageSize=50`).then((d) => setTagihan(d.items)).catch(() => setTagihan([])); }, [ke]);
  const pilihan: [Jenis, string][] = kembali ? [['hapus', siswa ? 'Uangnya ternyata tidak dikembalikan, atau salah isi' : 'Uangnya ternyata tidak kembali, atau salah isi']] : [
    ['salah_catat', siswa ? 'Jumlah, cara bayar, atau siswanya salah' : 'Jumlah atau asal uangnya salah'],
    ['hapus', siswa ? 'Seharusnya tidak dicatat, uangnya tidak ada' : 'Seharusnya tidak dicatat, belum dibayar'],
    ['uang_kembali', siswa ? 'Uangnya dikembalikan ke siswa' : 'Uangnya kembali ke ECC'],
  ];
  return (
    <form className="card-lite stack" noValidate onSubmit={fm.submit(async () => {
      const caraLabel = (c: string) => (siswa ? METODE_LABEL[c as keyof typeof METODE_LABEL] : SUMBER_KAS[c as keyof typeof SUMBER_KAS]) ?? c, tujuan = tagihan?.find((t) => t.id === f.tagihan_id);
      if (!(await konfirmasiUang({ title: 'Ajukan koreksi ini?', baris: [
        ['Tercatat sekarang', `${rp(u.jumlah)}, ${caraLabel(u.cara)}`], ['Tanggal', tgl(u.tanggal)],
        f.jenis === 'uang_kembali' ? ['Uang kembali', `${rp(Number(f.jumlah))}, ${caraLabel(f.cara)}`, true] : ['Menjadi', f.jenis === 'hapus' ? 'Dibatalkan' : `${rp(Number(f.jumlah))}, ${caraLabel(f.cara)}`, true],
        f.jenis === 'salah_catat' && pindah && ['Pindah ke', `${ke?.nama ?? '-'}, ${tujuan?.deskripsi ?? '-'}`], ['Alasan', f.alasan],
      ], catatan: 'Berlaku setelah disetujui.', confirmLabel: 'Ajukan koreksi' }))) return;
      await api('/keuangan/koreksi', { method: 'POST', body: JSON.stringify({
        [siswa ? 'pembayaran_id' : 'pengeluaran_bayar_id']: u.id, jenis: f.jenis === 'uang_kembali' ? 'uang_kembali' : 'salah_catat',
        jumlah: f.jenis === 'hapus' ? 0 : Number(f.jumlah), cara: f.jenis === 'hapus' ? u.cara : f.cara, alasan: f.alasan, ...(f.jenis === 'salah_catat' && pindah ? { tagihan_id: f.tagihan_id } : {}),
      }) });
      ui.toast('Koreksi diajukan. Berlaku setelah disetujui.'); onDone();
    })}>
      <h4 style={{ margin: 0 }}>Koreksi {kembali && 'uang kembali '}{rp(Math.abs(u.jumlah))}, {tgl(u.tanggal)}</h4>
      <fieldset className="pilihan"><legend>Apa yang terjadi? *</legend>
        {pilihan.map(([k, l]) => <label key={k} className="check"><input type="radio" name="jenis" required checked={f.jenis === k} onChange={() => { fm.clear(); setPindah(false); setF({ ...awal, alasan: f.alasan, jenis: k }); }} />{l}</label>)}
        {fm.errors.jenis && <small className="field-error" role="alert">Pilih salah satu</small>}
      </fieldset>
      {(f.jenis === 'salah_catat' || f.jenis === 'uang_kembali') && <div className="grid2">
        <Field label={f.jenis === 'uang_kembali' ? 'Jumlah yang dikembalikan (Rp) *' : 'Jumlah yang benar (Rp) *'} name="jumlah" error={fm.errors.jumlah}><InputRupiah min={1} max={f.jenis === 'uang_kembali' ? u.jumlah : undefined} required value={f.jumlah} onChange={(jumlah) => setF({ ...f, jumlah })} /></Field>
        <Field label={f.jenis === 'uang_kembali' ? (siswa ? 'Dikembalikan lewat *' : 'Kembali ke *') : siswa ? 'Cara bayar yang benar *' : 'Asal uang yang benar *'} name="cara" error={fm.errors.cara}>
          <select required value={f.cara} onChange={(e) => setF({ ...f, cara: e.target.value })}>{siswa ? METODE_BAYAR.map((m) => <option key={m} value={m}>{METODE_LABEL[m]}</option>) : Object.entries(SUMBER_KAS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </Field>
      </div>}
      {siswa && f.jenis === 'salah_catat' && <>
        <label className="check"><input type="checkbox" checked={pindah} onChange={(e) => { setPindah(e.target.checked); setKe(null); setF({ ...f, tagihan_id: '' }); }} />Masukkan ke tagihan atau siswa lain</label>
        {pindah && (ke ? <div className="toolbar"><span><strong>{ke.nama}</strong> <span className="muted">{ke.no_induk}</span></span><button type="button" onClick={() => setKe(null)}>Ganti siswa</button></div> : <PilihSiswa semua label="Siswa yang benar *" onPilih={setKe} error={fm.errors.siswa_id} />)}
        {pindah && ke && tagihan && (tagihan.length ? <Field label="Tagihan yang benar *" name="tagihan_id" error={fm.errors.tagihan_id}><select required value={f.tagihan_id} onChange={(e) => setF({ ...f, tagihan_id: e.target.value })}><option value="">Pilih tagihan</option>{tagihan.map((t) => <option key={t.id} value={t.id}>{t.deskripsi}, sisa {rp(t.sisa)}</option>)}</select></Field>
          : <p className="muted" style={{ margin: 0 }}>Siswa ini tidak punya tagihan yang belum lunas.</p>)}
      </>}
      {siswa && f.jenis === 'uang_kembali' && <p className="muted" style={{ margin: 0 }}>Setelah disetujui, tagihannya kembali punya sisa. Bila sisa itu tidak ditagih lagi, klik Tutup sisa di tagihannya. Bila semua uangnya kembali, batalkan tagihannya.</p>}
      {kembali && f.jenis && <p className="muted" style={{ margin: 0 }}>Setelah disetujui, catatan uang kembali ini dibatalkan. Bila uangnya kembali dengan jumlah lain, ajukan lagi dengan jumlah yang benar.</p>}
      {f.jenis && <Field label="Alasan *" name="alasan" hint={siswa ? 'Hanya terlihat oleh staf' : undefined} error={fm.errors.alasan}><input required minLength={3} maxLength={300} value={f.alasan} onChange={(e) => setF({ ...f, alasan: e.target.value })} /></Field>}
      {(fm.error || (!pindah && fm.errors.tagihan_id)) && <p className="error" role="alert">{fm.error || fm.errors.tagihan_id}</p>}
      <div className="actions"><button className="primary" disabled={fm.busy || (pindah && !f.tagihan_id)}>Ajukan koreksi</button><button type="button" onClick={onBatal}>Batal</button></div>
    </form>
  );
}

interface Koreksi { id: string; jenis: string; jumlah: number; cara: string; alasan: string; status: string; reason: string | null; requested_by_name: string | null; created_at: string; decided_by_name: string | null; nomor: string; untuk: string; jumlah_lama: number; cara_lama: string; tanggal: string; tagihan_tujuan: string | null; siswa_tujuan: string | null; milik: boolean; boleh: boolean }
const STATUS: Record<string, [string, string]> = { pending: ['Menunggu', 'pending'], approved: ['Disetujui', 'approved'], rejected: ['Ditolak', 'rejected'], cancelled: ['Dibatalkan', 'cancelled'] };
const isi = (k: Koreksi) => (k.jenis === 'uang_kembali' ? <><strong>{rp(k.jumlah)}</strong> dikembalikan, {k.cara}</> : k.jumlah_lama < 0 ? <>Uang kembali {rp(-k.jumlah_lama)}, {k.cara_lama}, <strong>dibatalkan</strong></> : k.jumlah === 0 ? <>{rp(k.jumlah_lama)}, {k.cara_lama}, <strong>dibatalkan</strong></>
  : <>{rp(k.jumlah_lama)}, {k.cara_lama} menjadi <strong>{rp(k.jumlah)}, {k.cara}</strong>{k.tagihan_tujuan && <>, pindah ke <strong>{k.siswa_tujuan}</strong> ({k.tagihan_tujuan})</>}</>);

/** `menunggu`: isi tab Koreksi pembayaran di halaman Persetujuan. Tanpa itu, riwayat di menu Tagihan: penyetuju melihat semuanya, pengaju melihat miliknya. */
export function DaftarKoreksi({ menunggu = false }: { menunggu?: boolean }) {
  const list = usePaged<Koreksi>('/keuangan/koreksi', menunggu ? { status: 'pending' } : undefined);
  const [busy, setBusy] = useState(false);
  const kirim = async (k: Koreksi, path: string, body: object | undefined, ok: string) => {
    setBusy(true);
    try { await api(`/keuangan/koreksi/${k.id}/${path}`, { method: 'POST', body: body && JSON.stringify(body) }); ui.toast(ok); }
    catch (e) { ui.toast((e as Error).message, 'error'); } finally { setBusy(false); list.reload(); }
  };
  const setuju = async (k: Koreksi) => { if (await ui.confirm({ title: 'Setujui koreksi ini?', message: <><p><strong>{k.nomor}, {k.untuk}</strong></p><p>{isi(k)}</p><p>Alasan: {k.alasan}</p></>, confirmLabel: 'Setujui' })) kirim(k, 'decide', { decision: 'approve' }, 'Koreksi berlaku.'); };
  const tolak = async (k: Koreksi) => { const reason = await ui.ask({ title: 'Tolak koreksi ini?', message: `${k.nomor}, ${k.untuk}`, label: 'Alasan penolakan', required: true, confirmLabel: 'Tolak', danger: true }); if (reason) kirim(k, 'decide', { decision: 'reject', reason }, 'Koreksi ditolak.'); };
  return (
    <section className="panel stack">
      {menunggu && <SetujuiSemua dasar="/keuangan/koreksi" benda="koreksi" akibat="Pembayaran yang salah dibalik dan diganti dengan yang benar." topik={['keuangan']} versi={list.data} onSelesai={list.reload} />}
      {list.error && <p className="error" role="alert">{list.error}</p>}
      {list.data && !list.items.length && <Kosong judul={menunggu ? 'Tidak ada koreksi yang menunggu' : 'Belum ada koreksi'}>Koreksi diajukan dari rincian tagihan atau pengeluaran, di samping pembayaran yang salah.</Kosong>}
      {list.items.map((k) => { const [l, c] = STATUS[k.status] ?? [k.status, '']; return (
        <div key={k.id} className="klaim-row">
          <div className="toolbar"><span><strong>{k.untuk}</strong> <span className="muted">{k.nomor}, {tgl(k.tanggal)}</span><br />{isi(k)}</span><span className={`status ${c}`}>{l}</span></div>
          <span>Alasan: {k.alasan}</span>
          <small className="muted">Diajukan {k.requested_by_name ?? '-'}, {tglJam(k.created_at)}{k.decided_by_name && `. Diputuskan ${k.decided_by_name}`}{k.reason && `. Alasan ditolak: ${k.reason}`}</small>
          {(k.boleh || (k.milik && k.status === 'pending')) && <div className="actions">
            {k.boleh && <><button className="primary" disabled={busy} onClick={() => setuju(k)}>Setujui</button><button className="danger" disabled={busy} onClick={() => tolak(k)}>Tolak</button></>}
            {k.milik && k.status === 'pending' && <button disabled={busy} onClick={() => kirim(k, 'cancel', undefined, 'Koreksi dibatalkan.')}>Batalkan koreksi</button>}
          </div>}
        </div>); })}
      <Pager data={list.data} onPage={list.setPage} />
    </section>
  );
}
