import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { seedSuperAdmin } from '../src/modules/access/service';
import { PASSWORD, addUser, bearer, loginAs, setup } from './helpers';

describe('access management', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  let sa: string, admin: string, guru: string;
  let guruId: string, adminId: string, saId: string;

  beforeAll(async () => {
    ctx = await setup();
    saId = (await seedSuperAdmin(ctx.db, 'sa@ecc.id', PASSWORD))!;
    adminId = await addUser(ctx.db, { email: 'admin@ecc.id', roles: ['Admin'] });
    guruId = await addUser(ctx.db, { email: 'guru@ecc.id', roles: ['Guru'] });
    await addUser(ctx.db, { email: 'siswa@ecc.id', roles: ['Siswa'] });
    sa = (await loginAs(ctx.app, 'sa@ecc.id')).token;
    admin = (await loginAs(ctx.app, 'admin@ecc.id')).token;
    guru = (await loginAs(ctx.app, 'guru@ecc.id')).token;
  });

  it('seed SA hanya jalan sekali', async () => {
    expect(await seedSuperAdmin(ctx.db, 'lain@ecc.id', PASSWORD)).toBeNull();
  });

  it('tanpa login 401, Guru 403', async () => {
    expect((await request(ctx.app).get('/api/access/users')).status).toBe(401);
    expect((await request(ctx.app).get('/api/access/users').set(bearer(guru))).status).toBe(403);
  });

  it('SA membuat akun; email ganda 409; password lemah 400', async () => {
    const body = { name: 'Staff Baru', email: 'staff@ecc.id', password: 'Passw0rd!xyz', roles: ['Staff'] };
    expect((await request(ctx.app).post('/api/access/users').set(bearer(sa)).send(body)).status).toBe(201);
    expect((await request(ctx.app).post('/api/access/users').set(bearer(sa)).send(body)).status).toBe(409);
    expect((await request(ctx.app).post('/api/access/users').set(bearer(sa)).send({ ...body, email: 'x@ecc.id', password: 'pendek' })).status).toBe(400);
  });

  it('Admin mengelola semua akun kecuali akun SA, dan tidak bisa membuat SA', async () => {
    const as = (m: 'get' | 'post' | 'patch' | 'put' | 'delete', url: string, b?: object) => request(ctx.app)[m](`/api/access${url}`).set(bearer(admin)).send(b);
    const baru = (roles: string[]) => ({ name: 'Akun Uji', email: 'uji@ecc.id', password: PASSWORD, roles });
    expect((await as('get', '/users')).status).toBe(200);
    expect((await as('post', '/users', baru(['SA']))).status).toBe(403);
    expect((await as('post', '/users', baru(['Staff', 'SA']))).status).toBe(403);
    const dibuat = await as('post', '/users', baru(['Staff']));
    expect(dibuat.status).toBe(201);
    const id = dibuat.body.id;
    expect((await as('put', `/users/${id}/roles`, { roles: ['Admin'] })).status).toBe(204);
    expect((await as('put', `/users/${id}/roles`, { roles: ['Admin', 'SA'] })).status).toBe(403);
    expect((await as('put', `/users/${adminId}/roles`, { roles: ['SA'] })).status).toBe(403);
    expect((await as('patch', `/users/${id}`, { name: 'Nama Lain', password: 'Baru12345678' })).status).toBe(204);
    expect((await as('patch', `/users/${id}`, { status: 'inactive' })).status).toBe(204);
    expect((await as('delete', `/users/${id}`)).status).toBe(204);
    expect((await as('delete', `/users/${adminId}`)).status).toBe(409); // akun sendiri
    for (const b of [{ status: 'inactive' }, { password: 'Baru12345678' }, { name: 'Ganti' }]) expect((await as('patch', `/users/${saId}`, b)).status).toBe(403);
    expect((await as('put', `/users/${saId}/roles`, { roles: ['Staff'] })).status).toBe(403);
    expect((await as('delete', `/users/${saId}`)).status).toBe(403);
    expect((await request(ctx.app).get('/api/auth/me').set(bearer(sa))).status).toBe(200);
  });

  it('akun yang dinonaktifkan SA langsung keluar dan tidak bisa login', async () => {
    expect((await request(ctx.app).patch(`/api/access/users/${guruId}`).set(bearer(sa)).send({ status: 'inactive' })).status).toBe(204);
    expect((await request(ctx.app).get('/api/auth/me').set(bearer(guru))).status).toBe(401);
    expect((await loginAs(ctx.app, 'guru@ecc.id')).res.status).toBe(401);
  });

  it('Pengaturan tetap bisa disimpan Admin dan SA, bukan Staff', async () => {
    const simpan = (t: string) => request(ctx.app).put('/api/registrasi/settings/all').set(bearer(t)).send({ biaya_registrasi: 100000, info_pembayaran: 'BCA 123' });
    expect((await simpan(admin)).status).toBe(204);
    expect((await simpan(sa)).status).toBe(204);
    const staff = (await loginAs(ctx.app, 'staff@ecc.id', 'Passw0rd!xyz')).token;
    expect((await simpan(staff)).status).toBe(403);
  });

  it('reset password mencabut sesi lama', async () => {
    const siswaRow = (await ctx.db.query<{ id: string }>(`SELECT id FROM users WHERE email='siswa@ecc.id'`))[0]!;
    const { cookie } = await loginAs(ctx.app, 'siswa@ecc.id');
    expect((await request(ctx.app).patch(`/api/access/users/${siswaRow.id}`).set(bearer(sa)).send({ password: 'PasswordBaru123' })).status).toBe(204);
    expect((await request(ctx.app).post('/api/auth/refresh').set('Cookie', cookie!)).status).toBe(401);
    expect((await loginAs(ctx.app, 'siswa@ecc.id', 'PasswordBaru123')).res.status).toBe(200);
  });

  it('SA tidak bisa mengunci sistem: SA terakhir dan akun sendiri dilindungi', async () => {
    const del = (id: string) => request(ctx.app).delete(`/api/access/users/${id}`).set(bearer(sa));
    expect((await del(saId)).status).toBe(409); // akun sendiri
    expect((await request(ctx.app).patch(`/api/access/users/${saId}`).set(bearer(sa)).send({ status: 'inactive' })).status).toBe(409);
    expect((await request(ctx.app).put(`/api/access/users/${saId}/roles`).set(bearer(sa)).send({ roles: ['Admin'] })).status).toBe(409);
  });

  it('SA mengubah role dan menghapus (soft delete); email bisa dipakai lagi', async () => {
    expect((await request(ctx.app).put(`/api/access/users/${guruId}/roles`).set(bearer(sa)).send({ roles: ['Guru', 'Staff'] })).status).toBe(204);
    const row = (await ctx.db.query<{ roles: string[] }>(`SELECT array_agg(r.code ORDER BY r.id)::text[] AS roles FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1`, [guruId]))[0]!;
    expect(row.roles).toEqual(['Guru', 'Staff']);
    expect((await request(ctx.app).delete(`/api/access/users/${guruId}`).set(bearer(sa))).status).toBe(204);
    const again = { name: 'Guru Lagi', email: 'guru@ecc.id', password: PASSWORD, roles: ['Guru'] };
    expect((await request(ctx.app).post('/api/access/users').set(bearer(sa)).send(again)).status).toBe(201);
  });

  it('audit: SA melihat semua, Admin juga', async () => {
    const asSA = await request(ctx.app).get('/api/audit?pageSize=200').set(bearer(sa));
    const actions = asSA.body.items.map((l: { action: string }) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['user_create', 'user_update', 'user_roles_set', 'user_delete', 'login']));
    const asAdmin = await request(ctx.app).get('/api/audit?pageSize=200').set(bearer(admin));
    expect(asAdmin.status).toBe(200);
    expect(asAdmin.body.total).toBe(asSA.body.total);
    expect((await request(ctx.app).get('/api/audit?pageSize=200').set(bearer(guru))).status).toBe(401); // sesi Guru sudah dicabut
  });

  it('endpoint matriks tersedia untuk SA', async () => {
    const res = await request(ctx.app).get('/api/access/matrix').set(bearer(sa));
    expect(res.body.roles).toContain('Principal');
    expect(res.body.matrix.siswa.Publik).toBe('C');
  });
});
