import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, addUser, bearer, loginAs, setup } from './helpers';

describe('lupa password portal', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  const id: Record<string, string> = {};
  const token: Record<string, string> = {};
  const forgot = (email: string) => request(ctx.app).post('/api/auth/forgot').send({ email });
  const reset = (t: string, password = 'PasswordBaru123') => request(ctx.app).post('/api/auth/reset').send({ token: t, password });
  const link = (as: string, target: string) => request(ctx.app).post(`/api/access/users/${id[target]}/reset-link`).set(bearer(token[as]!));
  const queue = async (as: string) => (await request(ctx.app).get('/api/access/reset-requests').set(bearer(token[as]!))).body.items.map((r: { email: string }) => r.email);
  const antrean = async (as: string) => (await request(ctx.app).get('/api/dashboard/antrean').set(bearer(token[as]!))).body.reset_password;

  beforeAll(async () => {
    ctx = await setup();
    for (const [k, role] of [['sa', 'SA'], ['admin', 'Admin'], ['admindua', 'Admin'], ['guru', 'Guru'], ['staff', 'Staff'], ['siswa', 'Siswa']] as const)
      id[k] = await addUser(ctx.db, { email: `${k}@ecc.id`, roles: [role] });
    id.off = await addUser(ctx.db, { email: 'off@ecc.id', roles: ['Guru'], status: 'inactive' });
    for (const k of ['sa', 'admin', 'guru']) token[k] = (await loginAs(ctx.app, `${k}@ecc.id`)).token;
  });

  it('jawaban sama untuk email terdaftar maupun tidak; hanya akun portal aktif yang masuk antrean', async () => {
    for (const e of ['GURU@ecc.id', 'guru@ecc.id', 'admindua@ecc.id', 'siswa@ecc.id', 'off@ecc.id', 'nobody@ecc.id']) {
      const res = await forgot(e);
      expect([res.status, res.text]).toEqual([204, '']);
    }
    expect((await forgot('bukan-email')).status).toBe(400);
    expect(await queue('sa')).toEqual(['guru@ecc.id', 'admindua@ecc.id']);
    expect([await antrean('sa'), await antrean('admin'), await antrean('guru')]).toEqual([2, 2, 0]);
  });

  it('Admin menangani semua akun kecuali SA; Guru tidak sama sekali', async () => {
    expect((await request(ctx.app).get('/api/access/reset-requests').set(bearer(token.guru!))).status).toBe(403);
    for (const target of ['sa', 'staff']) expect((await link('guru', target)).status).toBe(403);
    await forgot('sa@ecc.id');
    expect([await antrean('sa'), await antrean('admin')]).toEqual([3, 2]);
    expect(await queue('admin')).toEqual(['guru@ecc.id', 'admindua@ecc.id']);
    expect((await link('admin', 'sa')).status).toBe(403);
    expect((await request(ctx.app).delete(`/api/access/reset-requests/${id.sa}`).set(bearer(token.admin!))).status).toBe(403);
    await request(ctx.app).delete(`/api/access/reset-requests/${id.sa}`).set(bearer(token.sa!)).expect(204);
    expect((await link('admin', 'staff')).status).toBe(201);
    expect((await link('sa', 'off')).status).toBe(409);
  });

  it('tautan mengganti password sekali, mencabut sesi lama, dan tidak disimpan dalam bentuk asli', async () => {
    const old = await loginAs(ctx.app, 'guru@ecc.id');
    const { status, body } = await link('sa', 'guru');
    expect(status).toBe(201);
    expect(await queue('sa')).toEqual(['admindua@ecc.id']);
    const [row] = await ctx.db.query<{ token_hash: string }>('SELECT token_hash FROM password_reset WHERE user_id = $1', [id.guru]);
    expect(row!.token_hash).not.toBe(body.token);
    expect((await reset(body.token, 'pendek')).status).toBe(400);
    const ok = await reset(body.token);
    expect([ok.status, ok.body]).toEqual([200, { portal: true }]);
    expect((await reset(body.token, 'PasswordLain123')).body.error.code).toBe('RESET_INVALID');
    expect((await request(ctx.app).post('/api/auth/refresh').set('Cookie', old.cookie!)).status).toBe(401);
    expect((await loginAs(ctx.app, 'guru@ecc.id', PASSWORD)).res.status).toBe(401);
    expect((await loginAs(ctx.app, 'guru@ecc.id', 'PasswordBaru123')).res.status).toBe(200);
  });

  it('tautan lama batal oleh tautan baru, kedaluwarsa, perubahan role, dan penonaktifan', async () => {
    const make = async () => (await link('sa', 'staff')).body.token as string;
    const gagal = async (t: string) => expect((await reset(t)).status).toBe(400);
    const patch = (b: object) => request(ctx.app).patch(`/api/access/users/${id.staff}`).set(bearer(token.sa!)).send(b).expect(204);
    const first = await make();
    const second = await make();
    await gagal(first);
    await ctx.db.query(`UPDATE password_reset SET expires_at = now() - interval '1 minute' WHERE user_id = $1`, [id.staff]);
    await gagal(second);
    const third = await make();
    await request(ctx.app).put(`/api/access/users/${id.staff}/roles`).set(bearer(token.sa!)).send({ roles: ['Admin'] }).expect(204);
    await gagal(third);
    const fourth = await make();
    await patch({ status: 'inactive' });
    await patch({ status: 'active' });
    await gagal(fourth);
    const fifth = await make();
    await patch({ password: 'DariAdmin123' });
    await gagal(fifth);
  });

  it('permintaan baru tidak membatalkan tautan yang sudah dikirim; Abaikan mengosongkan antrean', async () => {
    const t = (await link('sa', 'admindua')).body.token;
    await forgot('admindua@ecc.id');
    expect(await queue('sa')).toEqual(['admindua@ecc.id']);
    await request(ctx.app).delete(`/api/access/reset-requests/${id.admindua}`).set(bearer(token.sa!)).expect(204);
    expect(await queue('sa')).toEqual([]);
    expect((await reset(t)).status).toBe(200);
  });

  it('akun siswa diarahkan ke halaman siswa', async () => {
    expect((await reset((await link('sa', 'siswa')).body.token)).body).toEqual({ portal: false });
  });
});
