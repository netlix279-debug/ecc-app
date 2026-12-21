import { Download } from 'lucide-react';
import { useState } from 'react';
import { downloadCsv, toCsv } from '@ecc/ui';
import { api } from '../api';
import { ui } from './Ui';

const MAX_ROWS = 5000;

/** Mengunduh seluruh hasil daftar (sesuai pencarian dan filter yang sedang aktif) sebagai CSV, bukan hanya halaman yang terlihat. */
export default function ExportButton<T>({ path, params, q, filename, columns }: {
  path: string; params?: Record<string, string>; q?: string; filename: string; columns: [string, (r: T) => unknown][];
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const rows: T[] = [];
      for (let page = 1; rows.length < MAX_ROWS; page++) {
        const sp = new URLSearchParams({ ...(params ?? {}), ...(q ? { q } : {}), page: String(page), pageSize: '200' });
        const d = await api<{ items: T[]; total: number }>(`${path}${path.includes('?') ? '&' : '?'}${sp}`);
        rows.push(...d.items);
        if (rows.length >= d.total || d.items.length === 0) break;
      }
      if (rows.length === 0) { ui.toast('Tidak ada data untuk diekspor.', 'error'); return; }
      downloadCsv(`${filename}-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, columns));
      ui.toast(`${rows.length} baris diekspor${rows.length >= MAX_ROWS ? ` (dibatasi ${MAX_ROWS} baris; persempit filter bila perlu)` : ''}.`);
    } catch (e) { ui.toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  return <button onClick={run} disabled={busy}><Download size={16} aria-hidden /> {busy ? 'Menyiapkan…' : 'Ekspor CSV'}</button>;
}
