import { useEffect, useRef, type ReactNode } from 'react';
import { bulanLabel, rupiah as rp, tgl } from '@ecc/ui';

export interface BarisSlip { id: string; arah: 'tambah' | 'kurang' | 'perusahaan'; jenis: string; keterangan: string; hitungan: string | null; jumlah: number; otomatis: boolean; tanda?: string | null }
export interface JamSlip { tanggal: string; kelas: string; pengganti: boolean; menit: number; menit_jatah: number; jumlah: number }
export interface Slip { id: string; nama: string; jabatan: string; bank: string | null; no_rekening: string | null; atas_nama: string | null; bulan: string; status: 'disiapkan' | 'diajukan' | 'disetujui'; dibayar: string | null; tambah: number; kurang: number; bersih: number; perusahaan: number; baris: BarisSlip[]; jam: JamSlip[] }

const jamTeks = (menit: number) => `${(menit / 60).toLocaleString('id-ID', { maximumFractionDigits: 2 })} jam`;

/** Kertas slip dengan tombol cetaknya. Dipakai slip gaji dan slip THR. */
export function KertasSlip({ judul, untuk, jabatan, bersih, terbit, children }: { judul: string; untuk: string; jabatan: string; bersih: number; terbit: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const salinan = useRef<HTMLElement | null>(null);
  const lepas = () => { salinan.current?.remove(); salinan.current = null; };
  useEffect(() => { window.addEventListener('afterprint', lepas); return () => { window.removeEventListener('afterprint', lepas); lepas(); }; }, []);
  // salinan slip ditaruh langsung di body, supaya hanya slipnya yang tercetak walau dibuka di dalam panel
  const cetak = () => {
    lepas();
    const el = document.createElement('div'), isi = ref.current!.cloneNode(true) as HTMLElement;
    isi.querySelectorAll('details').forEach((d) => { d.open = true; });
    el.className = 'kb-cetak'; el.appendChild(isi); document.body.appendChild(el); salinan.current = el;
    const lama = document.title; document.title = `${judul} ${untuk}`;
    window.print(); document.title = lama;
  };
  return (
    <div className="stack">
      <div className="slip" ref={ref}>
        <header><div><h3>{judul}</h3><span>ECC, untuk {untuk}{jabatan && ` (${jabatan})`}</span></div>
          <div className="slip-bersih"><span>Diterima</span><strong>{rp(bersih)}</strong></div></header>
        {!terbit && <p className="muted" style={{ margin: 0 }}>Belum disetujui, jadi angkanya masih bisa berubah.</p>}
        {children}
      </div>
      {terbit && <div className="actions"><button type="button" onClick={cetak}>Cetak / simpan PDF</button></div>}
    </div>
  );
}
type Tujuan = { bank: string | null; no_rekening: string | null; atas_nama: string | null; dibayar: string | null };
export const KakiSlip = ({ s, terbit }: { s: Tujuan; terbit: boolean }) => <footer>{s.no_rekening ? `Dikirim ke ${s.bank ?? 'rekening'} ${s.no_rekening}${s.atas_nama ? ` atas nama ${s.atas_nama}` : ''}.` : 'Rekening belum dicatat.'}{terbit && (s.dibayar ? ` Dibayar ${tgl(s.dibayar)}.` : ' Belum ditandai dibayar.')}</footer>;

/** Isi slip gaji. `aksi` = tombol di ujung baris, hanya saat HR & Keuangan masih menyiapkannya. */
export default function SlipKertas({ s, aksi }: { s: Slip; aksi?: (b: BarisSlip) => ReactNode }) {
  const bagian = (judul: string, arah: BarisSlip['arah'], total: number, kosong: string) => {
    const baris = s.baris.filter((b) => b.arah === arah);
    return (
      <section>
        <h4>{judul}</h4>
        <ul>
          {baris.length === 0 && <li className="muted">{kosong}</li>}
          {baris.map((b) => <li key={b.id}><span>{b.keterangan}{b.hitungan && <small>{b.hitungan}</small>}{b.tanda && <small className="slip-tanda">{b.tanda}</small>}</span><span className="slip-angka">{rp(b.jumlah)}{aksi?.(b)}</span></li>)}
        </ul>
        {baris.length > 0 && <p className="slip-total"><span>Jumlah</span><b>{rp(total)}</b></p>}
      </section>
    );
  };
  const terbit = s.status === 'disetujui';
  return (
    <KertasSlip judul={`Slip gaji ${bulanLabel(s.bulan)}`} untuk={s.nama} jabatan={s.jabatan} bersih={s.bersih} terbit={terbit}>
      {bagian('Penghasilan', 'tambah', s.tambah, 'Belum ada penghasilan.')}
      {bagian('Potongan', 'kurang', s.kurang, 'Tidak ada potongan.')}
      {s.perusahaan > 0 && bagian('Dibayar ECC untuk Anda, di luar gaji', 'perusahaan', s.perusahaan, '')}
      {s.jam.length > 0 && <details><summary>Rincian {s.jam.length} pertemuan</summary><ul>
        {s.jam.map((j) => <li key={j.tanggal + j.kelas}><span>{tgl(j.tanggal)}, {j.kelas}<small>{jamTeks(j.menit)}{j.pengganti && ', sebagai pengganti'}{j.menit_jatah > 0 && `, ${j.menit_jatah >= j.menit ? 'termasuk' : `${jamTeks(j.menit_jatah)} termasuk`} gaji pokok`}</small></span><span className="slip-angka">{rp(j.jumlah)}</span></li>)}</ul></details>}
      <KakiSlip s={s} terbit={terbit} />
    </KertasSlip>
  );
}
