# ECC App

Monorepo: **backend** (Node.js + Express + PostgreSQL), **admin-portal** (React + Vite), **user-portal** (React + Vite). Tanpa Next.js.

## Menjalankan
```bash
docker compose up -d                      # PostgreSQL (atau pakai Postgres sendiri)

cd backend && cp .env.example .env        # isi JWT_SECRET
npm install && npm run db:setup && npm run dev      # API :4000

cd ../admin-portal && npm install && npm run dev    # http://localhost:5173
cd ../user-portal  && npm install && npm run dev    # http://localhost:5174
```
Login awal: `admin@ecc.local` / `ChangeMe123!` (ubah lewat `SEED_ADMIN_*` di `.env`, lalu ganti password setelah login).

## RBAC
- Tabel: `roles`, `permissions`, `role_permissions`, `users.role_id`. Permission berformat `modul.aksi`.
- Backend: `authenticate` + `authorize('users.read')` di setiap route (`backend/src/routes.js`). Permission dibaca dari DB tiap request, jadi perubahan role langsung berlaku.
- Frontend hanya menyembunyikan menu/tombol; keamanan sebenarnya ada di backend.
- Role bawaan: `super_admin` (semua, tidak bisa diubah), `admin`, `staff` (read-only), `user` (portal user saja).
- Hanya `portal.access` yang boleh masuk Portal Admin.

## Menambah modul baru
1. Tambah permission di `backend/src/setup.js` lalu jalankan `npm run db:setup`.
2. Tambah route backend dengan `authorize('modul.aksi')`.
3. Tambah segment/item di `admin-portal/src/menu.js` dan route di `App.jsx`.

## Produksi
Jalankan di balik reverse proxy satu domain (`/api` -> backend) agar cookie httpOnly bekerja, set `NODE_ENV=production` (cookie `secure`), dan pertimbangkan rate limiting pada `/api/auth/login`.
