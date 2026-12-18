import pg from 'pg';
import { resolveDbUrl } from './dburl.js';

// DATE dikembalikan sebagai string 'YYYY-MM-DD' (tanpa geser zona waktu), NUMERIC sebagai number.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));

export const db = resolveDbUrl();
export const pool = new pg.Pool({
  connectionString: db.url,
  // Di Vercel (serverless) tiap instance cukup memegang sedikit koneksi.
  max: process.env.VERCEL ? 3 : 10,
});
