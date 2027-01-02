import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app'];
let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {};
let progInggris = 0, progCoding = 0, lvBeginner = '', lvDasar = '';
let siswaA = '', siswaB = '', enrA = '', enrGratis = '';

const api = (m: 'get' | 'post' | 'put' | 'delete', url: string, who: string, body?: object) => {
  const r = (request(app) as any)[m](url).set(bearer(t[who]!));
  return body ? r.send(body) : r;
};
const png = { nama: 'b.png', tipe: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64') };

async function daftar(n: number, programs: { program_id: number; level_id: string }[]) {
  await request(app).post('/api/public/registrasi').send({ nama: `Murid ${'abcdefghij'[n % 10]}${'klmnopqrst'[Math.floor(n / 10) % 10]}`, alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email: `murid${n}@x.id`, password: PASSWORD, metode: 'transfer', hp: '081200000000', programs, bukti: png }).expect(201);
  const list = (await api('get', `/api/registrasi?q=murid${n}@x.id`, 'front')).body.items;
  await api('post', `/api/registrasi/${list[0].id}/decide`, 'admin', { decision: 'approve' }).expect(204);
  return (await api('get', `/api/siswa?q=murid${n}@x.id`, 'admin')).body.items[0].id as string;
}

beforeAll(async () => {
  ({ app, db } = await setup());
  for (const [k, roles] of Object.entries({ sa: ['SA'], admin: ['Admin'], front: ['FrontOffice'], principal: ['Principal'], guru: ['Guru'] })) await addUser(db, { email: `${k}@x.id`, roles: roles as any });
  for (const k of ['sa', 'admin', 'front', 'principal', 'guru']) t[k] = (await loginAs(app, `${k}@x.id`)).token;
  const pr = (await request(app).get('/api/public/info')).body;
  progInggris = pr.programs.find((p: any) => p.code === 'inggris').id;
  progCoding = pr.programs.find((p: any) => p.code === 'coding').id;
  lvBeginner = pr.levels.find((l: any) => l.nama === 'Beginner').id;
  lvDasar = pr.levels.find((l: any) => l.nama === 'Dasar').id;
  siswaA = await daftar(1, [{ program_id: progInggris, level_id: lvBeginner }, { program_id: progCoding, level_id: lvDasar }]);
  siswaB = await daftar(2, [{ program_id: progInggris, level_id: lvBeginner }]);
  const e = (await api('get', `/api/keuangan/siswa/${siswaA}/enrollment`, 'front')).body.items as any[];
  expect(e[0]).toMatchObject({ opsi: expect.any(Array), tertagih: expect.any(Array), diskon: 0 });
  enrA = e.find((x) => x.program === 'Bahasa Inggris').id;
  enrGratis = e.find((x) => x.program !== 'Bahasa Inggris').id;
  await db.query('UPDATE enrollment SET gratis = true WHERE id = $1', [enrGratis]);
  const [u] = await db.query<{ id: string }>(`SELECT user_id AS id FROM siswa WHERE id = $1`, [siswaA]);
  void u;
  t.siswaA = (await loginAs(app, 'murid1@x.id')).token;
  t.siswaB = (await loginAs(app, 'murid2@x.id')).token;
});

describe('tarif', () => {
  it('hanya Admin/SA mengatur tarif; Front Office dan Principal hanya melihat', async () => {
    const body = { program_id: progInggris, level_id: null, tipe: 'bulanan', harga: 300000 };
    await api('put', '/api/keuangan/tarif', 'front', body).expect(403);
    await api('put', '/api/keuangan/tarif', 'principal', body).expect(403);
    await api('put', '/api/keuangan/tarif', 'admin', body).expect(204);
    await api('put', '/api/keuangan/tarif', 'admin', { ...body, harga: 320000 }).expect(204); // upsert
    await api('put', '/api/keuangan/tarif', 'sa', { program_id: progInggris, level_id: null, tipe: 'paket4plus', harga: 275000 }).expect(204);
    await api('put', '/api/keuangan/tarif', 'sa', { program_id: progCoding, level_id: lvDasar, tipe: 'bulanan', harga: 500000 }).expect(204);
    const l = (await api('get', '/api/keuangan/tarif', 'front')).body;
    expect(l.canWrite).toBe(false);
    expect(l.items.filter((x: any) => x.tipe === 'bulanan' && x.program_id === progInggris)).toHaveLength(1);
    expect(l.items.find((x: any) => x.tipe === 'bulanan' && x.program_id === progInggris).harga).toBe(320000);
    await api('get', '/api/keuangan/tarif', 'siswaA').expect(403);
  });
  it('validasi per field: harga negatif, level bukan milik program', async () => {
    const r = await api('put', '/api/keuangan/tarif', 'admin', { program_id: progInggris, level_id: null, tipe: 'bulanan', harga: -5 }).expect(400);
    expect(r.body.error.details.harga).toBeTruthy();
    const r2 = await api('put', '/api/keuangan/tarif', 'admin', { program_id: progInggris, level_id: lvDasar, tipe: 'bulanan', harga: 1 }).expect(400);
    expect(r2.body.error.details.level_id).toBeTruthy();
  });
});

describe('course fee', () => {
  let tid = '';
  it('membuat tagihan bulanan dari tarif; periode ganda ditolak', async () => {
    const r = await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: siswaA, enrollment_id: enrA, tipe: 'bulanan', periode: '2027-01' }).expect(201);
    tid = r.body.id;
    const d = (await api('get', `/api/keuangan/tagihan/${tid}`, 'front')).body;
    expect(d.jumlah).toBe(320000);
    expect(d.status).toBe('belum_bayar');
    expect(d.nomor).toMatch(/^INV-\d{4}-\d{6}$/);
    const dup = await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: siswaA, enrollment_id: enrA, tipe: 'bulanan', periode: '2027-01' }).expect(409);
    expect(dup.body.error.details.periode).toBeTruthy();
  });
  it('tarif belum diatur -> error di field tipe', async () => {
    const r = await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: siswaA, enrollment_id: enrA, tipe: 'paket3', periode: '2027-02' }).expect(400);
    expect(r.body.error.details.tipe).toBeTruthy();
  });
  it('paket 4 bulan menutup periode berikutnya; bulan di luar paket masih bisa', async () => {
    await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: siswaA, enrollment_id: enrA, tipe: 'paket4', periode: '2027-02' }).expect(201); // Feb-Mei
    await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: siswaA, enrollment_id: enrA, tipe: 'bulanan', periode: '2027-04' }).expect(409);
    await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: siswaA, enrollment_id: enrA, tipe: 'bulanan', periode: '2027-06' }).expect(201);
  });
  it('program gratis: diskon penuh otomatis dan langsung lunas', async () => {
    const id = (await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: siswaA, enrollment_id: enrGratis, tipe: 'bulanan', periode: '2027-01' }).expect(201)).body.id;
    const d = (await api('get', `/api/keuangan/tagihan/${id}`, 'front')).body;
    expect(d.diskon).toBe(500000); expect(d.jumlah).toBe(0); expect(d.status).toBe('lunas'); expect(d.diskon_alasan).toBe('Gratis program');
  });
  it('generate bulanan: membuat untuk yang belum tertagih, melewati yang sudah', async () => {
    // ringkasan untuk popup konfirmasi tidak membuat apa pun
    const cek = (who: string) => api('post', '/api/keuangan/tagihan/generate-bulanan', who, { periode: '2027-01', cek: true }).expect(200);
    const c = (await cek('admin')).body;
    expect(c).toEqual({ dibuat: 1, dilewati: 2, total: expect.any(Number), ada: true }); expect(c.total).toBeGreaterThan(0);
    expect((await cek('front')).body).toEqual({ dibuat: null, dilewati: null, total: null, ada: true });
    const r = await api('post', '/api/keuangan/tagihan/generate-bulanan', 'admin', { periode: '2027-01' }).expect(200);
    // siswaB inggris dibuat; siswaA inggris & coding sudah tertagih
    expect(r.body).toEqual({ dibuat: 1, dilewati: 2, ada: true });
    const again = await api('post', '/api/keuangan/tagihan/generate-bulanan', 'admin', { periode: '2027-01' }).expect(200);
    expect(again.body.dibuat).toBe(0);
    expect((await api('post', '/api/keuangan/tagihan/generate-bulanan', 'front', { periode: '2027-01' }).expect(200)).body).toEqual({ dibuat: null, dilewati: null, ada: false });
    await api('post', '/api/keuangan/tagihan/generate-bulanan', 'principal', { periode: '2027-01' }).expect(403);
  });
  it('pembayaran: sebagian, lunas, tidak boleh melebihi sisa', async () => {
    await api('post', `/api/keuangan/tagihan/${tid}/pembayaran`, 'front', { jumlah: 100000, metode: 'tunai' }).expect(201);
    expect((await api('get', `/api/keuangan/tagihan/${tid}`, 'front')).body.status).toBe('sebagian');
    const over = await api('post', `/api/keuangan/tagihan/${tid}/pembayaran`, 'front', { jumlah: 999999, metode: 'qris' }).expect(400);
    expect(over.body.error.details.jumlah).toBeTruthy();
    await api('post', `/api/keuangan/tagihan/${tid}/pembayaran`, 'front', { jumlah: 0, metode: 'qris' }).expect(400);
    await api('post', `/api/keuangan/tagihan/${tid}/pembayaran`, 'front', { jumlah: 220000, metode: 'transfer', catatan: 'pelunasan' }).expect(201);
    const d = (await api('get', `/api/keuangan/tagihan/${tid}`, 'front')).body;
    expect(d.status).toBe('lunas'); expect(d.pembayaran).toHaveLength(2); expect(d.sisa).toBe(0);
    await api('post', `/api/keuangan/tagihan/${tid}/pembayaran`, 'principal', { jumlah: 1, metode: 'tunai' }).expect(403);
  });
  it('diskon dan pembatalan hanya Admin/SA; tidak bisa batal bila sudah dibayar', async () => {
    const id = (await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: siswaB, enrollment_id: (await api('get', `/api/keuangan/siswa/${siswaB}/enrollment`, 'front')).body.items[0].id, tipe: 'bulanan', periode: '2027-03' }).expect(201)).body.id;
    await api('post', `/api/keuangan/tagihan/${id}/diskon`, 'front', { diskon: 1000, alasan: 'x' }).expect(403);
    const noReason = await api('post', `/api/keuangan/tagihan/${id}/diskon`, 'admin', { diskon: 100000 }).expect(400);
    expect(noReason.body.error.details.alasan).toBeTruthy();
    await api('post', `/api/keuangan/tagihan/${id}/diskon`, 'admin', { diskon: 100000, alasan: 'Beasiswa prestasi' }).expect(204);
    const t1 = (await api('get', `/api/keuangan/tagihan/${id}`, 'admin')).body;
    expect(t1.diskon).toBe(100000); expect(t1.jumlah).toBe(t1.jumlah_kotor - 100000);
    await api('post', `/api/keuangan/tagihan/${id}/diskon`, 'admin', { diskon: 99999999, alasan: 'x' }).expect(400);
    await api('post', `/api/keuangan/tagihan/${id}/pembayaran`, 'front', { jumlah: 10000, metode: 'tunai' }).expect(201);
    await api('post', `/api/keuangan/tagihan/${id}/batal`, 'front', { alasan: 'x' }).expect(403);
    await api('post', `/api/keuangan/tagihan/${id}/batal`, 'admin', { alasan: 'salah input' }).expect(409);
  });
});

describe('buku & ujian', () => {
  let bukuId = '';
  it('tagihan buku mengurangi stok, gagal jika stok kurang, batal mengembalikan stok', async () => {
    const [b] = await db.query<{ id: string }>(`INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, status) VALUES ('Grammar 1','Erlangga',85000,60000,3,'approved') RETURNING id`);
    bukuId = b!.id;
    const short = await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'buku', siswa_id: siswaA, buku_id: bukuId, qty: 5 }).expect(409);
    expect(short.body.error.details.qty).toBeTruthy();
    const id = (await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'buku', siswa_id: siswaA, buku_id: bukuId, qty: 2 }).expect(201)).body.id;
    expect((await db.query<{ stok: number }>('SELECT stok FROM buku WHERE id = $1', [bukuId]))[0]!.stok).toBe(1);
    expect((await api('get', `/api/keuangan/tagihan/${id}`, 'front')).body.jumlah).toBe(170000);
    await api('post', `/api/keuangan/tagihan/${id}/batal`, 'admin', { alasan: 'salah beli' }).expect(204);
    expect((await db.query<{ stok: number }>('SELECT stok FROM buku WHERE id = $1', [bukuId]))[0]!.stok).toBe(3);
    await api('post', `/api/keuangan/tagihan/${id}/pembayaran`, 'front', { jumlah: 1000, metode: 'tunai' }).expect(409);
    expect((await api('get', `/api/keuangan/tagihan/${id}`, 'front')).body.status).toBe('batal');
  });
  it('mendaftarkan peserta ujian berbiaya otomatis membuat tagihan; keluar sebelum bayar membatalkannya', async () => {
    const uid = (await api('post', '/api/akademik/ujian', 'admin', { nama: 'Try Out A', jenis: 'ujian', program_id: progInggris, level_id: lvBeginner, tanggal: '2099-01-01', biaya: 75000 }).expect(201)).body.id;
    await api('post', `/api/akademik/ujian/${uid}/peserta`, 'admin', { siswa_ids: [siswaA, siswaB] }).expect(204);
    const l = (await api('get', `/api/keuangan/tagihan?jenis=ujian`, 'admin')).body;
    expect(l.total).toBe(2);
    await api('post', `/api/akademik/ujian/${uid}/peserta`, 'admin', { siswa_ids: [siswaA] }).expect(204); // idempoten
    expect((await api('get', `/api/keuangan/tagihan?jenis=ujian`, 'admin')).body.total).toBe(2);
    await api('delete', `/api/akademik/ujian/${uid}/peserta/${siswaB}`, 'admin').expect(204);
    expect((await api('get', `/api/keuangan/tagihan?jenis=ujian&status=batal`, 'admin')).body.total).toBe(1);
  });
  it('mendaftarkan banyak peserta sekaligus: yang sudah terdaftar dan yang tertulis dua kali tidak ditagih lagi, nomor berurutan', async () => {
    const id = (await api('post', '/api/akademik/ujian', 'admin', { nama: 'Ujian Massal', jenis: 'ujian', program_id: progInggris, level_id: lvBeginner, tanggal: '2099-03-01', biaya: 50000 }).expect(201)).body.id;
    await api('post', `/api/akademik/ujian/${id}/peserta`, 'admin', { siswa_ids: [siswaB] }).expect(204);
    await api('post', `/api/akademik/ujian/${id}/peserta`, 'admin', { siswa_ids: [siswaA, siswaB, siswaA] }).expect(204);
    const t = await db.query<{ nomor: string; siswa_id: string; jumlah: number; deskripsi: string }>('SELECT nomor, siswa_id, jumlah::float8 AS jumlah, deskripsi FROM tagihan WHERE ujian_id = $1 ORDER BY nomor', [id]);
    expect(t.map((x) => x.siswa_id)).toEqual([siswaB, siswaA]);
    expect(t[0]).toMatchObject({ jumlah: 50000, deskripsi: 'Ujian: Ujian Massal' });
    expect(Number(t[1]!.nomor.split('-')[2]) - Number(t[0]!.nomor.split('-')[2])).toBe(1);
    await db.query('DELETE FROM tagihan WHERE ujian_id = $1', [id]);
  });
  it('ujian gratis tidak membuat tagihan', async () => {
    const uid = (await api('post', '/api/akademik/ujian', 'admin', { nama: 'Quiz', jenis: 'ujian', program_id: progInggris, level_id: lvBeginner, tanggal: '2099-02-01', biaya: 0 }).expect(201)).body.id;
    await api('post', `/api/akademik/ujian/${uid}/peserta`, 'admin', { siswa_ids: [siswaA] }).expect(204);
    expect((await api('get', `/api/keuangan/tagihan?jenis=ujian`, 'admin')).body.total).toBe(2);
  });
});

describe('akses & daftar', () => {
  it('siswa hanya melihat tagihannya sendiri dan tidak bisa membuat/mencatat', async () => {
    const a = (await api('get', '/api/keuangan/tagihan?pageSize=500', 'siswaA')).body;
    const b = (await api('get', '/api/keuangan/tagihan?pageSize=500', 'siswaB')).body;
    expect(a.items.length).toBeGreaterThan(0);
    expect(a.items.every((x: any) => x.siswa_id === siswaA)).toBe(true);
    expect(b.items.every((x: any) => x.siswa_id === siswaB)).toBe(true);
    await api('get', `/api/keuangan/tagihan/${b.items[0].id}`, 'siswaA').expect(404);
    await api('post', '/api/keuangan/tagihan', 'siswaA', { jenis: 'ujian', siswa_id: siswaA, ujian_id: '00000000-0000-0000-0000-000000000000' }).expect(403);
    await api('get', '/api/keuangan/tagihan', 'guru').expect(403);
    await request(app).get('/api/keuangan/tagihan').expect(401);
  });
  it('principal read-only; paging 8 + pencarian + filter status + total sisa', async () => {
    const p = (await api('get', '/api/keuangan/tagihan', 'principal')).body;
    expect(p.pageSize).toBe(8); expect(p.items.length).toBeLessThanOrEqual(8); expect(p.canWrite).toBe(false);
    const q = (await api('get', '/api/keuangan/tagihan?q=Murid%20ck', 'principal')).body;
    expect(q.items.length).toBeGreaterThan(0); expect(q.items.every((x: any) => x.siswa_nama === 'Murid ck')).toBe(true);
    const bl = (await api('get', '/api/keuangan/tagihan?status=belum_lunas', 'principal')).body;
    expect(bl.items.every((x: any) => x.status === 'belum_bayar' || x.status === 'sebagian')).toBe(true);
    // Front Office membuka tagihan satu siswa, bukan daftar semua siswa
    expect((await api('get', '/api/keuangan/tagihan?status=belum_lunas', 'front')).body).toMatchObject({ items: [], total_sisa: null, telat_sisa: null, pilih_siswa: true });
    expect((await api('get', `/api/keuangan/tagihan?status=belum_lunas&siswa_id=${bl.items[0].siswa_id}`, 'front')).body.total_sisa).toBeGreaterThan(0);
    expect((await api('get', '/api/keuangan/tagihan?status=belum_lunas', 'principal')).body.total_sisa).toBeGreaterThan(0);
    await api('get', '/api/keuangan/tagihan?q=%25', 'front').expect(200);
  });
});
