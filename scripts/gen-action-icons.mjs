#!/usr/bin/env node
/** Membuat packages/ui/src/icons.css dari ikon lucide (dipakai sebagai mask CSS pada tombol aksi). Jalankan ulang bila daftar ACTIONS berubah. */
import { readFileSync, writeFileSync } from 'node:fs';

// nama aksi (atribut data-act) -> berkas ikon lucide
const ACTIONS = {
  tambah: 'plus', ubah: 'pencil', hapus: 'trash-2', nonaktif: 'power-off', aktif: 'power', lihat: 'eye', setuju: 'circle-check', tolak: 'circle-x',
  revisi: 'message-square-warning', batal: 'ban', tutup: 'x', simpan: 'save', kirim: 'send', unggah: 'upload', unduh: 'download', salin: 'copy',
  keluar: 'log-out', masuk: 'log-in', kembali: 'arrow-left', lanjut: 'arrow-right', tampil: 'eye', sembunyi: 'eye-off', akun: 'user-plus',
  bayar: 'banknote', diskon: 'percent', cari: 'search', muat: 'refresh-cw', cetak: 'printer', terbit: 'badge-check', kunci: 'key-round',
};
const dir = new URL('../node_modules/lucide-react/dist/esm/icons/', import.meta.url);
const svgOf = (file) => {
  const src = readFileSync(new URL(file + '.js', dir), 'utf8');
  const m = /createLucideIcon\("[^"]+",\s*(\[[\s\S]*?\])\);/.exec(src);
  if (!m) throw new Error('format tidak dikenal: ' + file);
  const nodes = new Function('return ' + m[1])();
  const inner = nodes.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
};
let css = '/* DIHASILKAN oleh scripts/gen-action-icons.mjs. Jangan diedit manual. */\n';
css += `button[data-act]::before, a[data-act]::before { content: ""; display: inline-block; flex: none; width: 1.05em; height: 1.05em; margin-right: .45em; vertical-align: -.17em; background: currentColor; -webkit-mask: var(--act-icon) center / contain no-repeat; mask: var(--act-icon) center / contain no-repeat; }\n`;
css += `button[data-act]:disabled::before { opacity: .7; }\n`;
for (const [act, file] of Object.entries(ACTIONS)) {
  css += `[data-act="${act}"] { --act-icon: url("data:image/svg+xml,${encodeURIComponent(svgOf(file))}"); }\n`;
}
writeFileSync(new URL('../packages/ui/src/icons.css', import.meta.url), css);
console.log(`icons.css: ${Object.keys(ACTIONS).length} ikon`);
