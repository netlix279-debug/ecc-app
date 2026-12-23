# ECC App

Monorepo: `apps/api` (Express + TypeScript + PostgreSQL), `apps/portal` dan `apps/web` (React + Vite), `packages/shared` (peran, matriks izin, aturan approval).

## Setup (Fase 1)
Perlu Node.js 20+ dan database PostgreSQL (Neon).

```bash
npm install
cp apps/api/.env.example apps/api/.env      # lalu isi DATABASE_URL, JWT_SECRET, SEED_SA_EMAIL, SEED_SA_PASSWORD
npm run db:migrate -w @ecc/api              # buat tabel + role
npm run db:seed -w @ecc/api                 # buat Super Admin pertama (hanya jika belum ada SA)
npm run dev:api                             # http://localhost:4000/health
npm run dev:portal                          # http://localhost:5173  (login dengan akun SA)
```

Tabel prototipe lama di Neon dibuang sekali saja dengan (DESTRUKTIF, menghapus SEMUA tabel):
```bash
npm run db:reset -w @ecc/api -- --yes
```

## Pengujian
```bash
npm test            # matriks RBAC + API (login, refresh token, access management) memakai Postgres in-memory
npm run typecheck
```

## Keamanan yang sudah ada
- Password di-hash bcrypt; akun portal minimal 12 karakter, siswa 8; password buatan orang lain wajib diganti saat pertama masuk.
- Percobaan login dibatasi per akun dan per alamat IP; pesan error login generik.
- Access token singkat (15 menit, header Bearer) + refresh token acak di cookie httpOnly, dirotasi tiap pakai; pemakaian ulang token lama mencabut semua sesi.
- Sesi dan role dibaca dari database di setiap request, jadi keluar, ganti password, perubahan role, dan penonaktifan langsung berlaku.
- Portal dan web memakai Content-Security-Policy dan tidak bisa ditampilkan di dalam situs lain (`apps/*/vercel.json`).
- SA terakhir dan akun sendiri tidak bisa dinonaktifkan/dihapus; Admin hanya mengelola akun Guru, Staff, Siswa.
- Semua perubahan akun tercatat di `audit_logs`.

## Struktur
Lihat `docs/decisions.md` dan dokumen "Audit dan Rencana Revamp ECC App". Fase 2 selesai (shell portal). Berikutnya: master data dan approval (Fase 3).

## Deployment
Lihat `docs/DEPLOY.md` (Neon + Render + Vercel), `render.yaml`, dan `apps/*/vercel.json`.
