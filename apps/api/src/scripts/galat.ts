/**
 * Log GitHub Actions di repo publik bisa dibaca siapa saja, sedangkan pesan gagal koneksi memuat alamat database.
 * Kesalahan skrip dicetak tanpa alamat dan nama pengguna database.
 */
export function rahasiakanDatabase(url: string) {
  process.on('uncaughtException', (e: Error & { code?: string }) => {
    let teks = e.stack || String(e);
    try {
      const u = new URL(url);
      for (const x of [u.hostname, u.username, u.password]) if (x) teks = teks.replaceAll(x, '***');
    } catch { teks = 'DATABASE_URL bukan alamat database yang valid.'; }
    console.error(teks.replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '***'), e.code ?? '');
    process.exit(1);
  });
}
