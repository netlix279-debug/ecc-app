import { Download } from 'lucide-react';
import { useState } from 'react';
import { downloadCsv, toCsv } from '@ecc/ui';
import { api } from '../api';
import { ui } from './Ui';

/** Mengunduh hasil daftar sesuai pencarian dan filter yang aktif sebagai CSV. `path` = endpoint unduhan di server, yang memeriksa hak akses dan mencatat siapa yang mengunduh. */
export default function ExportButton<T>({ path, params, q, filename, columns }: {
  path: string; params?: Record<string, string>; q?: string; filename: string; columns: [string, (r: T) => unknown][];
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const { items, maks } = await api<{ items: T[]; maks: number }>(`${path}?${new URLSearchParams({ ...(params ?? {}), ...(q ? { q } : {}) })}`);
      if (items.length === 0) { ui.toast('Tidak ada data untuk diunduh.', 'error'); return; }
      downloadCsv(`${filename}-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(items, columns));
      ui.toast(`${items.length} baris diunduh dan tercatat di Riwayat perubahan${items.length >= maks ? ` (dibatasi ${maks} baris; persempit filter bila perlu)` : ''}.`);
    } catch (e) { ui.toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  return <button onClick={run} disabled={busy}><Download size={16} aria-hidden /> {busy ? 'Menyiapkan…' : 'Unduh CSV'}</button>;
}
