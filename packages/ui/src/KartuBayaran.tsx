import { useEffect, useRef } from 'react';
import { rupiah, tgl } from './format';

type Status = 'lunas' | 'gratis' | 'sebagian' | 'belum_bayar' | 'terlambat' | 'diperiksa' | 'cuti' | 'belum_ditagih' | 'kosong';
export interface DataKartu {
  siswa: { id: string; nama: string; no_induk: string }; tahun: number; tahun_awal: number; tahun_akhir: number; total_sisa: number; jatuh_tempo: string | null;
  program: { program_id: number; program: string; level: string; aktif: boolean; bulan: { bulan: string; status: Status; tagihan_id: string | null; lunas_pada: string | null; paket: boolean }[] }[];
  lainnya: { tagihan_id: string; deskripsi: string; status: Status; lunas_pada: string | null }[];
}

const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const LABEL: Record<Status, string> = { lunas: 'Lunas', gratis: 'Gratis', sebagian: 'Dibayar sebagian', belum_bayar: 'Belum dibayar', terlambat: 'Terlambat', diperiksa: 'Sedang diperiksa', cuti: 'Cuti', belum_ditagih: 'Belum ditagih', kosong: '-' };
const ket = (x: { status: Status; lunas_pada: string | null }) => (x.status === 'lunas' && x.lunas_pada ? `Lunas ${tgl(x.lunas_pada).split(' ').slice(0, 2).join(' ')}` : LABEL[x.status]);

/** Kartu bayaran setahun per program, seperti kartu kertas. Kotak yang punya tagihan bisa diklik untuk membuka rinciannya. */
export default function KartuBayaran({ d, dipilih, onPilih, onTahun }: { d: DataKartu; dipilih: string | null; onPilih: (tagihanId: string) => void; onTahun: (tahun: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const salinan = useRef<HTMLElement | null>(null);
  const lepas = () => { salinan.current?.remove(); salinan.current = null; };
  useEffect(() => { window.addEventListener('afterprint', lepas); return () => { window.removeEventListener('afterprint', lepas); lepas(); }; }, []);
  // salinan kartu ditaruh langsung di body, supaya hanya kartunya yang tercetak walau dibuka di dalam panel
  const cetak = () => {
    lepas();
    const el = document.createElement('div');
    el.className = 'kb-cetak'; el.appendChild(ref.current!.cloneNode(true)); document.body.appendChild(el); salinan.current = el;
    const judul = document.title; document.title = `Kartu bayaran ${d.siswa.nama} ${d.tahun}`;
    window.print(); document.title = judul;
  };
  const kotak = (key: string, judul: string, x: { status: Status; lunas_pada: string | null; tagihan_id: string | null }, tambahan = '') => {
    const isi = <><b>{judul}</b><span>{ket(x)}{tambahan}</span></>;
    return <li key={key}>{x.tagihan_id
      ? <button type="button" className={`kb-kotak ${x.status}`} aria-pressed={dipilih === x.tagihan_id} onClick={() => onPilih(x.tagihan_id!)}>{isi}</button>
      : <div className={`kb-kotak ${x.status}`}>{isi}</div>}</li>;
  };
  return (
    <div className="kb">
      <div className="kb-atas">
        <div className="kb-tahun">
          <button type="button" aria-label="Tahun sebelumnya" disabled={d.tahun <= d.tahun_awal} onClick={() => onTahun(d.tahun - 1)}>‹</button>
          <strong aria-live="polite">{d.tahun}</strong>
          <button type="button" aria-label="Tahun berikutnya" disabled={d.tahun >= d.tahun_akhir} onClick={() => onTahun(d.tahun + 1)}>›</button>
        </div>
        <button type="button" onClick={cetak}>Cetak / simpan PDF</button>
      </div>
      <div className="kb-kertas" ref={ref}>
        <header><div><h3>Kartu bayaran {d.tahun}</h3><span>{d.siswa.nama}, {d.siswa.no_induk}</span></div>
          <div className="kb-sisa"><span>{d.total_sisa > 0 ? 'Belum dibayar' : 'Status'}</span><strong>{d.total_sisa > 0 ? rupiah(d.total_sisa) : 'Tidak ada tunggakan'}</strong>{d.total_sisa > 0 && d.jatuh_tempo && <span>Jatuh tempo {tgl(d.jatuh_tempo)}</span>}</div></header>
        {d.program.length === 0 && d.lainnya.length === 0 && <p className="muted">Belum ada tagihan pada tahun ini.</p>}
        {d.program.map((p) => (
          <section key={p.program_id}><h4>{p.program} <span>{p.level}{!p.aktif && ', sudah tidak aktif'}</span></h4>
            <ol className="kb-grid">{p.bulan.map((b, i) => kotak(b.bulan, BLN[i]!, b, b.paket ? ' (paket)' : ''))}</ol></section>
        ))}
        {d.lainnya.length > 0 && <section><h4>Registrasi, buku, ujian, dan lainnya</h4><ul className="kb-grid lain">{d.lainnya.map((x) => kotak(x.tagihan_id, x.deskripsi, x))}</ul></section>}
      </div>
    </div>
  );
}
