# Dipakai skrip lain. Alamat database sengaja ditulis tetap agar preview tidak pernah tersambung ke database asli.
cd "$(dirname "${BASH_SOURCE[0]}")/.."
export NODE_ENV=development PORT=4000 TRUST_PROXY=1
export DATABASE_URL=postgres://postgres@localhost:${PREVIEW_DB_PORT:-5432}/ecc
export PREVIEW_PASSWORD='Contoh-ECC-2026'
export SEED_SA_EMAIL=sa@contoh.ecc.id SEED_SA_PASSWORD="$PREVIEW_PASSWORD" DUMMY_PASSWORD="$PREVIEW_PASSWORD"
if [ -n "${CODESPACE_NAME:-}" ]; then
  D=${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}
  export PORTAL_URL="https://$CODESPACE_NAME-5173.$D" WEB_URL="https://$CODESPACE_NAME-5174.$D"
  export __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=".$D"
else
  export PORTAL_URL=http://localhost:5173 WEB_URL=http://localhost:5174
fi
export CORS_ORIGINS="$PORTAL_URL,$WEB_URL"
