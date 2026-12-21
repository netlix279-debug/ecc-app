import { useEffect, useState } from 'react';

export interface BiayaResp {
  biaya_registrasi: number;
  periode: string;
  items: { program_id: number; level_id: string; program: string; level: string; placement: boolean; course_fee: number | null; buku: { id: string; judul: string; harga: number; wajib: boolean }[] }[];
}
export type Pick = { program_id: number; level_id: string };

const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const bulanLabel = (iso: string) => `${BULAN[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

/** Total yang dibayar sekali di awal: registrasi + course fee bulan pertama + buku wajib + buku opsional terpilih. Placement Test hanya registrasi. */
export function totalBiaya(b: BiayaResp, opsional: Set<string>, registrasi = b.biaya_registrasi) {
  let t = registrasi;
  for (const i of b.items) {
    t += i.course_fee ?? 0;
    for (const k of i.buku) if (k.wajib || opsional.has(k.id)) t += k.harga;
  }
  return t;
}

export default function RingkasanBiaya({ picks, loadBiaya, opsional, onToggle }: {
  picks: Pick[]; loadBiaya: (p: Pick[]) => Promise<BiayaResp>; opsional: Set<string>; onToggle: (id: string) => void;
}) {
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
            <FragmentRows key={i.program_id} i={i} periode={data.periode} opsional={opsional} onToggle={onToggle} />
          ))}
          <tr className="total"><td>Total dibayar sekarang</td><td className="num">{rp(totalBiaya(data, opsional))}</td></tr>
        </tbody>
      </table>
      <p className="hint">Cukup satu kali pembayaran dan satu bukti untuk seluruh rincian di atas. Bila pembayaran kurang, sisanya menjadi tagihan yang bisa dilunasi kemudian.</p>
    </div>
  );
}

function FragmentRows({ i, periode, opsional, onToggle }: { i: BiayaResp['items'][number]; periode: string; opsional: Set<string>; onToggle: (id: string) => void }) {
  return (
    <>
      <tr className="prog"><th colSpan={2}>{i.program} - {i.level}</th></tr>
      {i.placement
        ? <tr><td colSpan={2} className="hint">Placement Test: tidak ada biaya course fee dan buku sekarang. Tagihannya dibuat setelah level Anda ditetapkan.</td></tr>
        : (
          <>
            <tr><td>Course fee {bulanLabel(periode)}</td><td className="num">{i.course_fee === null ? 'Tarif belum diatur' : rp(i.course_fee)}</td></tr>
            {i.buku.map((b) => (
              <tr key={b.id}>
                <td>{b.wajib ? <>{b.judul} <span className="badge">wajib</span></> : (
                  <label className="rf-check"><input type="checkbox" checked={opsional.has(b.id)} onChange={() => onToggle(b.id)} /> {b.judul} <span className="badge">opsional</span></label>
                )}</td>
                <td className="num">{b.wajib || opsional.has(b.id) ? rp(b.harga) : <span className="muted">{rp(b.harga)}</span>}</td>
              </tr>
            ))}
          </>
        )}
    </>
  );
}
