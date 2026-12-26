import { rupiah as rp } from '@ecc/ui';

export interface IsiBeli { buku_id: string; judul: string; level: string | null; qty: number; diterima: number; /** tidak dikirim untuk Staff dan Front Office */ harga?: number }

/** Buku dalam satu pembelian, dipakai di tab Pembelian dan di rincian Pengeluaran. */
export default function IsiPembelian({ items, biaya_lain }: { items: IsiBeli[]; biaya_lain?: number }) {
  return (
    <>
      <h3 style={{ margin: 0 }}>Buku yang dipesan</h3>
      <ul className="baris">
        {items.map((i) => <li key={i.buku_id}><span>{i.judul}<br /><small className="muted">{i.level && `${i.level}. `}{i.harga !== undefined && `${i.qty} x ${rp(i.harga)}. `}{i.diterima >= i.qty ? 'Sudah datang semua' : i.diterima ? `Datang ${i.diterima}, kurang ${i.qty - i.diterima}` : 'Belum datang'}</small></span><b>{i.harga === undefined ? `${i.qty} buku` : rp(i.qty * i.harga)}</b></li>)}
        {!!biaya_lain && <li><span>Ongkir dan biaya lain</span><b>{rp(biaya_lain)}</b></li>}
      </ul>
    </>
  );
}
