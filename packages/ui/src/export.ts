import { tgl } from './format';

/** Ekspor CSV dan kwitansi cetak, dipakai portal dan web. */

/** Sel CSV: kutip bila perlu, dan awalan ' pada sel yang diawali = + - @ agar tidak dibaca sebagai rumus di Excel. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = "'" + s;
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv<T>(rows: T[], columns: [header: string, get: (r: T) => unknown][]): string {
  const lines = [columns.map(([h]) => csvCell(h)).join(',')];
  for (const r of rows) lines.push(columns.map(([, g]) => csvCell(g(r))).join(','));
  return lines.join('\r\n');
}

/** Mengunduh teks sebagai berkas CSV (dengan BOM agar Excel membaca UTF-8 dengan benar). */
export function downloadCsv(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename.replace(/[^\w.-]+/g, '_'); document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const rp = (n: number) => 'Rp ' + Math.round(n).toLocaleString('id-ID');
const METODE: Record<string, string> = { transfer: 'Transfer bank', qris: 'QRIS', tunai: 'Tunai' };

export interface KwitansiData {
  nomorTagihan: string; urut: number; siswa: string; noInduk?: string; deskripsi: string;
  tanggal: string; jumlah: number; metode: string; dicatatOleh?: string | null; totalTagihan: number; sisa: number;
}

/** Membuka kwitansi di tab baru dan memanggil dialog cetak (bisa disimpan sebagai PDF). Semua nilai di-escape. */
export function printKwitansi(d: KwitansiData) {
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Kwitansi ${esc(d.nomorTagihan)}-${d.urut}</title>
<style>
body{font:14px/1.5 Inter,"Segoe UI",system-ui,sans-serif;color:#14202e;margin:0;padding:32px;background:#f1f5fb}
.k{max-width:640px;margin:0 auto;background:#fff;border:1px solid #d9e1ef;border-radius:12px;padding:28px}
h1{margin:0;font-size:20px;color:#1d4ed8} .sub{color:#5a6a82;margin:2px 0 18px}
.row{display:flex;justify-content:space-between;gap:16px;padding:8px 0;border-bottom:1px dashed #d9e1ef}.row span:first-child{color:#5a6a82}
.big{margin:18px 0;padding:14px;border-radius:10px;background:#eef3fb;font-size:22px;font-weight:700;text-align:center}
.foot{margin-top:18px;color:#5a6a82;font-size:12px;display:flex;justify-content:space-between;gap:12px}
button{margin:16px auto 0;display:block;padding:8px 16px;border-radius:8px;border:1px solid #2563eb;background:#2563eb;color:#fff;font:inherit;cursor:pointer}
@media print{body{background:#fff;padding:0}.k{border:0}button{display:none}}</style></head><body>
<div class="k"><h1>ECC &mdash; Kwitansi Pembayaran</h1><p class="sub">No. ${esc(d.nomorTagihan)}-${d.urut}</p>
<div class="row"><span>Diterima dari</span><span>${esc(d.siswa)}${d.noInduk ? ' (' + esc(d.noInduk) + ')' : ''}</span></div>
<div class="row"><span>Untuk pembayaran</span><span>${esc(d.deskripsi)}</span></div>
<div class="row"><span>Tanggal</span><span>${esc(tgl(d.tanggal))}</span></div>
<div class="row"><span>Metode</span><span>${esc(METODE[d.metode] ?? d.metode)}</span></div>
<div class="row"><span>Total tagihan</span><span>${rp(d.totalTagihan)}</span></div>
<div class="row"><span>Sisa tagihan setelah pembayaran ini</span><span>${rp(d.sisa)}</span></div>
<div class="big">${rp(d.jumlah)}</div>
<div class="foot"><span>Dicatat oleh: ${esc(d.dicatatOleh ?? '-')}</span><span>Kwitansi ini sah sebagai bukti pembayaran.</span></div></div>
<button onclick="window.print()">Cetak / simpan PDF</button></body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const w = window.open(url, '_blank');
  if (!w) { URL.revokeObjectURL(url); throw new Error('Pop-up diblokir browser. Izinkan pop-up untuk situs ini lalu coba lagi.'); }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
