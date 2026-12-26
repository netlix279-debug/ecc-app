import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app'];
let db: Awaited<ReturnType<typeof setup>>['db'];
let adminTok = '';
let prog = 0, lv = '';

const base = (extra: object = {}) => ({
  nama: 'Budi Santoso', alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email: 'budi@x.id', hp: '081234567890', password: PASSWORD, setuju: true, metode: 'transfer',
  programs: [{ program_id: prog, level_id: lv }], ...extra,
});

beforeAll(async () => {
  ({ app, db } = await setup());
  await addUser(db, { email: 'admin@x.id', roles: ['Admin'] });
  adminTok = (await loginAs(app, 'admin@x.id')).token;
  const info = (await request(app).get('/api/public/info')).body;
  prog = info.programs[0].id; lv = info.levels.find((l: any) => l.nama === 'Beginner').id;
});

describe('validasi field', () => {
  it('nama tidak boleh angka / terlalu pendek; HP tidak boleh huruf / terlalu pendek', async () => {
    const n = await request(app).post('/api/public/registrasi').send(base({ nama: 'Budi 123' })).expect(400);
    expect(n.body.error.details.nama[0]).toMatch(/angka/);
    const s = await request(app).post('/api/public/registrasi').send(base({ nama: 'Bu' })).expect(400);
    expect(s.body.error.details.nama[0]).toMatch(/Minimal 3/);
    const h = await request(app).post('/api/public/registrasi').send(base({ hp: '08abc12345' })).expect(400);
    expect(h.body.error.details.hp[0]).toMatch(/hanya boleh berisi angka/);
    const p = await request(app).post('/api/public/registrasi').send(base({ hp: '0812' })).expect(400);
    expect(p.body.error.details.hp[0]).toMatch(/minimal 9/);
    const e = await request(app).post('/api/public/registrasi').send(base({ email: 'budi@x' })).expect(400);
    expect(e.body.error.details.email).toBeTruthy();
  });

  it('master guru: nama angka dan HP huruf ditolak', async () => {
    const r = await request(app).post('/api/master/guru').set(bearer(adminTok)).send({ nama: 'Guru 99', email: 'g@x.id', hp: 'abcdefghij' }).expect(400);
    expect(r.body.error.details.nama[0]).toMatch(/angka/);
    expect(r.body.error.details.hp[0]).toMatch(/angka/);
  });

  it('HP disimpan tanpa spasi/tanda hubung', async () => {
    await request(app).post('/api/public/registrasi').send(base({ hp: '0812-3456 7890' })).expect(201);
    const [row] = await db.query<{ hp: string }>(`SELECT hp FROM registrasi WHERE email = 'budi@x.id'`);
    expect(row!.hp).toBe('081234567890');
  });
});

describe('login pendaftar yang belum disetujui', () => {
  it('pesan khusus hanya bila password cocok; selain itu pesan generik', async () => {
    const ok = await request(app).post('/api/auth/login').send({ email: 'budi@x.id', password: PASSWORD }).expect(403);
    expect(ok.body.error.code).toBe('REGISTRATION_PENDING');
    expect(ok.body.error.message).toMatch(/setelah admin menyetujui/);
    const salah = await request(app).post('/api/auth/login').send({ email: 'budi@x.id', password: 'salahsalah1' }).expect(401);
    expect(salah.body.error.message).toBe('Email atau password salah.');
    const asing = await request(app).post('/api/auth/login').send({ email: 'tidakada@x.id', password: PASSWORD }).expect(401);
    expect(asing.body.error.message).toBe('Email atau password salah.');
  });
});
