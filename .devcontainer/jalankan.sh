#!/bin/bash
# Tiap codespace menyala: jalankan API, portal, dan web di latar belakang.
source "$(dirname "$0")/env.sh"
ROOT=$PWD; LOG=/tmp/preview; mkdir -p "$LOG"
nyala() { curl -s -o /dev/null "http://127.0.0.1:$1"; }
bash .devcontainer/database.sh || exit 1
nyala 4000 || setsid nohup node_modules/.bin/tsx apps/api/src/server.ts > "$LOG/api.log" 2>&1 < /dev/null &
for x in portal:5173 web:5174; do
  app=${x%:*}; port=${x#*:}
  # npm menaruh vite di folder aplikasi atau di akar, tergantung package-lock
  vite="$ROOT/apps/$app/node_modules/.bin/vite"; [ -x "$vite" ] || vite="$ROOT/node_modules/.bin/vite"
  nyala "$port" || (cd "apps/$app" && exec setsid nohup "$vite" preview --host 0.0.0.0 --port "$port" --strictPort > "$LOG/$app.log" 2>&1 < /dev/null) &
done
for i in $(seq 60); do nyala 4000 && nyala 5173 && nyala 5174 && exit 0; sleep 1; done
echo 'Preview belum menyala. Isi log:'; tail -n 20 "$LOG"/*.log; exit 1
