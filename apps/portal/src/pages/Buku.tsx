import { useSearchParams } from 'react-router-dom';
import type { Module } from '@ecc/shared';
import { useAuth } from '../auth';
import PembelianBuku from './PembelianBuku';
import ResourcePage from './Resource';
import StockOpname from './StockOpname';

const TAB: [string, string, Module][] = [['daftar', 'Daftar buku', 'buku'], ['opname', 'Stock opname', 'stok_opname'], ['pembelian', 'Pembelian', 'pembelian_buku']];

export default function Buku() {
  const { allowed } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tabs = TAB.filter(([, , m]) => allowed(m, 'read'));
  const tab = tabs.find(([k]) => k === sp.get('tab'))?.[0] ?? 'daftar';
  return (
    <section className="stack">
      {tabs.length > 1 && <div className="tabs" role="tablist" aria-label="Buku">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setSp(k === 'daftar' ? {} : { tab: k })}>{l}</button>)}</div>}
      {tab === 'opname' ? <StockOpname /> : tab === 'pembelian' ? <PembelianBuku /> : <ResourcePage resource="buku" />}
    </section>
  );
}
