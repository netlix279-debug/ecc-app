#!/usr/bin/env node
/** Mengisi alamat API di vercel.json portal dan web:  npm run set-api-host -- ecc-api.onrender.com */
import { readFileSync, writeFileSync } from 'node:fs';
const host = (process.argv[2] ?? '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
if (!/^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?$/i.test(host)) { console.error('Pakai: npm run set-api-host -- <host-api>   contoh: ecc-api.onrender.com'); process.exit(2); }
for (const app of ['portal', 'web']) {
  const p = new URL(`../apps/${app}/vercel.json`, import.meta.url);
  const j = JSON.parse(readFileSync(p, 'utf8'));
  for (const r of j.rewrites) if (r.destination.includes('/api/')) r.destination = `https://${host}/api/:path*`;
  writeFileSync(p, JSON.stringify(j, null, 2) + '\n');
  console.log(`apps/${app}/vercel.json -> https://${host}`);
}
console.log('Selanjutnya: git add -A && git commit && git push (Vercel akan redeploy).');
