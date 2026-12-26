/**
 * Memberi ikon pada tombol aksi berdasarkan teksnya (Ubah, Hapus, Nonaktifkan, Setujui, ...).
 * Cukup memasang atribut data-act; gambar ikonnya dari icons.css (mask CSS), jadi tidak mengganggu render React
 * dan berlaku juga untuk halaman yang dibuat kemudian. Tombol yang sudah punya ikon sendiri dilewati.
 */
const RULES: [RegExp, string][] = [
  [/^buat akun/, 'akun'], [/^catat pembayaran/, 'bayar'], [/^(beri )?diskon/, 'diskon'], [/^minta revisi/, 'revisi'],
  [/^(setujui|approve)/, 'setuju'], [/^terbitkan/, 'terbit'], [/^tolak/, 'tolak'], [/^batalkan/, 'batal'], [/^batal$/, 'tutup'],
  [/^nonaktifkan/, 'nonaktif'], [/^aktifkan/, 'aktif'], [/^hapus/, 'hapus'], [/^(ubah|edit)/, 'ubah'], [/^ganti password/, 'kunci'],
  [/^tutup(?! buku)/, 'tutup'], [/^(simpan|terapkan)/, 'simpan'], [/^(ajukan|kirim)/, 'kirim'], [/^unggah/, 'unggah'], [/^(unduh|ekspor)/, 'unduh'],
  [/^salin/, 'salin'], [/^keluar/, 'keluar'], [/^masuk$/, 'masuk'], [/^(kembali|sebelumnya)/, 'kembali'], [/^(lanjut\b|berikutnya)/, 'lanjut'],
  [/^tampilkan/, 'tampil'], [/^sembunyikan/, 'sembunyi'], [/^(hitung ulang|muat ulang)/, 'muat'], [/^(lihat|detail|buka(?! lagi))/, 'lihat'],
  [/^(cek|cari)/, 'cari'], [/^(buat|tambah)/, 'tambah'], [/baru$/, 'tambah'],
];
const SKIP = '.icon-btn, .kal-kartu, .kal-chip, .tabs button, [role="tab"], .seg-head, .avatar, .chip button, .toast button';

export function actionFor(label: string): string | null {
  const t = label.replace(/^[+\u2190\s]+/, '').trim().toLowerCase();
  if (!t || t.length > 40) return null;
  return RULES.find(([re]) => re.test(t))?.[1] ?? null;
}

function scan(root: ParentNode) {
  root.querySelectorAll<HTMLElement>('button, a.btn-link').forEach((el) => {
    if (el.matches(SKIP) || el.querySelector('svg')) return;
    const act = actionFor(el.textContent ?? '');
    if (act) { if (el.dataset.act !== act) el.dataset.act = act; } else if (el.dataset.act) delete el.dataset.act;
  });
}

export function initActionIcons() {
  if (typeof document === 'undefined') return;
  let queued = false;
  const run = () => { queued = false; scan(document); };
  const mo = new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run); } });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  run();
}
