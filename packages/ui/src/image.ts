export interface Upload { nama: string; tipe: string; data: string }
export const MAX_BYTES = 2 * 1024 * 1024;

export const readFile = (f: Blob, nama: string) => new Promise<Upload>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok({ nama, tipe: f.type, data: String(r.result).split(',')[1] ?? '' });
  r.onerror = () => no(new Error('File tidak terbaca.'));
  r.readAsDataURL(f);
});

async function shrink(file: File, maxSide: number, quality: number): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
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
 * Menyiapkan bukti bayar: foto dari HP (3-8 MB) otomatis dikecilkan agar lolos batas 2 MB.
 * PDF tidak bisa dikecilkan di browser, jadi hanya diperiksa ukurannya.
 */
export async function prepareBukti(file: File): Promise<Upload> {
  if (file.type === 'application/pdf') {
    if (file.size > MAX_BYTES) throw new Error('PDF terlalu besar (maksimal 2 MB). Gunakan foto/tangkapan layar bukti bayar.');
    return readFile(file, file.name);
  }
  if (file.type !== 'image/jpeg' && file.type !== 'image/png') throw new Error('Format harus JPG, PNG, atau PDF.');
  if (file.size <= 1.5 * 1024 * 1024) return readFile(file, file.name);
  const nama = file.name.replace(/\.[^.]+$/, '') + '.jpg';
  for (const [side, q] of [[1600, 0.82], [1200, 0.7], [900, 0.6]] as const) {
    let blob: Blob;
    try { blob = await shrink(file, side, q); } catch { throw new Error('Foto tidak bisa diproses. Coba foto lain atau kecilkan di galeri.'); }
    if (blob.size <= MAX_BYTES) return readFile(blob, nama);
  }
  throw new Error('Foto terlalu besar meski sudah dikecilkan. Coba tangkapan layar bukti bayar.');
}
