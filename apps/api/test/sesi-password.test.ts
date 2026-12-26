import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app'];
let db: Awaited<ReturnType<typeof setup>>['db'];
const cookieOf = (res: { headers: Record<string, any> }, nama: string) => (res.headers['set-cookie'] as string[]).find((c) => c.startsWith(`${nama}=`))!.split(';')[0]!;
const me = (token: string) => request(app).get('/api/auth/me').set(bearer(token));

beforeAll(async () => {
  ({ app, db } = await setup());
  await addUser(db, { email: 'sa@x.id', roles: ['SA'] });
  await addUser(db, { email: 'staf@x.id', roles: ['Staff'] });
});

describe('sesi', () => {
  it('keluar langsung mengakhiri access token sesi itu saja', async () => {
    const a = await loginAs(app, 'staf@x.id');
    const b = await loginAs(app, 'staf@x.id');
    await request(app).post('/api/auth/logout').set('Cookie', a.cookie!).expect(204);
    await me(a.token).expect(401);
    await me(b.token).expect(200);
  });
  it('token sebelum dan sesudah pembaruan sesi berlaku; pemakaian ulang cookie lama mengakhiri keduanya', async () => {
    const a = await loginAs(app, 'staf@x.id');
    const r = await request(app).post('/api/auth/refresh').set('Cookie', a.cookie!).expect(200);
    await me(a.token).expect(200);
    await me(r.body.accessToken).expect(200);
    await db.query("UPDATE refresh_tokens SET revoked_at = revoked_at - interval '31 seconds' WHERE revoked_at IS NOT NULL");
    await request(app).post('/api/auth/refresh').set('Cookie', a.cookie!).expect(401);
    await me(r.body.accessToken).expect(401);
  });
});

describe('password', () => {
  it('hash dengan tingkat pengacakan lama diganti saat pemiliknya berhasil masuk, bukan saat password salah', async () => {
    await addUser(db, { email: 'lama@x.id', roles: ['Staff'] });
    const lama = await bcrypt.hash(PASSWORD, env.BCRYPT_COST + 1);
    await db.query(`UPDATE users SET password_hash = $1 WHERE email = 'lama@x.id'`, [lama]);
    const hash = async () => (await db.query<{ password_hash: string }>(`SELECT password_hash FROM users WHERE email = 'lama@x.id'`))[0]!.password_hash;
    await request(app).post('/api/auth/login').send({ email: 'lama@x.id', password: 'salah-sekali' }).expect(401);
    expect(await hash()).toBe(lama);
    await loginAs(app, 'lama@x.id');
    const baru = await hash();
    expect(bcrypt.getRounds(baru)).toBe(env.BCRYPT_COST);
    await loginAs(app, 'lama@x.id');
    expect(await hash()).toBe(baru);
  });
  it('password buatan orang lain wajib diganti; hanya /auth yang terbuka sampai diganti', async () => {
    const sa = (await loginAs(app, 'sa@x.id')).token;
    const buat = (email: string, password: string, roles = ['Staff']) => request(app).post('/api/access/users').set(bearer(sa)).send({ name: 'Staf Baru', email, password, roles });
    expect((await buat('baru@x.id', 'pendek-123').expect(400)).body.error.details.password[0]).toMatch('Minimal 12');
    expect((await buat('baru@x.id', 'Password123!').expect(400)).body.error.details.password[0]).toMatch('mudah ditebak');
    await buat('baru@x.id', PASSWORD).expect(201);
    const { res, token } = await loginAs(app, 'baru@x.id');
    expect(res.body.user.ganti_password).toBe(true);
    await me(token).expect(200);
    expect((await request(app).get('/api/siswa').set(bearer(token)).expect(403)).body.error.code).toBe('GANTI_PASSWORD');
    const ganti = (next: string) => request(app).post('/api/auth/password').set(bearer(token)).send({ current: PASSWORD, next });
    await ganti(PASSWORD).expect(400);
    await ganti('kopi-pagi').expect(400);
    const ok = await ganti('kopi-pagi-hujan').expect(200);
    expect(ok.body.user.ganti_password).toBe(false);
    await request(app).get('/api/siswa').set(bearer(ok.body.accessToken)).expect(200);
    await me(token).expect(401);
  });
});

describe('batas percobaan login', () => {
  const semula = { max: env.LOGIN_RATE_LIMIT_MAX, proxy: env.TRUST_PROXY };
  const buatApp = () => {
    env.LOGIN_RATE_LIMIT_MAX = 3; env.TRUST_PROXY = 1;
    const x = createApp({ db });
    env.LOGIN_RATE_LIMIT_MAX = semula.max; env.TRUST_PROXY = semula.proxy;
    return (email: string, password: string, ip: string, cookie = '') => request(x).post('/api/auth/login').set('X-Forwarded-For', `${ip}, 10.0.0.1`).set('Cookie', cookie).send({ email, password });
  };
  it('berganti alamat IP tidak menambah jatah; perangkat yang pernah masuk tidak ikut terkunci', async () => {
    const masuk = buatApp();
    const kenal = cookieOf(await masuk('staf@x.id', PASSWORD, '1.1.1.1').expect(200), 'ecc_perangkat');
    for (let i = 0; i < 3; i++) await masuk('staf@x.id', 'salah-sekali', `2.2.2.${i}`).expect(401);
    await masuk('STAF@x.id', PASSWORD, '2.2.2.9').expect(429);
    await masuk('sa@x.id', PASSWORD, '2.2.2.1').expect(200); // akun lain tidak terpengaruh
    await masuk('staf@x.id', PASSWORD, '1.1.1.1', kenal).expect(200);
    // tanda perangkat hanya berlaku untuk akun yang pernah dibuka di situ, tidak bisa dipalsukan, dan jatahnya tetap terbatas
    await masuk('staf@x.id', PASSWORD, '1.1.1.1', `${kenal}x`).expect(429);
    for (let i = 0; i < 3; i++) await masuk('staf@x.id', 'salah-sekali', '1.1.1.1', kenal).expect(401);
    await masuk('staf@x.id', PASSWORD, '1.1.1.1', kenal).expect(429);
  });
  it('tanda perangkat bukan token akses', async () => {
    const nilai = cookieOf((await loginAs(app, 'sa@x.id')).res, 'ecc_perangkat').split('=')[1]!;
    await me(nilai).expect(401);
  });
});
