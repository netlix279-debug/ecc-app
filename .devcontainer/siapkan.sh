#!/bin/bash
# Sekali saat codespace dibuat: pasang paket, isi database contoh, bangun portal dan web.
set -euo pipefail
source "$(dirname "$0")/env.sh"
npm ci
for i in $(seq 60); do
  node -e 'const pg=require("pg");const c=new pg.Client(process.env.DATABASE_URL);c.connect().then(()=>c.end()).catch(()=>process.exit(1))' && break
  [ "$i" = 60 ] && { echo 'Database contoh tidak menyala.'; exit 1; }
  sleep 1
done
npm run -s db:migrate -w @ecc/api
npm run -s db:seed -w @ecc/api
npm run -s db:seed-dummy -w @ecc/api
npx tsx .devcontainer/akun-contoh.mts
npm run -s build -w @ecc/portal
npm run -s build -w @ecc/web
