import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app';
import type { Db } from './core/db';
import { errorHandler } from './core/errors';
import { authorize } from './core/rbac';
import type { Role } from '@ecc/shared';

describe('app', () => {
  it('/health ok', async () => {
    const res = await request(createApp({ db: {} as Db })).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });
  it('rute tak dikenal 404 dengan format error standar', async () => {
    const res = await request(createApp({ db: {} as Db })).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('middleware authorize', () => {
  const build = (roles?: Role[]) => {
    const app = express();
    app.use((req, _res, next) => { if (roles) req.auth = { userId: '1', roles, program_ids: [], level_ids: [] }; next(); });
    app.get('/siswa', authorize('siswa', 'read'), (req, res) => res.json({ scope: req.scope }));
    app.post('/siswa', authorize('siswa', 'create'), (_req, res) => res.sendStatus(201));
    app.use(errorHandler);
    return app;
  };
  it('401 tanpa login', async () => {
    expect((await request(build()).get('/siswa')).status).toBe(401);
  });
  it('Guru boleh baca (scope kelas), tidak boleh create', async () => {
    const res = await request(build(['Guru'])).get('/siswa');
    expect(res.body).toEqual({ scope: 'kelas' });
    expect((await request(build(['Guru'])).post('/siswa')).status).toBe(403);
  });
  it('Staff boleh create', async () => {
    expect((await request(build(['Staff'])).post('/siswa')).status).toBe(201);
  });
});
