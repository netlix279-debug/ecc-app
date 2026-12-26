import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultPeriode } from '../src/modules/keuangan/service';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app']; let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {}; const bk: Record<string, string> = {};
let prog = 0, lvBeg = '', lvDasar = '', lvPlace = '';
const png = { nama: 'b.png', tipe: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64') };
const api = (m: 'get' | 'post' | 'put' | 'patch', url: string, who: string, body?: object) => { const r = (request(app) as any)[m](url).set(bearer(t[who]!)); return body ? r.send(body) : r; };

let nomor = 0;
async function daftar(level: string, extra: object = {}) {
  const n = ++nomor;
  const r = await request(app).post('/api/public/registrasi').send({
    nama: `Murid ${'abcdefghij'[n % 10]}${'klmnopqrst'[Math.floor(n / 10) % 10]}`, alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email: `b${n}@x.id`, password: PASSWORD, setuju: true, metode: 'transfer', hp: '081200000000',
    programs: [{ program_id: prog, level_id: level }], bukti: png, ...extra,
  });
  expect(r.status).toBe(201);
  const reg = (await api('get', `/api/registrasi?q=b${n}@x.id`, 'front')).body.items[0];
  return { n, regId: reg.id as string, email: `b${n}@x.id` };
}
const siswaId = async (email: string) => (await api('get', `/api/siswa?q=${email}`, 'admin')).body.items[0].id as string;
const tagihanOf = async (sid: string) => (await api('get', `/api/keuangan/tagihan?siswa_id=${sid}&pageSize=50`, 'front')).body.items as any[];

beforeAll(async () => {
  ({ app, db } = await setup());
  for (const [k, roles] of Object.entries({ admin: ['Admin'], front: ['FrontOffice'] })) await addUser(db, { email: `${k}@x.id`, roles: roles as any });
  for (const k of ['admin', 'front']) t[k] = (await loginAs(app, `${k}@x.id`)).token;
  const pr = (await request(app).get('/api/public/info')).body;
  prog = pr.programs.find((p: any) => p.code === 'inggris').id;
  lvBeg = pr.levels.find((l: any) => l.nama === 'Beginner' && l.program_id === prog).id;
  lvDasar = pr.levels.find((l: any) => l.program_id === prog && l.nama !== 'Beginner' && l.nama !== 'Placement Test').id;
  lvPlace = pr.levels.find((l: any) => l.nama === 'Placement Test' && l.program_id === prog).id;
  await db.query(`INSERT INTO settings (key, value) VALUES ('biaya_registrasi','100000') ON CONFLICT (key) DO UPDATE SET value = '100000'`);
  await api('put', '/api/keuangan/tarif', 'admin', { program_id: prog, level_id: null, tipe: 'bulanan', harga: 300000 }).expect(204);
  await db.query(`INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, program_id, level_id, status) VALUES
    ('Buku Utama Beginner','P',50000,30000,50,$1,$2,'approved'), ('Latihan Beginner','P',20000,10000,50,$1,$2,'approved'),
    ('Buku Level Lain','P',70000,40000,50,$1,$3,'approved')`, [prog, lvBeg, lvDasar]);
  for (const b of await db.query<{ id: string; judul: string }>('SELECT id, judul FROM buku')) bk[b.judul] = b.id;
});

describe('aturan tanggal course fee pertama', () => {
  it('lewat tanggal 25 = bulan depan, selain itu bulan berjalan', () => {
    expect(defaultPeriode('2026-12-25')).toBe('2026-12-01');
    expect(defaultPeriode('2026-12-26')).toBe('2027-01-01');
    expect(defaultPeriode('2026-03-10')).toBe('2026-03-01');
    expect(defaultPeriode('2026-01-31')).toBe('2026-02-01');
  });
});

describe('ringkasan biaya', () => {
  it('publik: course fee + buku level itu; Placement Test hanya registrasi', async () => {
    const r = (await request(app).get(`/api/public/biaya?picks=${prog}:${lvBeg}`)).body;
    expect(r.biaya_registrasi).toBe(100000);
    expect(r.items[0].course_fee).toBe(300000);
    expect(r.items[0].buku).toEqual([{ id: bk['Buku Utama Beginner'], judul: 'Buku Utama Beginner', harga: 50000 }, { id: bk['Latihan Beginner'], judul: 'Latihan Beginner', harga: 20000 }]);
    const p = (await request(app).get(`/api/public/biaya?picks=${prog}:${lvPlace}`)).body;
    expect(p.items[0]).toMatchObject({ placement: true, course_fee: null, buku: [] });
  });
});

describe('persetujuan = satu pembayaran', () => {
  it('registrasi + course fee + buku yang dipilih dibuat, pembayaran dibagi berurutan', async () => {
    const d = await daftar(lvBeg, { buku_beli: [bk['Buku Utama Beginner']] });
    const rs = (await api('get', `/api/registrasi/${d.regId}/ringkasan`, 'admin')).body;
    expect(rs.buku_pilihan).toEqual({ [bk['Buku Utama Beginner']!]: 'beli', [bk['Latihan Beginner']!]: 'tidak' });
    await api('post', `/api/registrasi/${d.regId}/decide`, 'admin', { decision: 'approve', periode: '2027-02' }).expect(204);
    const tg = await tagihanOf(await siswaId(d.email));
    expect(tg.map((x) => x.jenis).sort()).toEqual(['buku', 'course_fee', 'registrasi']);
    expect(tg.every((x) => x.status === 'lunas')).toBe(true);
    expect(tg.find((x) => x.jenis === 'course_fee').periode_mulai).toBe('2027-02-01');
    expect(tg.some((x) => x.deskripsi.includes('Level Lain'))).toBe(false);
  });

  it('kurang bayar: sisanya tetap tagihan terbuka, urutan registrasi lalu course fee lalu buku', async () => {
    const d = await daftar(lvBeg, { buku_beli: [bk['Buku Utama Beginner']] });
    await api('post', `/api/registrasi/${d.regId}/decide`, 'admin', { decision: 'approve', dibayar: 250000 }).expect(204);
    const tg = await tagihanOf(await siswaId(d.email));
    const by = (j: string) => tg.find((x) => x.jenis === j);
    expect(by('registrasi').status).toBe('lunas');
    expect(by('course_fee')).toMatchObject({ dibayar: 150000, status: 'sebagian' });
    expect(by('buku').status).toBe('belum_bayar');
  });

  it('lebih bayar ditolak dan tidak ada yang tersimpan', async () => {
    const d = await daftar(lvBeg);
    const r = await api('post', `/api/registrasi/${d.regId}/decide`, 'admin', { decision: 'approve', dibayar: 9_000_000 }).expect(409);
    expect(r.body.error.message).toMatch(/melebihi/);
    const [row] = await db.query<{ status: string }>('SELECT status FROM registrasi WHERE id = $1', [d.regId]);
    expect(row!.status).toBe('pending');
  });

  it('Placement Test: hanya biaya registrasi; setelah level ditetapkan, course fee dan buku yang dipilih ditagih', async () => {
    const d = await daftar(lvPlace);
    await api('post', `/api/registrasi/${d.regId}/decide`, 'admin', { decision: 'approve' }).expect(204);
    const sid = await siswaId(d.email);
    expect((await tagihanOf(sid)).map((x) => x.jenis)).toEqual(['registrasi']);
    const biaya = (await api('get', `/api/keuangan/siswa/${sid}/biaya`, 'front')).body.items[0];
    expect(biaya).toMatchObject({ placement: true, tarif: null });
    const r = await api('post', `/api/keuangan/enrollment/${biaya.id}/level`, 'front', { level_id: lvBeg, buku: [{ buku_id: bk['Buku Utama Beginner'], pilihan: 'beli' }, { buku_id: bk['Latihan Beginner'], pilihan: 'tidak' }] }).expect(200);
    expect(r.body.tagihan_baru).toBe(2);
    expect((await tagihanOf(sid)).map((x) => x.jenis).sort()).toEqual(['buku', 'course_fee', 'registrasi']);
  });
});

describe('diskon course fee per siswa dan naik level', () => {
  it('diskon melekat ke enrollment: berlaku di tagihan berikutnya, alasan wajib, tidak melebihi tarif', async () => {
    const d = await daftar(lvBeg);
    await api('post', `/api/registrasi/${d.regId}/decide`, 'admin', { decision: 'approve' }).expect(204);
    const sid = await siswaId(d.email);
    const e = (await api('get', `/api/keuangan/siswa/${sid}/biaya`, 'front')).body.items[0];
    await api('put', `/api/keuangan/enrollment/${e.id}/biaya`, 'front', { diskon: 50000, alasan: 'Saudara kandung' }).expect(403);
    await api('put', `/api/keuangan/enrollment/${e.id}/biaya`, 'admin', { diskon: 50000 }).expect(400);
    await api('put', `/api/keuangan/enrollment/${e.id}/biaya`, 'admin', { diskon: 999999, alasan: 'x' }).expect(400);
    await api('put', `/api/keuangan/enrollment/${e.id}/biaya`, 'admin', { diskon: 50000, alasan: 'Saudara kandung' }).expect(204);
    const b = (await api('get', `/api/keuangan/siswa/${sid}/biaya`, 'front')).body.items[0];
    expect(b).toMatchObject({ diskon: 50000, alasan: 'Saudara kandung', bayar_per_bulan: 250000 });
    const jauh = new Date(Date.now() + 300 * 864e5).toISOString().slice(0, 7);
    await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: sid, enrollment_id: e.id, tipe: 'bulanan', periode: jauh }).expect(201);
    const cf = (await tagihanOf(sid)).find((x) => x.periode_mulai === `${jauh}-01`);
    expect(cf).toMatchObject({ jumlah_kotor: 300000, diskon: 50000, jumlah: 250000, diskon_alasan: 'Saudara kandung' });
  });

  it('naik level: buku ditagihkan hanya bila dipilih, gratis hanya Admin/SA dengan alasan, diskon tetap melekat', async () => {
    const d = await daftar(lvBeg);
    await api('post', `/api/registrasi/${d.regId}/decide`, 'admin', { decision: 'approve', diskon: [{ program_id: prog, nominal: 25000, alasan: 'Promo' }] }).expect(204);
    const sid = await siswaId(d.email);
    const e = (await api('get', `/api/keuangan/siswa/${sid}/biaya`, 'front')).body.items[0];
    expect(e.diskon).toBe(25000);
    const url = `/api/keuangan/enrollment/${e.id}`, lain = bk['Buku Level Lain'];
    const buku = (pilihan: string, extra: object = {}) => ({ level_id: lvDasar, buku: [{ buku_id: lain, pilihan }], ...extra });
    await api('post', `${url}/level`, 'front', buku('gratis', { buku_alasan: 'Promo' })).expect(403);
    await api('post', `${url}/level`, 'admin', buku('gratis')).expect(400);
    await api('post', `${url}/level`, 'front', { level_id: lvDasar, buku: [{ buku_id: bk['Latihan Beginner'], pilihan: 'beli' }] }).expect(400);
    expect((await api('get', `/api/keuangan/siswa/${sid}/biaya`, 'front')).body.items[0].level_id).toBe(lvBeg);
    expect((await api('post', `${url}/level`, 'front', { level_id: lvDasar }).expect(200)).body.tagihan_baru).toBe(0);
    expect((await api('get', `${url}/buku?level_id=${lvDasar}`, 'front').expect(200)).body.items).toMatchObject([{ id: lain, harga: 70000, ditagih: false }]);
    expect((await api('get', `${url}/buku?level_id=${lvPlace}`, 'front').expect(200)).body.items).toEqual([]);
    expect((await api('post', `${url}/level`, 'admin', buku('gratis', { buku_alasan: 'Promo' })).expect(200)).body.tagihan_baru).toBe(1);
    const tg = await tagihanOf(sid);
    expect(tg.find((x) => x.jenis === 'buku')).toMatchObject({ deskripsi: 'Buku: Buku Level Lain', jumlah: 0, diskon_alasan: 'Promo' });
    expect((await api('get', `${url}/buku?level_id=${lvDasar}`, 'front')).body.items[0].ditagih).toBe(true);
    expect((await api('get', `/api/keuangan/siswa/${sid}/biaya`, 'front')).body.items[0].diskon).toBe(25000);
    await api('post', `/api/keuangan/enrollment/${e.id}/level`, 'front', buku('beli')).expect(200).expect((x: any) => expect(x.body.tagihan_baru).toBe(0));
  });
});
