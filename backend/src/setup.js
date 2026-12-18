import 'dotenv/config';
import { db, pool } from './db.js';
import { runSetup } from './setup-lib.js';

if (!db.url) {
  console.error('Connection string Postgres tidak ditemukan (DATABASE_URL / POSTGRES_URL).');
  process.exit(1);
}
console.log(`Memakai database dari env ${db.key}`);
await runSetup();
await pool.end();
