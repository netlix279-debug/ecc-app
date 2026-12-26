#!/bin/bash
# Sekali saat codespace dibuat: pasang paket, isi database contoh, bangun portal dan web.
set -euo pipefail
source "$(dirname "$0")/env.sh"
npm ci
bash .devcontainer/database.sh
npm run -s db:migrate -w @ecc/api
npm run -s db:seed -w @ecc/api
npm run -s db:seed-dummy -w @ecc/api
npx tsx .devcontainer/akun-contoh.mts
npm run -s db:isi-standar -w @ecc/api
npm run -s build -w @ecc/portal
npm run -s build -w @ecc/web
