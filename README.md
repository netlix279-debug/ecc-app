# ECC App

Monorepo (npm workspaces): **backend** (Node.js + Express + PostgreSQL), **admin-portal** (React + Vite), **user-portal** (React + Vite). Tanpa Next.js. Siap deploy ke **Vercel**.

## Menjalankan (lokal)
```bash
docker compose up -d                      # PostgreSQL (atau pakai Postgres sendiri)
npm install                               # sekali di root (npm workspaces)

cp backend/.env.example backend/.env      # isi JWT_SECRET
npm run db:setup                          # buat/migrasi tabel + seed role & super_admin
npm run dev:api                           # API :4000
npm run dev:admin                         # http://localhost:5173
npm run dev:user                          # http://localhost:5174
```
Login awal: `admin@ecc.local` / `ChangeMe123!` (ubah lewat `SEED_ADMIN_*` di `.env`, lalu ganti password setelah login).

## Deploy ke Vercel
Satu project Vercel untuk semuanya (satu domain, jadi cookie login httpOnly langsung jalan):

| URL | Isi |
|---|---|
| `/` | Portal User |
| `/admin/` | Portal Admin |
| `/api/*` | API Express (Serverless Function `api/index.js`) |

1. **Import repo** di vercel.com → *Add New → Project* → pilih repo ini. Root Directory biarkan `./`; framework, build & output sudah diatur di `vercel.json`.
2. **Database**: di tab *Storage* project, tambahkan **Neon (Postgres)** dari Marketplace (atau Postgres lain: Supabase, dll.). Pastikan env `DATABASE_URL` terisi (pakai connection string **pooled** bila ada).
3. **Environment Variables** (Settings → Environment Variables):
   - `JWT_SECRET` – string acak panjang (mis. `openssl rand -hex 32`)
   - `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` – akun super_admin pertama (opsional, default di atas)
4. **Deploy** (atau **Redeploy** bila database/env baru ditambahkan setelah deploy pertama — env baru hanya terbaca oleh deployment berikutnya).
5. Buka `https://<project>.vercel.app/api/health`. Hasil yang benar: `"db":"ok"`, `"jwtSecret":true`, `"super_admins":1`. Jika `db` berisi pesan error, perbaiki sesuai pesan itu.
6. Buka `https://<project>.vercel.app/admin/`, login, lalu **segera ganti password** super_admin.

Setup database (buat tabel + seed role & super_admin) berjalan **dua kali lapis**:
- saat build (`scripts/vercel-build.mjs`) bila env database tersedia — isi `SKIP_DB_SETUP=1` untuk mematikan;
- otomatis saat API pertama kali diakses di tiap instance, bila versi setup di tabel `app_meta` belum sesuai `SETUP_VERSION` (`backend/src/setup-lib.js`). Naikkan `SETUP_VERSION` setiap mengubah permission/role/schema.

Env database dibaca dari `DATABASE_URL`, `POSTGRES_URL`, `DATABASE_URL_UNPOOLED`, atau nama berprefix seperti `STORAGE_DATABASE_URL` (prefix kustom integrasi Neon).

Catatan: `NODE_ENV=production` di Vercel membuat cookie `secure` (wajib HTTPS — sudah otomatis di Vercel). Pertimbangkan rate limiting login (mis. Vercel Firewall rule untuk `/api/auth/login`).

## Manajemen Sekolah
Menu baru di Portal Admin (segment **Manajemen Sekolah**), API di `backend/src/school.js` (`/api/school/*`):

| Menu | Isi | Permission |
|---|---|---|
| Profil Sekolah | Nama, NPSN, kepala sekolah, kontak | `school.read` / `school.manage` |
| Tahun Ajaran & Kelas | Tahun ajaran + semester (satu yang aktif), kelas/rombel, wali kelas | `school.read` / `school.manage` |
| Siswa | Data induk siswa, kelas, orang tua/wali, pencarian | `students.read` / `students.manage` |
| Guru | Data guru | `teachers.read` / `teachers.manage` |
| Mata Pelajaran | Mapel + mapel per kelas & guru pengampu | `subjects.read` / `subjects.manage` |
| Jadwal Pelajaran | Jadwal mingguan per kelas / per guru, cek bentrok kelas & guru | `subjects.read` / `subjects.manage` |
| Absensi | Input harian (H/S/I/A + keterangan) dan rekap per periode | `attendance.read` / `attendance.manage` |
| Nilai | Tugas/UTS/UAS per mapel, nilai akhir 30/30/40 & predikat | `grades.read` / `grades.manage` |

Role bawaan baru: `guru` (lihat data sekolah, input absensi & nilai). `staff` mendapat akses baca data sekolah.
Menjalankan `db:setup` pada database lama akan menambahkan permission baru ke role bawaan tanpa menimpa setelan role yang sudah Anda ubah.

## RBAC
- Tabel: `roles`, `permissions`, `role_permissions`, `users.role_id`. Permission berformat `modul.aksi`.
- Backend: `authenticate` + `authorize('users.read')` di setiap route (`backend/src/routes.js`). Permission dibaca dari DB tiap request, jadi perubahan role langsung berlaku.
- Frontend hanya menyembunyikan menu/tombol; keamanan sebenarnya ada di backend.
- Role bawaan: `super_admin` (semua, tidak bisa diubah), `admin`, `staff` (read-only), `guru` (data sekolah + input absensi & nilai), `user` (portal user saja).
- Hanya `portal.access` yang boleh masuk Portal Admin.

## Menambah modul baru
1. Tambah permission di `backend/src/setup-lib.js`, naikkan `SETUP_VERSION`, lalu jalankan `npm run db:setup` (di Vercel otomatis).
2. Tambah route backend dengan `authorize('modul.aksi')`.
3. Tambah segment/item di `admin-portal/src/menu.js` dan route di `App.jsx`.
