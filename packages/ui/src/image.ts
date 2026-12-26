export interface Upload { nama: string; tipe: string; data: string }
export const MAX_BYTES = 2 * 1024 * 1024;
/** Bukti disimpan di database, jadi foto yang lebih besar dari ini dikecilkan dulu. */
const TARGET_BYTES = 300 * 1024;

export const readFile = (f: Blob, nama: string) => new Promise<Upload>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok({ nama, tipe: f.type, data: String(r.result).split(',')[1] ?? '' });
  r.onerror = () => no(new Error('File tidak terbaca.'));
  r.readAsDataURL(f);
});

/** `sisiPendek` dibatasi, bukan sisi panjang, supaya tulisan di tangkapan layar HP yang tinggi tetap terbaca. */
async function shrink(file: File, sisiPendek: number, quality: number): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, sisiPendek / Math.min(bmp.width, bmp.height), 4000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); // PNG transparan -> latar putih
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('toBlob'))), 'image/jpeg', quality));
}

/**
 * Menyiapkan bukti bayar: foto dan tangkapan layar di atas 300 KB dikecilkan bertahap sampai cukup kecil.
 * PDF tidak bisa dikecilkan di browser, jadi hanya diperiksa ukurannya.
 */
export async function prepareBukti(file: File): Promise<Upload> {
  if (file.type === 'application/pdf') {
    if (file.size > MAX_BYTES) throw new Error('PDF terlalu besar (maksimal 2 MB). Gunakan foto/tangkapan layar bukti bayar.');
    return readFile(file, file.name);
  }
  if (file.type !== 'image/jpeg' && file.type !== 'image/png') throw new Error('Format harus JPG, PNG, atau PDF.');
  if (file.size <= TARGET_BYTES) return readFile(file, file.name);
  let kecil: Blob = file;
  for (const [sisi, q] of [[1080, 0.75], [900, 0.65], [720, 0.6]] as const) {
    try {
      const blob = await shrink(file, sisi, q);
      if (blob.size < kecil.size) kecil = blob;
    } catch {
      if (file.size <= MAX_BYTES) break; // browser tidak bisa mengolahnya, tetapi ukurannya masih boleh dikirim apa adanya
      throw new Error('Foto tidak bisa diproses. Coba foto lain atau kecilkan di galeri.');
    }
    if (kecil.size <= TARGET_BYTES) break;
  }
  if (kecil.size > MAX_BYTES) throw new Error('Foto terlalu besar meski sudah dikecilkan. Coba tangkapan layar bukti bayar.');
  return readFile(kecil, kecil === file ? file.name : file.name.replace(/\.[^.]+$/, '') + '.jpg');
}
