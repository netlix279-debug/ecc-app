import { batasLahir, checkTglLahir, hariWib } from '@ecc/shared';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { topikDari } from '../src/core/realtime';
import { PASSWORD, addUser, bearer, loginAs, setup } from './helpers';

type Ctx = Awaited<ReturnType<typeof setup>>;
let ctx: Ctx;
const tok: Record<string, string> = {}, id: Record<string, string> = {};
let bimbel: number, level: string, siswaId: string;
const geser = (iso: string, hari: number) => new Date(Date.parse(iso) + hari * 864e5).toISOString().slice(0, 10);
const wali = { wali_nama: 'Ibu Wali', wali_hp: '081200000001', wali_hubungan: 'Orang tua' };
let n = 0;
const daftar = (tgl_lahir: string, extra: object = {}) => request(ctx.app).post('/api/public/registrasi').send({
  nama: `Murid ${'abcdefghijklmnopqrst'[n]}`, alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir, email: `baru${n++}@x.id`, password: PASSWORD, setuju: true, metode: 'transfer', hp: '081200000000', ...wali, programs: [{ program_id: bimbel, level_id: level }], ...extra });

beforeAll(async () => {
  ctx = await setup();
  for (const [k, r] of [['sa', 'SA'], ['admin', 'Admin'], ['staff', 'Staff'], ['guru', 'Guru'], ['siswa', 'Siswa']] as const) {
    id[k] = await addUser(ctx.db, { email: `${k}@x.id`, roles: [r] });
    tok[k] = (await loginAs(ctx.app, `${k}@x.id`)).token;
  }
  bimbel = (await ctx.db.query(`SELECT id FROM programs WHERE code = 'bimbel'`))[0].id;
  level = (await ctx.db.query(`SELECT id FROM levels WHERE nama = 'SD Kelas 1'`))[0].id;
  siswaId = (await ctx.db.query(`INSERT INTO siswa (no_induk, user_id, nama, tgl_lahir, email) VALUES ('ECC-1',$1,'Murid','2000-01-01','siswa@x.id') RETURNING id`, [id.siswa]))[0].id;
});

describe('tanggal lahir 2 sampai 60 tahun', () => {
  const { min, max } = batasLahir();
  it('batas dihitung per tanggal, termasuk 29 Februari dan pergantian hari WIB', () => {
    expect(batasLahir('2026-12-23')).toEqual({ min: '1966-12-23', max: '2024-12-23' });
    expect(batasLahir('2028-02-29')).toEqual({ min: '1968-02-29', max: '2026-02-28' });
    expect(hariWib(new Date('2026-12-22T17:30:00Z'))).toBe('2026-12-23');
    for (const x of ['', '2020-02-31', '2020-13-01', 'abc', '20-01-01']) expect(checkTglLahir(x)).toBe('Tanggal lahir tidak valid');
    expect(checkTglLahir('2027-01-01', '2026-12-23')).toMatch(/masa depan/);
  });
  it('pendaftaran: tepat di batas diterima, lewat satu hari ditolak', async () => {
    await daftar(max).expect(201);
    await daftar(min).expect(201);
    for (const [t, p] of [[geser(max, 1), /minimal 2 tahun/], [geser(min, -1), /maksimal 60 tahun/], [geser(hariWib(), 1), /masa depan/], ['2020-02-31', /tidak valid/]] as const) {
      const r = await daftar(t).expect(400);
      expect(r.body.error.details.tgl_lahir[0]).toMatch(p);
    }
  });
  it('kelas dan sekolah wajib saat mendaftar; Lainnya tidak memerlukan nama sekolah', async () => {
    expect((await daftar('2000-01-01', { kelas_sekolah: '' }).expect(400)).body.error.details).toHaveProperty('kelas_sekolah');
    expect((await daftar('2000-01-01', { kelas_sekolah: 'Kelas 8' }).expect(400)).body.error.details).toHaveProperty('sekolah');
    await daftar('2000-01-01', { kelas_sekolah: 'Kelas 8', sekolah: 'SMP Negeri 1' }).expect(201);
    await daftar('2000-01-01').expect(201);
  });
  it('staf dan siswa tidak bisa mengubah ke luar batas; data lama di luar batas tidak menghalangi isian lain', async () => {
    await request(ctx.app).patch(`/api/siswa/${siswaId}`).set(bearer(tok.sa!)).send({ tgl_lahir: geser(min, -1) }).expect(400);
    await request(ctx.app).post('/api/siswa-perubahan').set(bearer(tok.siswa!)).send({ tgl_lahir: geser(max, 1), ...wali }).expect(400);
    await ctx.db.query(`UPDATE siswa SET tgl_lahir = '1950-01-01' WHERE id = $1`, [siswaId]);
    await request(ctx.app).patch(`/api/siswa/${siswaId}`).set(bearer(tok.sa!)).send({ hp: '081299999999' }).expect(204);
    const { body } = await request(ctx.app).post('/api/siswa-perubahan').set(bearer(tok.siswa!)).send({ sekolah: 'Umum' }).expect(201);
    await request(ctx.app).post(`/api/siswa-perubahan/${body.id}/decide`).set(bearer(tok.sa!)).send({ decision: 'approve' }).expect(204);
  });
});

it('level tersusun SD, SMP, SMA di daftar yang dipakai semua dropdown portal', async () => {
  const { body } = await request(ctx.app).get('/api/master/level?pageSize=500').set(bearer(tok.sa!)).expect(200);
  const nama = body.items.filter((x: any) => x.program_id === bimbel && /^S/.test(x.nama)).map((x: any) => x.nama);
  expect(nama).toEqual([...[1, 2, 3, 4, 5, 6].map((i) => `SD Kelas ${i}`), ...['SMP', 'SMA'].flatMap((j) => [1, 2, 3].map((i) => `${j} Kelas ${i}`))]);
});

describe('peran akun siswa', () => {
  const ubah = (oleh: string, target: string, roles: string[]) => request(ctx.app).put(`/api/access/users/${id[target]}/roles`).set(bearer(tok[oleh]!)).send({ roles });
  const peran = async (k: string) => (await ctx.db.query(`SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1`, [id[k]])).map((x) => x.code);
  it('siswa tidak bisa menaikkan perannya lewat permintaan langsung', async () => {
    await ubah('siswa', 'siswa', ['SA']).expect(403);
    await request(ctx.app).patch('/api/auth/me').set(bearer(tok.siswa!)).send({ name: 'Murid', roles: ['SA'] }).expect(403);
    await request(ctx.app).post('/api/siswa-perubahan').set(bearer(tok.siswa!)).send({ sekolah: 'X', roles: ['SA'] }).expect(400);
    await request(ctx.app).post('/api/access/users').set(bearer(tok.siswa!)).send({ name: 'Penyusup', email: 'p@x.id', password: PASSWORD, roles: ['SA'] }).expect(403);
    await daftar('2000-01-01', { roles: ['SA'], role: 'SA' });
    expect(await peran('siswa')).toEqual(['Siswa']);
  });
  it('SA pun tidak bisa mengganti atau menambah peran akun siswa', async () => {
    for (const r of [['Guru'], ['Siswa', 'Admin'], ['SA']]) await ubah('sa', 'siswa', r).expect(409);
    await ubah('admin', 'siswa', ['Guru']).expect(409);
    expect(await peran('siswa')).toEqual(['Siswa']);
  });
  it('akun lain tidak bisa menjadi Siswa, tetapi peran staf tetap bisa diubah', async () => {
    await ubah('sa', 'staff', ['Siswa']).expect(409);
    await ubah('sa', 'staff', ['Staff', 'Siswa']).expect(409);
    await ubah('sa', 'staff', ['Staff', 'Guru']).expect(204);
    await request(ctx.app).post('/api/access/users').set(bearer(tok.sa!)).send({ name: 'Campuran', email: 'c@x.id', password: PASSWORD, roles: ['Siswa', 'Guru'] }).expect(400);
  });
  it('akun siswa yang terlanjur berubah peran hanya bisa dikembalikan ke Siswa', async () => {
    await ctx.db.query(`UPDATE user_roles SET role_id = (SELECT id FROM roles WHERE code = 'Guru') WHERE user_id = $1`, [id.siswa]);
    const { body } = await request(ctx.app).get('/api/access/users?q=siswa@x.id').set(bearer(tok.sa!));
    expect(body.items[0]).toMatchObject({ siswa: true, roles: ['Guru'] });
    await ubah('sa', 'siswa', ['Staff']).expect(409);
    await ubah('sa', 'siswa', ['Siswa']).expect(204);
    expect(await peran('siswa')).toEqual(['Siswa']);
  });
});

describe('kabar langsung', () => {
  const kabar = (k: string, sejak?: string, app = ctx.app) => request(app).get(`/api/realtime${sejak ? `?sejak=${sejak}` : ''}`).set(bearer(tok[k]!));
  const jeda = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  it('wajib login; permintaan pertama langsung dijawab dengan kursor', async () => {
    await request(ctx.app).get('/api/realtime').expect(401);
    const { body } = await kabar('admin').expect(200);
    expect(body).toMatchObject({ topik: [], lain: false });
  });
  it('permintaan yang menunggu dijawab saat ada pendaftaran baru; siswa tidak diberi tahu', async () => {
    const app = createApp({ db: ctx.db, tahanMs: 700 });
    const a = (await kabar('admin', undefined, app)).body.kursor, s = (await kabar('siswa', undefined, app)).body.kursor;
    const admin = kabar('admin', a, app).then((r) => r.body), siswa = kabar('siswa', s, app).then((r) => r.body);
    await jeda(100);
    await request(app).post('/api/public/registrasi').send({ nama: 'Murid Kabar', alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email: 'kabar@x.id', password: PASSWORD, setuju: true, metode: 'transfer', hp: '081200000000', programs: [{ program_id: bimbel, level_id: level }] }).expect(201);
    expect(await admin).toMatchObject({ topik: ['registrasi'], lain: true });
    expect(await siswa).toMatchObject({ topik: [] });
  });
  it('perubahan di sela dua permintaan tidak hilang; permintaan gagal dan perubahan sendiri dibedakan', async () => {
    const a = (await kabar('sa')).body.kursor;
    await request(ctx.app).post('/api/master/ruang').set(bearer(tok.siswa!)).send({ kode: 'X' }).expect(403);
    await request(ctx.app).post('/api/master/ruang').set(bearer(tok.sa!)).send({ kode: 'R1' }).expect(201);
    const { body } = await kabar('sa', a);
    expect(body).toMatchObject({ topik: ['master'], lain: false });
    expect((await kabar('admin', a)).body.lain).toBe(true);
  });
  it('kursor lama, asal, atau dari server sebelumnya: muat ulang semuanya', async () => {
    for (const k of ['lama.3', 'x', '%00.1']) expect((await kabar('admin', k)).body.topik).toEqual(['semua']);
  });
  it('siswa hanya dikabari bila datanya sendiri yang berubah; staf tetap dikabari', async () => {
    const lain = await addUser(ctx.db, { email: 'lain@x.id', roles: ['Siswa'] });
    tok.lain = (await loginAs(ctx.app, 'lain@x.id')).token;
    await ctx.db.query(`INSERT INTO siswa (no_induk, user_id, nama, tgl_lahir, email) VALUES ('ECC-LAIN',$1,'Murid Lain','2000-01-01','lain@x.id')`, [lain]);
    const app = createApp({ db: ctx.db, tahanMs: 300 });
    const kursor = async () => (await kabar('sa', undefined, app)).body.kursor as string;
    const topik = async (k: string, sejak: string) => (await kabar(k, sejak, app)).body;

    let k = await kursor();
    await request(app).patch(`/api/siswa/${siswaId}`).set(bearer(tok.sa!)).send({ hp: '081299999998' }).expect(204);
    expect(await topik('siswa', k)).toMatchObject({ topik: ['siswa'], lain: true, luas: false });
    expect((await topik('lain', k)).topik).toEqual([]);
    expect((await topik('admin', k)).topik).toEqual(['siswa']);

    // pengajuan siswa sampai ke dirinya sendiri dan ke staf, begitu juga keputusannya
    k = await kursor();
    const { body } = await request(app).post('/api/siswa-perubahan').set(bearer(tok.siswa!)).send({ sekolah: 'Homeschooling' }).expect(201);
    expect((await topik('lain', k)).topik).toEqual([]);
    expect(await topik('siswa', k)).toMatchObject({ topik: ['siswa-perubahan'], lain: false });
    k = await kursor();
    await request(app).post(`/api/siswa-perubahan/${body.id}/decide`).set(bearer(tok.sa!)).send({ decision: 'approve' }).expect(204);
    expect(await topik('siswa', k)).toMatchObject({ topik: ['siswa-perubahan'], lain: true });
    expect((await topik('lain', k)).topik).toEqual([]);
  });
  it('tagihan satu siswa hanya untuk siswa itu, tagihan massal untuk semua siswa dengan jeda', async () => {
    const app = createApp({ db: ctx.db, tahanMs: 300 });
    const kursor = async () => (await kabar('sa', undefined, app)).body.kursor as string;
    let k = await kursor();
    await request(app).post('/api/keuangan/tagihan').set(bearer(tok.sa!)).send({ siswa_id: siswaId, jenis: 'lainnya', keterangan: 'Kaos kelas', jumlah: 50000 }).expect(201);
    expect((await kabar('siswa', k, app)).body.topik).toEqual(['keuangan']);
    expect((await kabar('lain', k, app)).body.topik).toEqual([]);
    expect((await kabar('guru', k, app)).body.topik).toEqual([]);
    expect((await kabar('staff', k, app)).body.topik).toEqual(['keuangan']);
    k = await kursor();
    await request(app).post('/api/keuangan/tagihan/generate-bulanan').set(bearer(tok.sa!)).send({ periode: hariWib().slice(0, 7) }).expect(200);
    for (const x of ['siswa', 'lain']) expect((await kabar(x, k, app)).body).toMatchObject({ topik: ['keuangan'], luas: true });
  });
  it('yang tidak perlu dikabarkan', () => {
    for (const p of ['/api/auth/login', '/api/auth/refresh', '/api/public/registrasi/status', '/api/pesan/preview', '/api/pesan/inbox/1/baca', '/api/akademik/nilai', '/lain']) expect(topikDari(p)).toBeNull();
    expect(topikDari('/api/akademik/absensi')).toBe('absensi'); // memperbarui hitungan absensi belum disimpan
    expect(topikDari('/api/auth/forgot')).toBe('access');
    expect(topikDari('/api/akademik/ujian/1/peserta')).toBe('ujian');
  });
});

describe('halaman masuk setelah reset password', () => {
  const reset = async (target: string) => (await request(ctx.app).post(`/api/access/users/${id[target]}/reset-link`).set(bearer(tok.sa!)).expect(201)).body.token as string;
  const pakai = (token: string, asal?: string) => { const r = request(ctx.app).post('/api/auth/reset'); if (asal) r.set('Origin', asal); return r.send({ token, password: 'PasswordBaru1' }); };
  it('siswa mendapat alamat halaman masuk web, staf tidak', async () => {
    expect((await pakai(await reset('siswa'), 'http://localhost:5173').expect(200)).body).toEqual({ portal: false, masuk: 'http://localhost:5174/masuk' });
    expect((await pakai(await reset('guru'), 'http://localhost:5173').expect(200)).body).toEqual({ portal: true });
    expect((await pakai(await reset('siswa')).expect(200)).body).toEqual({ portal: false });
    expect((await pakai(await reset('siswa'), 'https://asing.example').expect(200)).body).toEqual({ portal: false });
  });
});
