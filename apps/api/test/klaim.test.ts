import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app']; let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {};
let tagA = '', tagB = '';
const png = { nama: 'b.png', tipe: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64') };
const api = (m: 'get' | 'post' | 'put', url: string, who: string, body?: object) => { const r = (request(app) as any)[m](url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const klaim = { jumlah: 100000, metode: 'transfer', bukti: png };

async function siswaBaru(n: number, prog: number, lv: string) {
  await request(app).post('/api/public/registrasi').send({ nama: `Klaim ${'abcdefghij'[n % 10]}${'klmnopqrst'[Math.floor(n / 10) % 10]}`, alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email: `klaim${n}@x.id`, password: PASSWORD, setuju: true, metode: 'transfer', hp: '081200000000', programs: [{ program_id: prog, level_id: lv }], bukti: png }).expect(201);
  const reg = (await api('get', `/api/registrasi?q=klaim${n}@x.id`, 'front')).body.items[0];
  await api('post', `/api/registrasi/${reg.id}/decide`, 'admin', { decision: 'approve' }).expect(204);
  const sid = (await api('get', `/api/siswa?q=klaim${n}@x.id`, 'admin')).body.items[0].id as string;
  await db.query(`UPDATE registrasi SET created_at = '2025-12-01'`); // siswa lama, supaya bulan lampau boleh ditagih
  const enr = (await api('get', `/api/keuangan/siswa/${sid}/enrollment`, 'front')).body.items[0].id as string;
  const tg = await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: sid, enrollment_id: enr, tipe: 'bulanan', periode: '2026-01' }).expect(201);
  return (tg.body.id ?? tg.body.items?.[0]?.id) as string;
}

beforeAll(async () => {
  ({ app, db } = await setup());
  for (const [k, roles] of Object.entries({ admin: ['Admin'], front: ['FrontOffice'], principal: ['Principal'] })) await addUser(db, { email: `${k}@x.id`, roles: roles as any });
  for (const k of ['admin', 'front', 'principal']) t[k] = (await loginAs(app, `${k}@x.id`)).token;
  const pr = (await request(app).get('/api/public/info')).body;
  const prog = pr.programs.find((p: any) => p.code === 'inggris').id;
  const lv = pr.levels.find((l: any) => l.nama === 'Beginner').id;
  await api('put', '/api/keuangan/tarif', 'admin', { program_id: prog, level_id: null, tipe: 'bulanan', harga: 300000 }).expect(204);
  tagA = await siswaBaru(1, prog, lv);
  tagB = await siswaBaru(2, prog, lv);
  t.s1 = (await loginAs(app, 'klaim1@x.id')).token;
  t.s2 = (await loginAs(app, 'klaim2@x.id')).token;
});

describe('bukti bayar tagihan oleh siswa', () => {
  it('siswa mengajukan; validasi jumlah, bukti, dan satu klaim menunggu per tagihan', async () => {
    await api('post', `/api/keuangan/tagihan/${tagA}/klaim`, 's1', { ...klaim, jumlah: 999999999 }).expect(400);
    await api('post', `/api/keuangan/tagihan/${tagA}/klaim`, 's1', { ...klaim, bukti: { ...png, data: Buffer.from('bukan gambar!').toString('base64') } }).expect(400);
    await api('post', `/api/keuangan/tagihan/${tagA}/klaim`, 's1', { jumlah: 1000, metode: 'cek' }).expect(400);
    await api('post', `/api/keuangan/tagihan/${tagA}/klaim`, 's1', klaim).expect(201);
    await api('post', `/api/keuangan/tagihan/${tagA}/klaim`, 's1', klaim).expect(409);
  });
  it('siswa lain tidak bisa mengajukan atau melihat; staf tidak lewat jalur siswa; principal tidak melihat antrean', async () => {
    await api('post', `/api/keuangan/tagihan/${tagA}/klaim`, 's2', klaim).expect(404);
    await api('get', `/api/keuangan/tagihan/${tagA}/klaim`, 's2').expect(404);
    await api('post', `/api/keuangan/tagihan/${tagB}/klaim`, 'front', klaim).expect(403);
    await api('get', '/api/keuangan/klaim', 'principal').expect(403);
    await api('get', '/api/keuangan/klaim', 's1').expect(403);
    const id = (await api('get', `/api/keuangan/tagihan/${tagA}/klaim`, 's1')).body[0].id;
    await api('get', `/api/keuangan/klaim/${id}/bukti`, 's2').expect(404);
    await api('post', `/api/keuangan/klaim/${id}/decide`, 's1', { decision: 'approve' }).expect(403);
  });
  it('staf menolak (alasan wajib), lalu siswa mengajukan ulang dan staf menyetujui jadi pembayaran', async () => {
    const q = (await api('get', '/api/keuangan/klaim', 'front')).body;
    expect(q.total).toBe(1);
    expect((await api('get', '/api/dashboard/antrean', 'front')).body.klaim_bayar).toBe(1);
    const id = q.items[0].id;
    await api('post', `/api/keuangan/klaim/${id}/decide`, 'front', { decision: 'reject' }).expect(400);
    await api('post', `/api/keuangan/klaim/${id}/decide`, 'front', { decision: 'reject', alasan: 'Foto buram' }).expect(204);
    await api('post', `/api/keuangan/klaim/${id}/decide`, 'front', { decision: 'approve' }).expect(409); // sudah diputuskan
    const riw = (await api('get', `/api/keuangan/tagihan/${tagA}/klaim`, 's1')).body;
    expect(riw[0]).toMatchObject({ status: 'ditolak', alasan_tolak: 'Foto buram' });
    await api('post', `/api/keuangan/tagihan/${tagA}/klaim`, 's1', klaim).expect(201);
    const id2 = (await api('get', '/api/keuangan/klaim', 'front')).body.items[0].id;
    const bukti = await api('get', `/api/keuangan/klaim/${id2}/bukti`, 'front').expect(200);
    expect(bukti.headers['content-type']).toContain('image/png');
    await api('post', `/api/keuangan/klaim/${id2}/decide`, 'front', { decision: 'approve' }).expect(204);
    const d = (await api('get', `/api/keuangan/tagihan/${tagA}`, 's1')).body;
    expect(d.pembayaran).toHaveLength(1);
    expect(d.pembayaran[0].jumlah).toBe(100000);
    expect(d.sisa).toBe(200000);
    expect((await api('get', '/api/dashboard/antrean', 'front')).body.klaim_bayar).toBe(0);
  });
  it('jumlah melebihi sisa saat disetujui ditolak; tagihan lunas tidak bisa diklaim', async () => {
    await api('post', `/api/keuangan/tagihan/${tagB}/klaim`, 's2', { ...klaim, jumlah: 300000 }).expect(201);
    const id = (await api('get', '/api/keuangan/klaim', 'front')).body.items[0].id;
    // selama kabarnya belum diputuskan, uang yang sama tidak bisa dicatat lewat jalan lain
    await api('post', `/api/keuangan/tagihan/${tagB}/pembayaran`, 'front', { jumlah: 100000, metode: 'tunai' }).expect(409);
    await db.query(`INSERT INTO pembayaran (tagihan_id, jumlah, metode, tanggal) VALUES ($1, 100000, 'tunai', current_date)`, [tagB]); // data lama: sisa kini 200000
    await api('post', `/api/keuangan/klaim/${id}/decide`, 'front', { decision: 'approve' }).expect(409);
    await api('post', `/api/keuangan/klaim/${id}/decide`, 'front', { decision: 'reject', alasan: 'Sudah dibayar tunai' }).expect(204);
    await api('post', `/api/keuangan/tagihan/${tagB}/pembayaran`, 'front', { jumlah: 200000, metode: 'tunai' }).expect(201);
    await api('post', `/api/keuangan/tagihan/${tagB}/klaim`, 's2', klaim).expect(409);
  });
  it('kontak WhatsApp admin: tersimpan di Pengaturan dan tampil di info publik', async () => {
    const cur = (await api('get', '/api/registrasi/settings/all', 'admin')).body;
    await api('put', '/api/registrasi/settings/all', 'admin', { biaya_registrasi: cur.biaya_registrasi, info_pembayaran: cur.info_pembayaran, kontak_wa: 'abc' }).expect(400);
    await api('put', '/api/registrasi/settings/all', 'admin', { biaya_registrasi: cur.biaya_registrasi, info_pembayaran: cur.info_pembayaran, kontak_wa: '+6281234567890' }).expect(204);
    expect((await request(app).get('/api/public/info')).body.kontak_wa).toBe('6281234567890');
  });
});
