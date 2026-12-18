// Cari connection string Postgres dari env. Integrasi Neon/Vercel bisa memakai nama berbeda
// (DATABASE_URL, POSTGRES_URL, atau dengan prefix kustom seperti STORAGE_DATABASE_URL).
const PREFERRED = ['DATABASE_URL', 'POSTGRES_URL', 'DATABASE_URL_UNPOOLED', 'POSTGRES_URL_NON_POOLING', 'POSTGRES_PRISMA_URL'];

export function resolveDbUrl(env = process.env) {
  for (const k of PREFERRED) if (env[k]) return { key: k, url: env[k] };
  const k = Object.keys(env).sort().find((x) => /(_DATABASE_URL|_POSTGRES_URL)$/.test(x) && /^postgres(ql)?:\/\//.test(env[x] || ''));
  return k ? { key: k, url: env[k] } : { key: null, url: null };
}
