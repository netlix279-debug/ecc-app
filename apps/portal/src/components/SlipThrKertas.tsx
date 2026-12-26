import { rupiah as rp, tgl } from '@ecc/ui';
import type { ReactNode } from 'react';
import { KakiSlip, KertasSlip } from './SlipKertas';

export interface BarisThr { id: string; arah: 'tambah' | 'kurang'; jenis: string; keterangan: string; jumlah: number }
export interface SlipThr {
  id: string; judul: string; nama: string; jabatan: string; bank: string | null; no_rekening: string | null; atas_nama: string | null; status: 'disiapkan' | 'diajukan' | 'disetujui'; dibayar: string | null; tanggal: string; mulai: string;
  masa: number; dasar: 'tetap' | 'rata'; bulan_data: number; upah: number; upah_manual: number | null; jumlah: number; tambah: number; kurang: number; bersih: number; baris: BarisThr[];
}

/** Isi slip THR. `aksi` = tombol di ujung baris, hanya saat HR & Keuangan masih menyiapkannya. */
export default function SlipThrKertas({ s, aksi }: { s: SlipThr; aksi?: (b: BarisThr) => ReactNode }) {
  const terbit = s.status === 'disetujui', potongan = s.baris.filter((b) => b.arah === 'kurang');
  const asal = s.upah_manual !== null ? 'ditetapkan HR & Keuangan' : s.dasar === 'tetap' ? 'gaji pokok dan tunjangan tetap' : `rata-rata dari ${s.bulan_data} bulan payroll`;
  const baris = (b: BarisThr) => <li key={b.id}><span>{b.keterangan}</span><span className="slip-angka">{rp(b.jumlah)}{aksi?.(b)}</span></li>;
  return (
    <KertasSlip judul={`Slip ${s.judul}`} untuk={s.nama} jabatan={s.jabatan} bersih={s.bersih} terbit={terbit}>
      <section>
        <h4>Penghasilan</h4>
        <ul>
          <li><span>Tunjangan Hari Raya
            <small>{s.masa >= 12 ? `Satu bulan upah, ${rp(s.upah_manual ?? s.upah)}` : `${s.masa} dari 12 bulan × ${rp(s.upah_manual ?? s.upah)}`}</small>
            <small>Upah sebulan: {asal}. Bekerja sejak {tgl(s.mulai)}, dihitung {s.masa >= 12 ? '12 bulan penuh' : `${s.masa} bulan`} sampai hari raya {tgl(s.tanggal)}.</small></span><span className="slip-angka">{rp(s.jumlah)}</span></li>
          {s.baris.filter((b) => b.arah === 'tambah').map(baris)}
        </ul>
        <p className="slip-total"><span>Jumlah</span><b>{rp(s.tambah)}</b></p>
      </section>
      <section>
        <h4>Potongan</h4>
        <ul>{potongan.length ? potongan.map(baris) : <li className="muted">Tidak ada potongan.</li>}</ul>
        {potongan.length > 0 && <p className="slip-total"><span>Jumlah</span><b>{rp(s.kurang)}</b></p>}
      </section>
      <KakiSlip s={s} terbit={terbit} />
    </KertasSlip>
  );
}
