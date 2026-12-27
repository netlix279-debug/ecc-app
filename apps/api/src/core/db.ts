import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}

export function pgDb(pool: pg.Pool): Db {
  return {
    query: async (sql, params) => (await pool.query(sql, params as any[])).rows,
    exec: async (sql) => { await pool.query(sql); },
    transaction: async (fn) => {
      const client = await pool.connect();
      const tx: Db = {
        query: async (sql, params) => (await client.query(sql, params as any[])).rows,
        exec: async (sql) => { await client.query(sql); },
        transaction: (inner) => inner(tx),
      };
      try {
        await client.query('BEGIN');
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
  };
}

export function createPool(connectionString: string) {
  const pool = new pg.Pool({ connectionString, max: 10 }); // dengan 5, 300 pengguna bersamaan mengantre dua kali lebih lama
  // Neon menutup koneksi idle; tanpa handler ini proses bisa mati.
  pool.on('error', (err) => console.error('Koneksi database idle error:', err.message));
  return pool;
}

/** Menjalankan file .sql berurutan yang belum tercatat di schema_migrations. Mengembalikan nama file yang baru diterapkan. */
export async function migrate(db: Db, dir: string): Promise<string[]> {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await db.query<{ name: string }>('SELECT name FROM schema_migrations')).map((r) => r.name));
  const pending = (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort().filter((f) => !done.has(f));
  for (const file of pending) {
    const sql = await fs.readFile(path.join(dir, file), 'utf8');
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    });
  }
  return pending;
}
