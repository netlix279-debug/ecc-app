// Build untuk Vercel (juga bisa dijalankan lokal):
//  1. Siapkan/migrasi database bila DATABASE_URL tersedia (idempoten, aman dijalankan berulang)
//  2. Build user-portal -> dist/ dan admin-portal -> dist/admin/
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { resolveDbUrl } from '../backend/src/dburl.js';

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });

const db = resolveDbUrl();
if (db.url && !process.env.SKIP_DB_SETUP) {
  console.log(`> Menyiapkan database (env ${db.key})…`);
  try {
    run('npm run db:setup -w backend');
  } catch {
    // Jangan gagalkan deploy: API juga menjalankan setup otomatis saat request pertama.
    console.warn('> PERINGATAN: setup database saat build gagal; akan dicoba lagi otomatis saat API pertama diakses.');
  }
} else {
  console.log(db.url ? '> Lewati setup database (SKIP_DB_SETUP diisi).'
    : '> Env database belum ada saat build; setup akan berjalan otomatis saat API pertama diakses.');
}

run('npm run build -w user-portal');
run('npm run build -w admin-portal');

fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('user-portal/dist', 'dist', { recursive: true });
fs.cpSync('admin-portal/dist', 'dist/admin', { recursive: true });
console.log('> Selesai: dist/ (Portal User) dan dist/admin/ (Portal Admin)');
