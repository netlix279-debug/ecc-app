# ECC App

Monorepo: `apps/api` (Express + TypeScript), `apps/portal` dan `apps/web` (React + Vite), `packages/shared` (peran, matriks izin, aturan approval).

## Menjalankan
```bash
npm install
npm test            # termasuk test matriks RBAC
npm run typecheck
npm run dev:api     # http://localhost:4000/health  (salin .env.example ke apps/api/.env bila perlu)
npm run dev:portal  # http://localhost:5173
npm run dev:web     # http://localhost:5174
```
Perlu Node.js 20 atau lebih baru.

## Status
Fase 0 (fondasi) selesai. Fase 1 berikutnya: skema identitas dan RBAC di PostgreSQL, login, access management.
Rencana lengkap dan keputusan: lihat dokumen audit dan `docs/decisions.md`.
