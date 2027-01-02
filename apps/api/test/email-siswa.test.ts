import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '@ecc/shared';
import { addUser, bearer, loginAs, setup } from './helpers';

/** Email siswa boleh kosong (otomatis dari nomor induk) atau sama dengan siswa lain; email untuk masuk tetap unik. Buku gratis boleh diberikan Front Office. */
let ctx: Awaited<ReturnType<typeof setup>>;
const t: Record<string, string> = {};
let prog = 0, lv = '', buku = '';
const PW = 'rahasiaKu123';
const one = async (sql: string, a: unknown[] = []) => (await ctx.db.query<any>(sql, a))[0];
const api = (m: 'get' | 'post' | 'patch', url: string, who?: string, body?: object) => { let r = (request(ctx.app) as any)[m]('/api' + url); if (who) r = r.set(bearer(t[who]!)); return body ? r.send(body) : r; };
const isi = (x: object = {}) => ({ nama: 'Ana Satu', tgl_lahir: '2000-01-01', hp: '081234567890', alamat: 'Jl. Mawar 10', kelas_sekolah: 'Lainnya', programs: [{ program_id: prog, level_id: lv }], metode: 'tunai', jadwal: [{ program_id: prog, jadwal_ids: [] }], password: PW, ...x });
const daftar = (x: object = {}, who = 'front') => api('post', '/registrasi', who, isi({ dibayar: 1_000_00, ...x }));
const masuk = (email: string, password = PW) => api('post', '/auth/login', undefined, { email, password });

beforeAll(async () => {
  ctx = await setup();
  prog = (await one(`SELECT id FROM programs WHERE code = 'bimbel'`)).id;
  lv = (await one(`INSERT INTO levels (program_id, nama, urutan, status) VALUES ($1,'Level E',900,'approved') RETURNING id`, [prog])).id;
  await ctx.db.query(`INSERT INTO tarif (program_id, level_id, tipe, harga) VALUES ($1,$2,'bulanan',200000)`, [prog, lv]);
  await ctx.db.query(`INSERT INTO settings (key, value) VALUES ('biaya_registrasi','95000') ON CONFLICT (key) DO UPDATE SET value = '95000'`);
  buku = (await one(`INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, status, program_id, level_id) VALUES ('Buku E','Uji',50000,30000,20,'approved',$1,$2) RETURNING id`, [prog, lv])).id;
  for (const [k, r] of Object.entries({ admin: 'Admin', front: 'FrontOffice', staff: 'Staff' } as Record<string, Role>)) { await addUser(ctx.db, { email: `${k}@x.id`, roles: [r], name: k }); t[k] = (await loginAs(ctx.app, `${k}@x.id`)).token; }
});

describe('email siswa', () => {
  it('kosong: memakai nomor induk @ecc.id dan bisa dipakai masuk; orang yang sama tidak terdaftar dua kali', async () => {
    const r = (await daftar({ nama: 'Tanpa Email', email: '' }).expect(201)).body;
    expect(r.email_masuk).toBe(`${r.no_induk.toLowerCase()}@ecc.id`);
    expect((await one('SELECT email FROM siswa WHERE id = $1', [r.siswa_id])).email).toBe(r.email_masuk);
    await masuk(r.email_masuk).expect(200);
    expect((await daftar({ nama: 'tanpa email' }).expect(409)).body.error.details.nama).toBeTruthy();
    const [a, b] = await Promise.all([daftar({ nama: 'Klik Ganda' }), daftar({ nama: 'Klik Ganda' })]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
  });
  it('sama dengan kakaknya: keduanya diterima, masing-masing masuk ke akunnya sendiri walau passwordnya sama', async () => {
    const a = (await daftar({ email: 'wali@x.id' }).expect(201)).body;
    const b = (await daftar({ nama: 'Budi Dua', email: 'WALI@x.id' }).expect(201)).body;
    expect([a.email_masuk, b.email_masuk]).toEqual(['wali@x.id', `${b.no_induk.toLowerCase()}@ecc.id`]);
    expect((await masuk('wali@x.id').expect(200)).body.user.name).toBe('Ana Satu');
    const l = (await masuk(b.email_masuk).expect(200)).body;
    expect(l.user.name).toBe('Budi Dua');
    await daftar({ email: 'wali@x.id' }).expect(409);
    const d = (await api('get', `/siswa/${b.siswa_id}`, 'front')).body.item;
    expect([d.email, d.email_masuk]).toEqual(['wali@x.id', b.email_masuk]);
  });
  it('tanpa password belum ada akun; email staf tidak diambil alih', async () => {
    expect((await daftar({ nama: 'Tanpa Akun', password: undefined }).expect(201)).body.email_masuk).toBeNull();
    const r = (await daftar({ nama: 'Pakai Staf', email: 'staff@x.id' }).expect(201)).body;
    expect(r.email_masuk).toMatch(/@ecc\.id$/);
    expect((await one(`SELECT name FROM users WHERE email = 'staff@x.id'`)).name).toBe('staff');
  });
  it('alamat otomatis yang sudah ada orangnya diberi akhiran', async () => {
    const n = Number((await one(`SELECT last_value::int AS n FROM siswa_no_seq`)).n) + 1;
    const dasar = `ecc${new Date().getFullYear()}${String(n).padStart(4, '0')}`;
    await addUser(ctx.db, { email: `${dasar}@ecc.id`, roles: ['Siswa'], name: 'Lain' });
    expect((await daftar({ nama: 'Kena Duluan' }).expect(201)).body.email_masuk).toBe(`${dasar}-2@ecc.id`);
  });
  it('Admin mengganti email: untuk masuk ikut berubah hanya bila belum dipakai akun lain', async () => {
    const r = (await daftar({ nama: 'Ganti Email' }).expect(201)).body, lihat = async () => { const d = (await api('get', `/siswa/${r.siswa_id}`, 'admin')).body.item; return [d.email, d.email_masuk]; };
    await api('patch', `/siswa/${r.siswa_id}`, 'admin', { email: 'wali@x.id' }).expect(204);
    expect(await lihat()).toEqual(['wali@x.id', r.email_masuk]);
    await api('patch', `/siswa/${r.siswa_id}`, 'admin', { email: 'baru@x.id' }).expect(204);
    expect(await lihat()).toEqual(['baru@x.id', 'baru@x.id']);
    await api('patch', `/siswa/${r.siswa_id}`, 'front', { email: 'lagi@x.id' }).expect(400);
  });
  it('web: email wajib dan boleh sama; email untuk masuk tampil di Cek status setelah disetujui', async () => {
    const { jadwal: _j, ...web } = isi({ nama: 'Cici Web', email: 'wali@x.id' });
    await api('post', '/public/registrasi', undefined, { ...web, email: undefined }).expect(400);
    const { kode } = (await api('post', '/public/registrasi', undefined, web).expect(201)).body;
    await api('post', '/public/registrasi', undefined, web).expect(409);
    const cek = async () => (await api('post', '/public/registrasi/status', undefined, { kode, email: 'wali@x.id' }).expect(200)).body;
    expect(await cek()).not.toHaveProperty('email_masuk');
    const { id } = await one('SELECT id FROM registrasi WHERE kode = $1', [kode]);
    await api('post', `/registrasi/${id}/decide`, 'front', { decision: 'approve', dibayar: 95000, jadwal: [{ program_id: prog, jadwal_ids: [] }] }).expect(204);
    const e = (await cek()).email_masuk;
    expect(e).toMatch(/^ecc\d+@ecc\.id$/);
    expect((await masuk(e).expect(200)).body.user.name).toBe('Cici Web');
  });
});

describe('buku gratis oleh Front Office', () => {
  const gratis = () => ({ buku: [{ buku_id: buku, pilihan: 'gratis' }], buku_alasan: 'Hadiah' });
  it('boleh dengan alasan; Staff tidak; pembebasan biaya registrasi tetap bukan haknya', async () => {
    await daftar({ nama: 'Gratis Satu', ...gratis(), buku_alasan: undefined }).expect(400);
    await daftar({ nama: 'Gratis Satu', ...gratis(), dibayar: undefined }, 'staff').expect(403);
    await daftar({ nama: 'Gratis Satu', waive: true }).expect(403);
    const r = (await daftar({ nama: 'Gratis Satu', ...gratis() }).expect(201)).body;
    expect(await one(`SELECT jumlah::int AS j, diskon_alasan AS a FROM tagihan WHERE siswa_id = $1 AND jenis = 'buku'`, [r.siswa_id])).toEqual({ j: 0, a: 'Hadiah' });
  });
});
