#!/bin/bash
# Menyalakan Postgres contoh di dalam kontainer ini; dibuat dulu bila belum ada.
set -e
B=/usr/lib/postgresql/16/bin D=$HOME/data-contoh
[ -f "$D/PG_VERSION" ] || "$B/initdb" -D "$D" -U postgres -A trust -E UTF8 --locale=C.UTF-8 > /dev/null
if ! "$B/psql" -h /tmp -U postgres -c '' > /dev/null 2>&1; then
  rm -f "$D/postmaster.pid" # sisa dari codespace yang berhenti mendadak bisa menghalangi server menyala
  "$B/pg_ctl" -D "$D" -l "$D/server.log" -o '-c listen_addresses=localhost -k /tmp' -w start > /dev/null
fi
[ -n "$("$B/psql" -h /tmp -U postgres -Atc "select 1 from pg_database where datname='ecc'")" ] || "$B/createdb" -h /tmp -U postgres ecc
