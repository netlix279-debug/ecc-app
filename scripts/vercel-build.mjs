// Build untuk Vercel (juga bisa dijalankan lokal):
//  1. Siapkan/migrasi database bila DATABASE_URL tersedia (idempoten, aman dijalankan berulang)
//  2. Build user-portal -> dist/ dan admin-portal -> dist/admin/
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });

if (process.env.DATABASE_URL && !process.env.SKIP_DB_SETUP) {
  console.log('> Menyiapkan database…');
  run('npm run db:setup -w backend');
} else {
  console.log('> Lewati setup database (DATABASE_URL kosong atau SKIP_DB_SETUP diisi).');
}

run('npm run build -w user-portal');
run('npm run build -w admin-portal');

fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('user-portal/dist', 'dist', { recursive: true });
fs.cpSync('admin-portal/dist', 'dist/admin', { recursive: true });
console.log('> Selesai: dist/ (Portal User) dan dist/admin/ (Portal Admin)');
