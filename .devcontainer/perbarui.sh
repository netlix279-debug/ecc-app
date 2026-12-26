#!/bin/bash
# Memperbarui preview di codespace yang sudah ada ke versi terbaru. Data percobaan tetap ada.
set -euo pipefail
source "$(dirname "$0")/env.sh"
git checkout -q -- PREVIEW.md
git pull --ff-only
npm ci
bash .devcontainer/database.sh
npm run -s db:migrate -w @ecc/api
npm run -s db:seed-dummy -w @ecc/api -- --peran
npx tsx .devcontainer/akun-contoh.mts
npm run -s db:isi-standar -w @ecc/api
npm run -s build -w @ecc/portal
npm run -s build -w @ecc/web
pkill -f apps/api/src/server.ts || true
pkill -f 'vite preview' || true
sleep 1
exec bash .devcontainer/alamat.sh
