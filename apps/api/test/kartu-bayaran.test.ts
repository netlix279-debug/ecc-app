import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { cakupan } from '../src/modules/keuangan/kartu';
import { todayJakarta } from '../src/modules/keuangan/service';
import { addUser, bearer, loginAs, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app']; let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {};
let siswa = '', lain = '', enr = '';
const get = (url: string, who: string) => request(app).get(url).set(bearer(t[who]!));
const hariIni = todayJakarta(), Y = Number(hariIni.slice(0, 4));
let no = 0;
async function tagih(o: { mulai?: string; bulan?: number; tempo?: string; jumlah?: number; bayar?: number; jenis?: string; batal?: boolean }) {
  const kursus = (o.jenis ?? 'course_fee') === 'course_fee';
  const [r] = await db.query<{ id: string }>(
    `INSERT INTO tagihan (nomor, siswa_id, jenis, enrollment_id, periode_mulai, periode_bulan, deskripsi, jumlah_kotor, jumlah, jatuh_tempo, batal)
     VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8::bigint,$8::bigint,$9::date,$10) RETURNING id`,
    [`T-${++no}`, siswa, o.jenis ?? 'course_fee', kursus ? enr : null, kursus ? `${o.mulai}-01` : null, kursus ? o.bulan ?? 1 : null, `Tagihan ${no}`, o.jumlah ?? 100000, o.tempo ?? `${Y + 1}-12-10`, !!o.batal]);
  if (o.bayar) await db.query(`INSERT INTO pembayaran (tagihan_id, jumlah, metode, tanggal) VALUES ($1,$2,'tunai',$3)`, [r!.id, o.bayar, hariIni]);
  return r!.id;
}
const bulan = (b: any, m: number) => b.program[0].bulan[m - 1];

beforeAll(async () => {
  ({ app, db } = await setup());
  for (const [k, r] of Object.entries({ front: 'FrontOffice', principal: 'Principal', guru: 'Guru', murid: 'Siswa', murid2: 'Siswa' })) { await addUser(db, { email: `${k}@x.id`, roles: [r] as any }); t[k] = (await loginAs(app, `${k}@x.id`)).token; }
  const buat = async (nama: string, email: string, induk: string) => (await db.query<{ id: string }>(
    `INSERT INTO siswa (no_induk, nama, tgl_lahir, email, user_id, created_at) VALUES ($1,$2,'2010-01-01',$3,(SELECT id FROM users WHERE email = $3),$4::timestamptz) RETURNING id`, [induk, nama, email, `${Y - 1}-03-05T03:00:00Z`]))[0]!.id;
  siswa = await buat('Murid Satu', 'murid@x.id', 'K-1'); lain = await buat('Murid Dua', 'murid2@x.id', 'K-2');
  const [lv] = await db.query<{ id: string; program_id: number }>(`SELECT id, program_id FROM levels WHERE nama = 'Beginner' LIMIT 1`);
  enr = (await db.query<{ id: string }>(`INSERT INTO enrollment (siswa_id, program_id, level_id, mulai) VALUES ($1,$2,$3,$4) RETURNING id`, [siswa, lv!.program_id, lv!.id, `${Y - 1}-03-05`]))[0]!.id;
});

describe('kartu bayaran', () => {
  it('status tiap bulan: lunas, terlambat, sebagian, belum dibayar, belum ditagih; tagihan batal diabaikan', async () => {
    const lunas = await tagih({ mulai: `${Y}-01`, bayar: 100000 });
    await tagih({ mulai: `${Y}-02`, tempo: `${Y - 1}-12-10` });
    await tagih({ mulai: `${Y}-03`, bayar: 40000 });
    await tagih({ mulai: `${Y}-04` });
    await tagih({ mulai: `${Y}-05`, batal: true });
    await tagih({ mulai: `${Y}-06`, jumlah: 0 });
    const k = (await get('/api/keuangan/kartu', 'murid').expect(200)).body;
    expect(k.tahun).toBe(Y); expect(k.program).toHaveLength(1);
    expect([1, 2, 3, 4, 5, 6].map((m) => bulan(k, m).status)).toEqual(['lunas', 'terlambat', 'sebagian', 'belum_bayar', 'belum_ditagih', 'gratis']);
    expect(bulan(k, 1)).toMatchObject({ tagihan_id: lunas, lunas_pada: hariIni, paket: false });
    expect(k.total_sisa).toBe(260000); expect(k.jatuh_tempo).toBe(`${Y - 1}-12-10`);
  });
  it('paket mengisi semua bulannya, juga yang melewati pergantian tahun', async () => {
    const id = await tagih({ mulai: `${Y}-11`, bulan: 4, bayar: 100000 });
    const a = (await get('/api/keuangan/kartu', 'murid')).body, b = (await get(`/api/keuangan/kartu?tahun=${Y + 1}`, 'murid')).body;
    expect([11, 12].map((m) => bulan(a, m))).toEqual([expect.objectContaining({ tagihan_id: id, status: 'lunas', paket: true }), expect.objectContaining({ tagihan_id: id })]);
    expect([1, 2, 3].map((m) => bulan(b, m).tagihan_id)).toEqual([id, id, null]);
    expect(b.tagihan.map((x: any) => x.id)).toContain(id);
  });
  it('bulan yang dilewati karena cuti memundurkan sisa paket', () => {
    expect(cakupan({ periode_mulai: '2027-01-01', periode_bulan: 4, bulan_dilewati: ['2027-03-01', '2027-04-01'] })).toEqual(['2027-01', '2027-02', '2027-05', '2027-06']);
  });
  it('bulan sebelum daftar kosong; tahun di luar jangkauan dibatasi; tahun tidak valid ditolak', async () => {
    const k = (await get(`/api/keuangan/kartu?tahun=${Y - 1}`, 'murid')).body;
    expect([2, 3].map((m) => bulan(k, m).status)).toEqual(['kosong', 'belum_ditagih']);
    expect((await get('/api/keuangan/kartu?tahun=2001', 'murid')).body.tahun).toBe(Y - 1);
    await get('/api/keuangan/kartu?tahun=abc', 'murid').expect(400);
  });
  it('konfirmasi yang menunggu tampil sedang diperiksa; registrasi dan buku di bagian lain', async () => {
    const id = await tagih({ jenis: 'registrasi' });
    await request(app).post(`/api/keuangan/tagihan/${id}/klaim`).set(bearer(t.murid!)).send({ jumlah: 100000, metode: 'tunai' }).expect(201);
    const k = (await get('/api/keuangan/kartu', 'murid')).body;
    expect(k.lainnya).toEqual([expect.objectContaining({ tagihan_id: id, status: 'diperiksa' })]);
  });
  it('akses: siswa hanya miliknya, Guru dan tanpa login ditolak, alasan diskon tidak ikut', async () => {
    await get(`/api/keuangan/kartu/${lain}`, 'murid').expect(404);
    await get(`/api/keuangan/kartu/${siswa}`, 'murid2').expect(404);
    await get(`/api/keuangan/kartu/${siswa}`, 'guru').expect(403);
    await request(app).get('/api/keuangan/kartu').expect(401);
    await get('/api/keuangan/kartu', 'front').expect(400);
    await get('/api/keuangan/kartu/00000000-0000-4000-8000-000000000000', 'front').expect(404);
    expect((await get(`/api/keuangan/kartu/${siswa}`, 'principal').expect(200)).body.canWrite).toBe(false);
    await db.query(`UPDATE tagihan SET diskon_alasan = 'Rahasia' WHERE siswa_id = $1`, [siswa]);
    expect((await get('/api/keuangan/kartu', 'murid')).text).not.toContain('Rahasia');
    expect((await get(`/api/keuangan/kartu/${siswa}`, 'front')).text).toContain('Rahasia');
    expect((await get('/api/keuangan/kartu', 'murid2')).body).toMatchObject({ program: [], lainnya: [], total_sisa: 0 });
  });
});
