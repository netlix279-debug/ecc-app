import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { env } from '../config';
import { createPool, migrate, pgDb } from '../core/db';
import { rahasiakanDatabase } from './galat';

if (!env.DATABASE_URL) throw new Error('Isi DATABASE_URL di apps/api/.env');
rahasiakanDatabase(env.DATABASE_URL);
const pool = createPool(env.DATABASE_URL);
const applied = await migrate(pgDb(pool), fileURLToPath(new URL('../../migrations', import.meta.url)));
console.log(applied.length ? `Migrasi diterapkan: ${applied.join(', ')}` : 'Tidak ada migrasi baru.');
await pool.end();
