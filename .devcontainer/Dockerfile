FROM postgres:16-bookworm AS pg

FROM mcr.microsoft.com/devcontainers/javascript-node:22-bookworm
# Postgres disalin dari image resminya (Debian yang sama) agar semuanya jalan dalam satu kontainer
COPY --from=pg /usr/lib/postgresql /usr/lib/postgresql
COPY --from=pg /usr/share/postgresql /usr/share/postgresql
RUN ! ldd /usr/lib/postgresql/16/bin/postgres /usr/lib/postgresql/16/bin/initdb /usr/lib/postgresql/16/bin/pg_ctl | grep 'not found'
