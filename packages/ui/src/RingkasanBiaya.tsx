import { useEffect, useState } from 'react';

export type TipeBayar = 'bulanan' | 'paket4' | 'paket6';
export type PilihanBuku = 'beli' | 'tidak' | 'gratis';
export interface BukuBiaya { id: string; judul: string; harga: number; wajib: boolean; /** Hanya dikirim ke staf. */ stok?: number }
export interface ItemBiaya {
  program_id: number; level_id: string; program: string; level: string; placement: boolean; course_fee: number | null;
  /** Pilihan pembayaran yang tarifnya sudah diatur. Kosong bila API belum versi terbaru. */
  opsi?: { tipe: TipeBayar; bulan: number; harga: number }[];
  buku: BukuBiaya[];
}
export interface BiayaResp { biaya_registrasi: number; periode: string; items: ItemBiaya[] }
export type Pick = { program_id: number; level_id: string; tipe?: TipeBayar };

const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const bulanLabel = (iso: string) => `${BULAN[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const tambahBulan = (iso: string, n: number) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
const cakupan = (periode: string, bulan: number) => (bulan === 1 ? bulanLabel(periode) : `${bulanLabel(periode)} s.d. ${bulanLabel(tambahBulan(periode, bulan - 1))}`);

/** Tanpa pilihan eksplisit: buku wajib dibeli, buku opsional tidak. Sama dengan aturan di API. */
export const pilihanBuku = (b: BukuBiaya, m: Record<string, PilihanBuku>): PilihanBuku => m[b.id] ?? (b.wajib ? 'beli' : 'tidak');

/** Harga course fee menurut pilihan pembayaran; null bila tarifnya belum diatur. */
export const hargaCourseFee = (i: ItemBiaya, tipe: TipeBayar = 'bulanan') => (tipe === 'bulanan' ? i.course_fee : i.opsi?.find((o) => o.tipe === tipe)?.harga ?? null);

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
  onTipe?: (programId: number, tipe: TipeBayar) => void;
  /** Persetujuan oleh Admin/SA: buku juga bisa digratiskan. */
  bolehGratis?: boolean;
}

export default function RingkasanBiaya({ picks, loadBiaya, ...rest }: RingkasanBiayaProps) {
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
  return (
    <div className="rf-biaya">
      <table>
        <tbody>
          <tr><td>Biaya registrasi (sekali)</td><td className="num">{data.biaya_registrasi > 0 ? rp(data.biaya_registrasi) : 'Gratis'}</td></tr>
          {data.items.map((i) => (
            <FragmentRows key={i.program_id} i={i} periode={data.periode} tipe={picks.find((p) => p.program_id === i.program_id)?.tipe ?? 'bulanan'} {...rest} />
          ))}
          <tr className="total"><td>Total dibayar sekarang</td><td className="num">{rp(totalBiaya(data, picks, rest.buku))}</td></tr>
        </tbody>
      </table>
      <p className="hint">Cukup satu kali pembayaran dan satu bukti untuk seluruh rincian di atas. Bila pembayaran kurang, sisanya menjadi tagihan yang bisa dilunasi kemudian.</p>
    </div>
  );
}

function FragmentRows({ i, periode, tipe, buku, onBuku, onTipe, bolehGratis }: { i: ItemBiaya; periode: string; tipe: TipeBayar } & Omit<RingkasanBiayaProps, 'picks' | 'loadBiaya'>) {
  const paket = (i.opsi ?? []).filter((o) => o.tipe !== 'bulanan');
  const opsi = [{ tipe: 'bulanan' as TipeBayar, bulan: 1, harga: i.course_fee }, ...paket];
  const tampil = onTipe ? opsi : opsi.filter((o) => o.tipe === tipe);
  const harga = (n: number | null) => (n === null ? 'Tarif belum diatur' : rp(n));
  return (
    <>
      <tr className="prog"><th colSpan={2}>{i.program} - {i.level}</th></tr>
      {i.placement
        ? <tr><td colSpan={2} className="hint">Placement Test: tidak ada biaya course fee dan buku sekarang. Tagihannya dibuat setelah level Anda ditetapkan.</td></tr>
        : (
          <>
            {onTipe && paket.length > 0 && <tr><td colSpan={2}>Pilih cara bayar course fee:</td></tr>}
            {tampil.map((o) => {
              const hemat = i.course_fee === null ? 0 : i.course_fee * o.bulan - (o.harga ?? 0);
              const isi = (
                <span>{o.bulan === 1 ? 'Course fee bulanan' : `Paket ${o.bulan} bulan`} ({cakupan(periode, o.bulan)})
                  {o.bulan > 1 && hemat > 0 && <> <span className="badge">hemat {rp(hemat)}</span></>}</span>
              );
              return (
                <tr key={o.tipe}>
                  <td>{onTipe && paket.length > 0
                    ? <label className="rf-check"><input type="radio" name={`tipe_${i.program_id}`} checked={tipe === o.tipe} onChange={() => onTipe(i.program_id, o.tipe)} />{isi}</label>
                    : isi}</td>
                  <td className="num">{tipe === o.tipe ? harga(o.harga) : <span className="muted">{harga(o.harga)}</span>}</td>
                </tr>
              );
            })}
            {!bolehGratis && i.buku.length > 0 && <tr><td colSpan={2}>Buku yang dibeli (hapus centang bila tidak membeli, misalnya sudah punya):</td></tr>}
            {i.buku.map((b) => {
              const p = pilihanBuku(b, buku);
              const nama = <>{b.judul} <span className="badge">{b.wajib ? 'wajib' : 'opsional'}</span>{b.stok !== undefined && <small className="muted"> {b.stok > 0 ? `stok ${b.stok}` : 'stok habis'}</small>}</>;
              return (
                <tr key={b.id}>
                  <td>{bolehGratis
                    ? (
                      <label className="rf-buku"><span>{nama}</span>
                        <select value={p} onChange={(e) => onBuku(b.id, e.target.value as PilihanBuku)}>
                          <option value="beli">Beli</option><option value="gratis">Gratis</option><option value="tidak">Tidak beli</option>
                        </select>
                      </label>
                    )
                    : <label className="rf-check"><input type="checkbox" checked={p === 'beli'} onChange={() => onBuku(b.id, p === 'beli' ? 'tidak' : 'beli')} /><span>{nama}</span></label>}</td>
                  <td className="num">{p === 'beli' ? rp(b.harga) : p === 'gratis' ? 'Gratis' : <span className="muted">Tidak beli</span>}</td>
                </tr>
              );
            })}
          </>
        )}
    </>
  );
}
