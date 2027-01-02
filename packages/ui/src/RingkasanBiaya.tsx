import { bulanSingkat, geserBulan, PRIVAT, PRIVAT_PERTEMUAN, tandaPrivat, type TipeBayar, type TipeDaftar } from '@ecc/shared';
import { useEffect, useState } from 'react';
import PilihBulan from './PilihBulan';

export type { TipeBayar, TipeDaftar };
export type PilihanBuku = 'beli' | 'tidak' | 'gratis';
export interface BukuBiaya { id: string; judul: string; harga: number; /** Hanya dikirim ke staf. */ stok?: number }
export interface ItemBiaya {
  tipe?: TipeDaftar;
  program_id: number; level_id: string; program: string; level: string; placement: boolean; course_fee: number | null;
  /** Harga satu paket kelas privat, bila tarifnya ada. */
  privat?: number | null;
  /** Pilihan jumlah bulan yang tarifnya sudah diatur. Kosong bila API belum versi terbaru. */
  opsi?: { tipe: TipeDaftar; bulan: number; harga: number }[];
  buku: BukuBiaya[];
  /** Judul buku level ini yang harganya belum diisi, jadi belum bisa dibeli. */
  buku_tanpa_harga?: string[];
  /** Jumlah pertemuan gratis yang didapat di program ini; biaya kursusnya belum ditagih. */
  pertemuan_gratis?: number | null;
  /** Pertemuan Coding gratis yang didapat dari level ini. */
  coding_gratis?: { level: string; pertemuan: number } | null;
}
export interface BiayaResp { biaya_registrasi: number; periode: string; items: ItemBiaya[] }
export type Pick = { program_id: number; level_id: string; tipe?: TipeDaftar };

const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const bulanLabel = (iso: string) => `${BULAN[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const tambahBulan = (iso: string, n: number) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
const cakupan = (periode: string, bulan: number) => (bulan === 1 ? bulanLabel(periode) : `${bulanLabel(periode)} s.d. ${bulanLabel(tambahBulan(periode, bulan - 1))}`);

/** Tanpa pilihan berarti tidak dibeli. Sama dengan aturan di API. */
export const pilihanBuku = (b: BukuBiaya, m: Record<string, PilihanBuku>): PilihanBuku => m[b.id] ?? 'tidak';

/** Harga course fee menurut pilihan pembayaran; null bila tarifnya belum diatur. */
export const hargaCourseFee = (i: ItemBiaya, tipe: TipeDaftar = 'bulanan') => (tipe === 'bulanan' ? i.course_fee : tipe === PRIVAT ? i.privat ?? null : i.opsi?.find((o) => o.tipe === tipe)?.harga ?? null);

/** Total yang dibayar sekali di awal: registrasi + course fee (bulanan atau paket) + buku yang dibeli. Placement Test hanya registrasi. */
export function totalBiaya(b: BiayaResp, picks: Pick[], buku: Record<string, PilihanBuku>, registrasi = b.biaya_registrasi) {
  let t = registrasi;
  for (const i of b.items) {
    t += hargaCourseFee(i, picks.find((p) => p.program_id === i.program_id)?.tipe) ?? 0;
    for (const k of i.buku) if (pilihanBuku(k, buku) === 'beli') t += k.harga;
  }
  return t;
}

export interface RingkasanBiayaProps {
  picks: Pick[];
  loadBiaya: (p: Pick[]) => Promise<BiayaResp>;
  buku: Record<string, PilihanBuku>;
  onBuku: (id: string, pilihan: PilihanBuku) => void;
  /** Bila ada, pilihan bulanan / paket bisa diubah; bila tidak, hanya pilihan pendaftar yang ditampilkan. */
  onTipe?: (programId: number, tipe: TipeDaftar) => void;
  /** Diisi untuk staf: tiap buku dipilih Beli, Tidak beli, atau Gratis. false = Gratis terlihat tetapi perlu peran lain. Kosong = pendaftar, cukup centang. */
  bolehGratis?: boolean;
  /** Siswa lama menambah program: biaya registrasi tidak ditagih lagi. */
  tanpaRegistrasi?: boolean;
}

export default function RingkasanBiaya({ picks, loadBiaya, tanpaRegistrasi, ...rest }: RingkasanBiayaProps) {
  const [data, setData] = useState<BiayaResp | null>(null);
  const [err, setErr] = useState('');
  const key = picks.map((p) => `${p.program_id}:${p.level_id}`).join(',');
  useEffect(() => {
    if (!picks.length) { setData(null); return; }
    let live = true;
    setErr('');
    loadBiaya(picks).then((d) => live && setData(d)).catch((e) => live && setErr(e instanceof Error ? e.message : 'Gagal memuat rincian biaya.'));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!picks.length) return <p className="hint">Pilih program dan level untuk melihat rincian biaya.</p>;
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!data) return <p className="hint">Memuat rincian biaya…</p>;
  // sudah memilih Coding: pertemuan gratisnya tampil di baris Coding sendiri
  const ikutCoding = data.items.some((i) => i.pertemuan_gratis);
  return (
    <div className="rf-biaya">
      <table>
        <tbody>
          {!tanpaRegistrasi && <tr><td>Biaya registrasi (sekali)</td><td className="num">{data.biaya_registrasi > 0 ? rp(data.biaya_registrasi) : 'Gratis'}</td></tr>}
          {data.items.map((i) => (
            <FragmentRows key={i.program_id} i={i.coding_gratis && ikutCoding ? { ...i, coding_gratis: null } : i} periode={data.periode} tipe={picks.find((p) => p.program_id === i.program_id)?.tipe ?? 'bulanan'} {...rest} />
          ))}
          <tr className="total"><td>Total dibayar sekarang</td><td className="num">{rp(totalBiaya(data, picks, rest.buku))}</td></tr>
        </tbody>
      </table>
      {!tanpaRegistrasi && <p className="hint">Cukup satu kali pembayaran untuk seluruh rincian di atas. Bila pembayaran kurang, sisanya menjadi tagihan yang bisa dilunasi kemudian.</p>}
    </div>
  );
}

function FragmentRows({ i, periode, tipe, buku, onBuku, onTipe, bolehGratis }: { i: ItemBiaya; periode: string; tipe: TipeDaftar } & Omit<RingkasanBiayaProps, 'picks' | 'loadBiaya' | 'tanpaRegistrasi'>) {
  const opsi = i.opsi?.length ? i.opsi : [{ tipe: 'bulanan' as TipeDaftar, bulan: 1, harga: i.course_fee }];
  const kini = opsi.find((o) => o.tipe === tipe) ?? { tipe, bulan: 1, harga: null };
  const maks = Math.max(1, ...opsi.map((o) => o.bulan));
  const mulai = periode.slice(0, 7);
  const hemat = i.course_fee === null || kini.harga === null ? 0 : i.course_fee * kini.bulan - kini.harga;
  const harga = (n: number | null) => (n === null ? 'Tarif belum diatur' : rp(n));
  return (
    <>
      <tr className="prog"><th colSpan={2}>{i.program} - {i.level}</th></tr>
      {i.placement
        ? <tr><td colSpan={2} className="hint">Placement Test: belum ada biaya kursus dan buku sekarang. Tagihannya dibuat setelah level Anda ditetapkan.</td></tr>
        : (
          <>
            {tipe === PRIVAT && <tr><td>{tandaPrivat(true, i.level) && 'Kelas privat, '}{PRIVAT_PERTEMUAN} pertemuan</td><td className="num">{harga(hargaCourseFee(i, PRIVAT))}</td></tr>}
            {tipe !== PRIVAT && !!i.pertemuan_gratis && <tr><td>Gratis {i.pertemuan_gratis} pertemuan pertama</td><td className="num">{rp(0)}</td></tr>}
            {tipe !== PRIVAT && !i.pertemuan_gratis && onTipe && maks > 1 && (
              <tr><td colSpan={2}>
                <p className="pb-judul">Pilih bulan yang dibayar</p>
                <PilihBulan label={`Bulan yang dibayar, ${i.program}`} tetap maks={maks} bulan={Array.from({ length: maks }, (_, n) => geserBulan(mulai, n))} value={{ mulai, jumlah: kini.bulan }}
                  boleh={(n) => opsi.some((o) => o.bulan === n)} onChange={(r) => { const o = opsi.find((x) => x.bulan === r.jumlah); if (o) onTipe(i.program_id, o.tipe); }} />
                <p className="hint">{bulanSingkat(mulai)} adalah bulan mulai belajar. Tekan bulan berikutnya bila ingin membayar beberapa bulan sekaligus.</p>
              </td></tr>
            )}
            {tipe !== PRIVAT && !i.pertemuan_gratis && (
              <tr>
                <td>Biaya kursus {cakupan(periode, kini.bulan)}
                  {kini.bulan > 1 && kini.harga !== null && <small className="muted rf-hitung">{kini.bulan} bulan x {rp(kini.harga / kini.bulan)}</small>}
                  {hemat > 0 && <> <span className="badge">hemat {rp(hemat)}</span></>}</td>
                <td className="num">{harga(kini.harga)}</td>
              </tr>
            )}
            {i.coding_gratis && <tr><td>Gratis {i.coding_gratis.pertemuan} pertemuan {i.coding_gratis.level}<small className="muted rf-hitung">Berlaku bila program Coding ikut dipilih, sekarang atau nanti.</small></td><td className="num">{rp(0)}</td></tr>}
            {bolehGratis === undefined && i.buku.length > 0 && <tr><td colSpan={2}>Buku level ini. Centang yang ingin dibeli:</td></tr>}
            {i.buku.map((b) => {
              const p = pilihanBuku(b, buku);
              const nama = <>{b.judul}{b.stok !== undefined && <small className="muted"> {b.stok > 0 ? `stok ${b.stok}` : 'stok habis'}</small>}</>;
              return (
                <tr key={b.id}>
                  <td>{bolehGratis !== undefined
                    ? (
                      <label className="rf-buku"><span>{nama}</span>
                        <select value={p} onChange={(e) => onBuku(b.id, e.target.value as PilihanBuku)}>
                          <option value="beli">Beli</option><option value="tidak">Tidak beli</option><option value="gratis" disabled={!bolehGratis && p !== 'gratis'}>{bolehGratis ? 'Gratis' : 'Gratis (perlu Front Office)'}</option>
                        </select>
                      </label>
                    )
                    : <label className="rf-check"><input type="checkbox" checked={p === 'beli'} onChange={() => onBuku(b.id, p === 'beli' ? 'tidak' : 'beli')} /><span>{nama}</span></label>}</td>
                  <td className="num">{p === 'beli' ? rp(b.harga) : p === 'gratis' ? 'Gratis' : <span className="muted">{rp(b.harga)}</span>}</td>
                </tr>
              );
            })}
            {!!i.buku_tanpa_harga?.length && <tr><td colSpan={2} className="hint">Buku level ini: {i.buku_tanpa_harga.join(', ')}. Harganya belum ditentukan, jadi belum masuk rincian ini.</td></tr>}
          </>
        )}
    </>
  );
}
