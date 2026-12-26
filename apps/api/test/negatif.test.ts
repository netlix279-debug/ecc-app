import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

/** Permintaan bersamaan dan tanggal yang tidak ada di kalender. */
let app: Awaited<ReturnType<typeof setup>>['app']; let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {};
let prog = 0, lv = '', sid = '', enr = '';
const png = { nama: 'b.png', tipe: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64') };
/** Bulan ke-n dari bulan ini; tagihan paling jauh 12 bulan ke depan. */
const bulan = (n: number) => { const d = new Date(Date.now() + 7 * 36e5); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)).toISOString().slice(0, 7); };
const api = (m: 'get' | 'post' | 'put', url: string, who: string, body?: object) => { const r = (request(app) as any)[m](url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const calon = (email: string, x: object = {}) => ({ nama: 'Calon Negatif', alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email, password: PASSWORD, setuju: true, metode: 'transfer', hp: '081200000000', programs: [{ program_id: prog, level_id: lv }], bukti: png, ...x });
const daftar = (email: string, x: object = {}) => request(app).post('/api/public/registrasi').send(calon(email, x));
const buatTagihan = async (periode: string) => (await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: sid, enrollment_id: enr, tipe: 'bulanan', periode }).expect(201)).body.id as string;
const kode = (rs: { status: number }[]) => rs.map((r) => r.status).sort();
const hitung = async (sql: string, args: unknown[]) => Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${sql}`, args))[0]!.n);

beforeAll(async () => {
  ({ app, db } = await setup());
  for (const [k, r] of Object.entries({ admin: 'Admin', admin2: 'Admin', front: 'FrontOffice' })) { await addUser(db, { email: `${k}@x.id`, roles: [r] as any }); t[k] = (await loginAs(app, `${k}@x.id`)).token; }
  const info = (await request(app).get('/api/public/info')).body;
  prog = info.programs.find((p: any) => p.code === 'inggris').id;
  lv = info.levels.find((l: any) => l.nama === 'Beginner').id;
  await api('put', '/api/keuangan/tarif', 'admin', { program_id: prog, level_id: null, tipe: 'bulanan', harga: 300000 }).expect(204);
  await daftar('neg@x.id').expect(201);
  const [reg] = await db.query<{ id: string }>(`SELECT id FROM registrasi WHERE email = 'neg@x.id'`);
  await api('post', `/api/registrasi/${reg!.id}/decide`, 'admin', { decision: 'approve' }).expect(204);
  [{ sid, enr }] = await db.query<any>(`SELECT s.id AS sid, e.id AS enr FROM siswa s JOIN enrollment e ON e.siswa_id = s.id WHERE s.email = 'neg@x.id'`) as any;
  t.siswa = (await loginAs(app, 'neg@x.id')).token;
});

describe('permintaan bersamaan', () => {
  it('pelunasan yang dicatat dua kali hanya diterima sekali', async () => {
    const id = await buatTagihan(bulan(3));
    const rs = await Promise.all([1, 2].map(() => api('post', `/api/keuangan/tagihan/${id}/pembayaran`, 'front', { jumlah: 300000, metode: 'tunai' })));
    expect(kode(rs)).toEqual([201, 400]);
    expect(await hitung('pembayaran WHERE tagihan_id = $1', [id])).toBe(1);
  });
  it('bukti bayar yang disetujui dua staf tercatat sekali', async () => {
    const id = await buatTagihan(bulan(4));
    const k = (await api('post', `/api/keuangan/tagihan/${id}/klaim`, 'siswa', { jumlah: 100000, metode: 'transfer', bukti: png }).expect(201)).body.id;
    const rs = await Promise.all(['front', 'admin'].map((w) => api('post', `/api/keuangan/klaim/${k}/decide`, w, { decision: 'approve' })));
    expect(kode(rs)).toEqual([204, 409]);
    expect(await hitung('pembayaran WHERE tagihan_id = $1', [id])).toBe(1);
  });
  it('tagihan bulan yang sama hanya dibuat sekali; tagihan batal tidak menerima pembayaran', async () => {
    const b = { jenis: 'course_fee', siswa_id: sid, enrollment_id: enr, tipe: 'bulanan', periode: bulan(5) };
    expect(kode(await Promise.all([1, 2].map(() => api('post', '/api/keuangan/tagihan', 'front', b))))).toEqual([201, 409]);
    const id = await buatTagihan(bulan(6));
    await Promise.all([api('post', `/api/keuangan/tagihan/${id}/pembayaran`, 'front', { jumlah: 1000, metode: 'tunai' }), api('post', `/api/keuangan/tagihan/${id}/batal`, 'admin', { alasan: 'uji' })]);
    expect(await hitung('tagihan t JOIN pembayaran p ON p.tagihan_id = t.id WHERE t.id = $1 AND t.batal', [id])).toBe(0);
  });
  it('pendaftaran yang terkirim dua kali tersimpan sekali, dan hanya satu keputusan yang berlaku', async () => {
    expect(kode(await Promise.all([1, 2].map(() => daftar('dobel@x.id'))))).toEqual([201, 409]);
    const [reg] = await db.query<{ id: string }>(`SELECT id FROM registrasi WHERE email = 'dobel@x.id'`);
    expect(kode(await Promise.all([api('post', `/api/registrasi/${reg!.id}/decide`, 'admin', { decision: 'approve' }), api('post', `/api/registrasi/${reg!.id}/decide`, 'admin2', { decision: 'reject', reason: 'uji' })]))).toEqual([204, 409]);
  });
});

describe('bukti pendaftaran dan keputusan', () => {
  it('bukti yang terkirim bersamaan atau sesudah keputusan tidak membuka lagi pendaftaran', async () => {
    for (const [i, isi] of [{ decision: 'approve' }, { decision: 'reject', reason: 'uji' }].entries()) {
      const email = `balap${i}@x.id`;
      const kodeReg = (await daftar(email).expect(201)).body.kode;
      const [reg] = await db.query<{ id: string }>('SELECT id FROM registrasi WHERE email = $1', [email]);
      const kirim = () => request(app).post('/api/public/registrasi/bukti').send({ kode: kodeReg, email, metode: 'transfer', bukti: png });
      const [putus] = await Promise.all([api('post', `/api/registrasi/${reg!.id}/decide`, 'admin', isi), kirim(), api('post', `/api/registrasi/${reg!.id}/bukti`, 'front', png)]);
      expect(putus.status).toBe(204);
      await kirim().expect(409);
      await api('post', `/api/registrasi/${reg!.id}/bukti`, 'front', png).expect(409);
      expect((await db.query('SELECT status FROM registrasi WHERE id = $1', [reg!.id]))[0]).toEqual({ status: i ? 'rejected' : 'approved' });
    }
  });
});

describe('tanggal yang tidak valid ditolak dengan pesan, bukan galat server', () => {
  it('tanggal lahir dan periode', async () => {
    for (const tgl_lahir of ['2000-02-30', '2000-13-01']) expect((await daftar('tgl@x.id', { tgl_lahir }).expect(400)).body.error.details.tgl_lahir).toEqual(['Tanggal tidak valid']);
    for (const periode of ['2030-13', '2030-00']) await api('post', '/api/keuangan/tagihan/generate-bulanan', 'front', { periode }).expect(400);
  });
  it('bulan tagihan paling jauh 12 bulan ke depan', async () => {
    for (const periode of [bulan(13), '2099-01']) {
      expect((await api('post', '/api/keuangan/tagihan/generate-bulanan', 'front', { periode }).expect(400)).body.error.details.periode).toBeTruthy();
      await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: sid, enrollment_id: enr, tipe: 'bulanan', periode }).expect(400);
    }
    await buatTagihan(bulan(12));
  });
  it('tanggal bayar: tidak ada di kalender atau di masa depan', async () => {
    const id = await buatTagihan(bulan(7));
    for (const tanggal of ['2026-02-30', '2099-01-01']) {
      await api('post', `/api/keuangan/tagihan/${id}/pembayaran`, 'front', { jumlah: 1000, metode: 'tunai', tanggal }).expect(400);
      await api('post', `/api/keuangan/tagihan/${id}/klaim`, 'siswa', { jumlah: 1000, metode: 'transfer', bukti: png, tanggal }).expect(400);
    }
    await api('post', `/api/keuangan/tagihan/${id}/pembayaran`, 'front', { jumlah: 1000, metode: 'tunai', tanggal: '2026-01-15' }).expect(201);
  });
});
