import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { todayJakarta } from '../src/modules/keuangan/service';
import { addUser, bearer, loginAs, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app']; let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {};
const buku: Record<string, string> = {};
let siswa = '', nonaktif = '';
const api = (m: 'get' | 'post', url: string, who: string, body?: object) => { const r = (request(app) as any)[m](`/api/keuangan${url}`).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const stok = async (k: string) => (await db.query<{ stok: number }>('SELECT stok FROM buku WHERE id = $1', [buku[k]]))[0]!.stok;
const jumlahTagihan = async () => (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM tagihan'))[0]!.n;
const jual = (items: object[], bayar?: object, who = 'front') => api('post', '/tagihan', who, { jenis: 'buku', siswa_id: siswa, items, bayar });
const lain = (x: object = {}, who = 'front') => api('post', '/tagihan', who, { jenis: 'lainnya', siswa_id: siswa, keterangan: 'Seragam', jumlah: 150000, ...x });

beforeAll(async () => {
  ({ app, db } = await setup());
  for (const [k, r] of Object.entries({ admin: 'Admin', front: 'FrontOffice', principal: 'Principal', guru: 'Guru', murid: 'Siswa' })) { await addUser(db, { email: `${k}@x.id`, roles: [r] as any }); t[k] = (await loginAs(app, `${k}@x.id`)).token; }
  const s = async (induk: string, email: string, status: string) => (await db.query<{ id: string }>(
    `INSERT INTO siswa (no_induk, nama, tgl_lahir, email, status, user_id) VALUES ($1,'Murid Buku','2010-01-01',$2,$3,(SELECT id FROM users WHERE email = $2)) RETURNING id`, [induk, email, status]))[0]!.id;
  siswa = await s('B-1', 'murid@x.id', 'active'); nonaktif = await s('B-2', 'off@x.id', 'inactive');
  const [lv] = await db.query<{ id: string; program_id: number }>(`SELECT id, program_id FROM levels WHERE nama = 'Beginner' LIMIT 1`);
  await db.query('INSERT INTO enrollment (siswa_id, program_id, level_id) VALUES ($1,$2,$3)', [siswa, lv!.program_id, lv!.id]);
  for (const [k, harga, n, level, st] of [['a', 80000, 5, lv!.id, 'approved'], ['b', 50000, 1, lv!.id, 'approved'], ['c', 30000, 9, null, 'approved'], ['draf', 1000, 9, null, 'pending']] as const)
    buku[k] = (await db.query<{ id: string }>(`INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, status, program_id, level_id) VALUES ($1,'X',$2,1,$3,$4,$5,$6) RETURNING id`, [`Buku ${k}`, harga, n, st, level ? lv!.program_id : null, level]))[0]!.id;
});

describe('jual buku', () => {
  it('buku level siswa tampil per program, buku lain terpisah, yang belum disetujui tidak tampil', async () => {
    const d = (await api('get', `/siswa/${siswa}/buku`, 'front').expect(200)).body;
    expect(d.program).toHaveLength(1);
    expect(d.program[0]).toMatchObject({ level: 'Beginner', buku: [{ judul: 'Buku a', harga: 80000, stok: 5, dibeli: false }, { judul: 'Buku b' }] });
    expect(d.lain.map((b: any) => b.judul)).toEqual(['Buku c']);
    for (const w of ['guru', 'murid', 'principal']) await api('get', `/siswa/${siswa}/buku`, w).expect(403);
  });
  it('tagihan, pembayaran lunas, kwitansi, dan stok dalam satu langkah', async () => {
    const r = await jual([{ buku_id: buku.a, qty: 2 }, { buku_id: buku.c, qty: 1 }], { metode: 'qris', total: 190000 }).expect(201);
    expect(r.body.ids).toHaveLength(2);
    expect(r.body.kwitansi.map((k: any) => [k.jumlah, k.metode, k.sisa_setelah, k.tanggal]).sort()).toEqual([[160000, 'qris', 0, todayJakarta()], [30000, 'qris', 0, todayJakarta()]]);
    expect([await stok('a'), await stok('c')]).toEqual([3, 8]);
    expect((await api('get', `/tagihan/${r.body.id}`, 'front')).body.status).toBe('lunas');
    expect((await api('get', `/siswa/${siswa}/buku`, 'front')).body.program[0].buku[0].dibeli).toBe(true);
  });
  it('tanpa bayar menjadi tagihan biasa; bentuk lama satu buku tetap diterima', async () => {
    const r = await jual([{ buku_id: buku.c, qty: 1 }]).expect(201);
    expect(r.body.kwitansi).toEqual([]);
    expect((await api('get', `/tagihan/${r.body.id}`, 'front')).body.status).toBe('belum_bayar');
    await api('post', '/tagihan', 'front', { jenis: 'buku', siswa_id: siswa, buku_id: buku.c, qty: 1 }).expect(201);
  });
  it('gagal sebagian berarti tidak ada yang tersimpan: stok kurang, total berbeda, metode kosong, tanggal besok', async () => {
    const n = await jumlahTagihan(), a = await stok('a');
    const kurang = await jual([{ buku_id: buku.a, qty: 1 }, { buku_id: buku.b, qty: 2 }], { metode: 'tunai', total: 180000 }).expect(409);
    expect(kurang.body.error.message).toContain('Buku b');
    await jual([{ buku_id: buku.a, qty: 1 }], { metode: 'tunai', total: 70000 }).expect(409);
    await jual([{ buku_id: buku.a, qty: 1 }], { total: 80000 }).expect(400);
    await jual([{ buku_id: buku.a, qty: 1 }], { metode: 'tunai', total: 80000, tanggal: '2099-01-01' }).expect(400);
    await jual([]).expect(400);
    await jual([{ buku_id: buku.a, qty: 0 }]).expect(400);
    await jual([{ buku_id: buku.a, qty: 1 }, { buku_id: buku.a, qty: 1 }]).expect(400);
    await jual([{ buku_id: buku.draf, qty: 1 }]).expect(400);
    for (const w of ['guru', 'murid', 'principal']) await jual([{ buku_id: buku.a, qty: 1 }], undefined, w).expect(403);
    expect([await jumlahTagihan(), await stok('a')]).toEqual([n, a]);
  });
});

describe('tagihan lain-lain', () => {
  it('langsung lunas atau ditagih, muncul di saringan, kartu siswa, dan dashboard', async () => {
    const r = await lain({ bayar: { metode: 'tunai', total: 150000 } }).expect(201);
    expect(r.body.kwitansi[0]).toMatchObject({ deskripsi: 'Seragam', jumlah: 150000 });
    const b = await lain({ keterangan: 'Sertifikat', jumlah: 25000, jatuh_tempo: '2099-01-05' }).expect(201);
    expect((await api('get', `/tagihan/${b.body.id}`, 'front')).body).toMatchObject({ jatuh_tempo: '2099-01-05', sisa: 25000 });
    expect((await api('get', `/tagihan?jenis=lainnya&siswa_id=${siswa}`, 'front')).body.total).toBe(2);
    expect((await api('get', '/kartu', 'murid')).body.lainnya.map((x: any) => x.deskripsi)).toContain('Seragam');
    const d = (await request(app).get('/api/dashboard/keuangan').set(bearer(t.admin!)).expect(200)).body;
    expect(JSON.stringify(d)).toContain('"lainnya":175000');
    expect(JSON.stringify(d)).toContain('"lainnya":150000');
  });
  it('ditolak: tanpa siswa, siswa nonaktif, tanpa keterangan, nominal 0, jatuh tempo sebelum daftar atau tidak valid', async () => {
    const n = await jumlahTagihan();
    await lain({ siswa_id: undefined }).expect(400);
    await lain({ siswa_id: nonaktif }).expect(400);
    await lain({ keterangan: '  ' }).expect(400);
    await lain({ jumlah: 0 }).expect(400);
    await lain({ jumlah: -5 }).expect(400);
    await lain({ jatuh_tempo: '2001-01-01' }).expect(400);
    await lain({ jatuh_tempo: '2027-02-30' }).expect(400);
    await lain({}, 'murid').expect(403);
    expect(await jumlahTagihan()).toBe(n);
  });
});
