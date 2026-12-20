import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import type { Role } from '@ecc/shared';
import request from 'supertest';
import { createApp } from '../src/app';
import { migrate, type Db } from '../src/core/db';
import { insertUser } from '../src/modules/access/service';

export const PASSWORD = 'Passw0rd!xyz';

export function pgliteDb(pg: PGlite): Db {
  const wrap = (c: any): Db => ({
    query: async (sql, params) => (await c.query(sql, params)).rows,
    exec: async (sql) => { await c.exec(sql); },
    transaction: async (fn) => (c.transaction ? c.transaction((tx: any) => fn(wrap(tx))) : fn(wrap(c))),
  });
  return wrap(pg);
}

export async function setup() {
  const db = pgliteDb(new PGlite());
  await migrate(db, path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations'));
  return { db, app: createApp({ db }) };
}

export async function addUser(db: Db, o: { email: string; roles: Role[]; name?: string; status?: 'inactive' }) {
  const id = await insertUser(db, { name: o.name ?? 'Tester', email: o.email, password: PASSWORD, roles: o.roles });
  if (o.status) await db.query('UPDATE users SET status = $2 WHERE id = $1', [id, o.status]);
  return id;
}

export async function loginAs(app: ReturnType<typeof createApp>, email: string, password = PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  const raw = (res.headers['set-cookie'] as unknown as string[] | undefined)?.[0];
  return { res, token: res.body.accessToken as string, cookie: raw?.split(';')[0] };
}
export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
