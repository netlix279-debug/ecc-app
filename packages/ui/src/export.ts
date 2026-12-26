import { METODE_LABEL, type MetodeBayar } from '@ecc/shared';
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

const SATUAN = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
/** Angka dalam kata: 150000 = "seratus lima puluh ribu". */
export function terbilang(n: number): string {
  n = Math.floor(Math.abs(n));
  const sisa = (kepala: string, x: number) => (x ? `${kepala} ${terbilang(x)}` : kepala);
  if (n === 0) return 'nol';
  if (n < 12) return SATUAN[n]!;
  if (n < 20) return `${SATUAN[n - 10]} belas`;
  if (n < 100) return sisa(`${SATUAN[Math.floor(n / 10)]} puluh`, n % 10);
  if (n < 200) return sisa('seratus', n - 100);
  if (n < 1000) return sisa(`${SATUAN[Math.floor(n / 100)]} ratus`, n % 100);
  if (n < 2000) return sisa('seribu', n - 1000);
  for (const [nilai, nama] of [[1e12, 'triliun'], [1e9, 'miliar'], [1e6, 'juta'], [1e3, 'ribu']] as const)
    if (n >= nilai) return sisa(`${terbilang(Math.floor(n / nilai))} ${nama}`, n % nilai);
  return '';
}

export interface KwitansiData {
  nomor: string; siswa: string; noInduk?: string; deskripsi: string;
  tanggal: string; jumlah: number; metode: string; dicatatOleh?: string | null; totalTagihan: number; sisa: number;
  /** salah catat dan sudah dikoreksi; kwitansinya tidak berlaku lagi */
  dibatalkan?: boolean;
}

/** Menampilkan kwitansi di atas halaman, dengan tombol Cetak dan Tutup. Saat dicetak hanya kwitansinya yang ikut (lihat ui.css). Semua nilai di-escape. */
export function bukaKwitansi(d: KwitansiData) {
  document.querySelector('.kw-layar')?.remove();
  const lunas = d.sisa <= 0;
  const sebelum = d.totalTagihan - d.sisa - d.jumlah;
  const kata = terbilang(d.jumlah);
  const baris = (k: string, v: string, tebal = false) => `<div${tebal ? ' class="tebal"' : ''}><dt>${k}</dt><dd>${v}</dd></div>`;
  const el = document.createElement('div');
  el.className = 'kw-layar';
  el.innerHTML = `<div class="kw modal" role="dialog" aria-modal="true" aria-label="Kwitansi ${esc(d.nomor)}">
<div class="kw-kertas">
<header><div><strong>ECC</strong><span>Kwitansi pembayaran</span></div><b class="kw-cap ${d.dibatalkan ? 'batal' : lunas ? 'lunas' : ''}">${d.dibatalkan ? 'DIBATALKAN' : lunas ? 'LUNAS' : 'BELUM LUNAS'}</b></header>
<div class="kw-jumlah"><span>${d.dibatalkan ? 'Kwitansi ini tidak berlaku' : 'Sudah diterima'}</span><strong>${rp(d.jumlah)}</strong><em>${esc(kata[0]!.toUpperCase() + kata.slice(1))} rupiah</em></div>
<dl>${baris('Dari', `${esc(d.siswa)}${d.noInduk ? `<br><small>${esc(d.noInduk)}</small>` : ''}`)}${baris('Untuk', esc(d.deskripsi))}${baris('Tanggal bayar', esc(tgl(d.tanggal)))}${baris('Cara bayar', esc(METODE_LABEL[d.metode as MetodeBayar] ?? d.metode))}</dl>
${d.dibatalkan ? '' : `<dl class="kw-hitung">${baris('Total tagihan', rp(d.totalTagihan))}${sebelum > 0 ? baris('Sudah dibayar sebelumnya', rp(sebelum)) : ''}${baris('Dibayar sekarang', rp(d.jumlah))}${baris('Sisa yang belum dibayar', rp(Math.max(0, d.sisa)), true)}</dl>`}
<footer><span>No. ${esc(d.nomor)}</span><span>Penerima: ${esc(d.dicatatOleh ?? 'Admin ECC')}</span></footer>
</div>
<div class="kw-aksi"><button type="button" class="kw-tutup">Tutup</button><button type="button" class="primary kw-cetak">Cetak / simpan PDF</button></div></div>`;
  const asal = document.activeElement as HTMLElement | null, judul = document.title;
  const tutup = () => { el.remove(); document.title = judul; window.removeEventListener('keydown', onKey, true); asal?.focus?.(); };
  // Esc hanya menutup kwitansi, bukan panel di belakangnya; Tab berputar di antara kedua tombolnya
  const tombol = el.querySelectorAll<HTMLButtonElement>('button');
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopImmediatePropagation(); tutup(); }
    else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === tombol[1] ? tombol[0] : tombol[1])!.focus(); }
  };
  tombol[0]!.onclick = tutup;
  // judul halaman menjadi nama berkas PDF
  tombol[1]!.onclick = () => { document.title = `Kwitansi ${d.nomor}`; window.print(); };
  el.addEventListener('mousedown', (e) => { if (e.target === el) tutup(); });
  window.addEventListener('keydown', onKey, true);
  document.body.appendChild(el);
  tombol[1]!.focus();
}
