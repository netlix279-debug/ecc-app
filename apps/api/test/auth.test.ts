import { ROLES } from '@ecc/shared';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { addUser, bearer, loginAs, setup } from './helpers';

describe('auth', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    ctx = await setup();
    await addUser(ctx.db, { email: 'guru@ecc.id', roles: ['Guru'] });
    await addUser(ctx.db, { email: 'off@ecc.id', roles: ['Guru'], status: 'inactive' });
  });

  it('role di database sama dengan role di kode (tanpa Publik)', async () => {
    const rows = await ctx.db.query<{ code: string }>('SELECT code FROM roles');
    expect(rows.map((r) => r.code).sort()).toEqual(ROLES.filter((r) => r !== 'Publik').sort());
  });

  it('login sukses (email tidak peka huruf) mengembalikan token, role, dan cookie httpOnly', async () => {
    const { res } = await loginAs(ctx.app, 'GURU@ecc.id');
    expect(res.status).toBe(200);
    expect(res.body.user.roles).toEqual(['Guru']);
    expect(res.headers['set-cookie']![0]).toMatch(/ecc_rt=.*HttpOnly/);
    expect(res.body.user.password_hash).toBeUndefined();
  });

  it('password salah, user tak ada, dan akun nonaktif sama-sama 401 generik', async () => {
    for (const [email, pw] of [['guru@ecc.id', 'salah-salah-1'], ['nobody@ecc.id', 'apa-saja-123'], ['off@ecc.id', 'Passw0rd!xyz']] as const) {
      const { res } = await loginAs(ctx.app, email, pw);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    }
    const fails = await ctx.db.query('SELECT 1 FROM audit_logs WHERE action = $1', ['login_failed']);
    expect(fails.length).toBeGreaterThanOrEqual(3);
  });

  it('/me butuh token yang valid', async () => {
    expect((await request(ctx.app).get('/api/auth/me')).status).toBe(401);
    expect((await request(ctx.app).get('/api/auth/me').set(bearer('bukan-token'))).status).toBe(401);
    const { token } = await loginAs(ctx.app, 'guru@ecc.id');
    const me = await request(ctx.app).get('/api/auth/me').set(bearer(token));
    expect(me.body.user.email).toBe('guru@ecc.id');
  });

  it('refresh merotasi token; token lama dipakai ulang mencabut seluruh sesi', async () => {
    const { cookie } = await loginAs(ctx.app, 'guru@ecc.id');
    const r1 = await request(ctx.app).post('/api/auth/refresh').set('Cookie', cookie!);
    expect(r1.status).toBe(200);
    const newCookie = (r1.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
    expect(newCookie).not.toBe(cookie);
    await ctx.db.query(`UPDATE refresh_tokens SET revoked_at = revoked_at - interval '31 seconds' WHERE revoked_at IS NOT NULL`);
    expect((await request(ctx.app).post('/api/auth/refresh').set('Cookie', cookie!)).status).toBe(401);
    expect((await request(ctx.app).post('/api/auth/refresh').set('Cookie', newCookie)).status).toBe(401);
  });

  it('token yang baru saja dirotasi masih diterima, tetapi satu sesi tetap satu token aktif', async () => {
    const { cookie, token } = await loginAs(ctx.app, 'guru@ecc.id');
    const segarkan = (c: string) => request(ctx.app).post('/api/auth/refresh').set('Cookie', c);
    const isi = (r: { headers: Record<string, unknown> }) => (r.headers['set-cookie'] as string[])[0]!.split(';')[0]!;
    const aktif = async () => (await ctx.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM refresh_tokens WHERE revoked_at IS NULL AND sesi_id = (SELECT sesi_id FROM refresh_tokens WHERE token_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex'))`, [cookie!.split('=')[1]]))[0]!.n;
    expect((await segarkan(cookie!)).status).toBe(200); // jawabannya tidak pernah sampai ke browser
    const r2 = await segarkan(cookie!);
    expect(r2.status).toBe(200);
    expect(await aktif()).toBe(1);
    const bersamaan = await Promise.all([segarkan(isi(r2)), segarkan(isi(r2)), segarkan(isi(r2))]);
    expect(bersamaan.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await aktif()).toBe(1);
    // keluar dengan token yang sudah digantikan tetap menutup sesinya
    await request(ctx.app).post('/api/auth/logout').set('Cookie', isi(r2)).expect(204);
    expect(await aktif()).toBe(0);
    expect((await segarkan(isi(r2))).status).toBe(401);
    expect((await request(ctx.app).get('/api/auth/me').set(bearer(token))).status).toBe(401);
  });

  it('logout mencabut refresh token', async () => {
    const { cookie } = await loginAs(ctx.app, 'guru@ecc.id');
    expect((await request(ctx.app).post('/api/auth/logout').set('Cookie', cookie!)).status).toBe(204);
    expect((await request(ctx.app).post('/api/auth/refresh').set('Cookie', cookie!)).status).toBe(401);
  });

  it('input tidak valid ditolak 400', async () => {
    expect((await request(ctx.app).post('/api/auth/login').send({ email: 'bukan-email' })).status).toBe(400);
  });

  it('ubah nama sendiri; nama kosong ditolak', async () => {
    const { token } = await loginAs(ctx.app, 'guru@ecc.id');
    const ok = await request(ctx.app).patch('/api/auth/me').set(bearer(token)).send({ name: '  Guru Baru  ' });
    expect(ok.status).toBe(200);
    expect(ok.body.user.name).toBe('Guru Baru');
    expect((await request(ctx.app).patch('/api/auth/me').set(bearer(token)).send({ name: '' })).status).toBe(400);
    expect((await request(ctx.app).patch('/api/auth/me').set(bearer(token)).send({ email: 'x@y.id' })).status).toBe(400);
  });

  it('ganti password: salah ditolak; benar mencabut sesi lama dan menerbitkan sesi baru', async () => {
    const { token, cookie } = await loginAs(ctx.app, 'guru@ecc.id');
    const bad = await request(ctx.app).post('/api/auth/password').set(bearer(token)).send({ current: 'salah-salah-1', next: 'PasswordBaru123' });
    expect(bad.status).toBe(400);
    const ok = await request(ctx.app).post('/api/auth/password').set(bearer(token)).send({ current: 'Passw0rd!xyz', next: 'PasswordBaru123' });
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toBeTruthy();
    expect((await request(ctx.app).post('/api/auth/refresh').set('Cookie', cookie!)).status).toBe(401);
    expect((await loginAs(ctx.app, 'guru@ecc.id', 'Passw0rd!xyz')).res.status).toBe(401);
    expect((await loginAs(ctx.app, 'guru@ecc.id', 'PasswordBaru123')).res.status).toBe(200);
  });
});
