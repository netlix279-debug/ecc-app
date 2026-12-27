import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { jatuhTempoWajar, todayJakarta } from '../src/modules/keuangan/service';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app']; let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {};
let prog = 0, lv = '', n = 0;
const png = { nama: 'b.png', tipe: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64') };
const api = (m: 'get' | 'post' | 'put' | 'patch', url: string, who: string, body?: object) => { const r = (request(app) as any)[m](url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const geser = (iso: string, hari: number) => new Date(Date.parse(iso) + hari * 864e5).toISOString().slice(0, 10);
/** Bulan ini + `selisih`. Lewat tanggal 25 tagihan pertama sudah untuk bulan depan (1), jadi tagihan tambahan memakai 2 atau lebih. */
const bulan = (selisih: number) => { const [y, m] = todayJakarta().split('-').map(Number) as [number, number]; return new Date(Date.UTC(y, m - 1 + selisih, 1)).toISOString().slice(0, 7); };

async function daftar(extra: object = {}) {
  const email = `aturan${++n}@x.id`;
  const r = await request(app).post('/api/public/registrasi').send({ nama: `Murid ${'abcdefghijklmnopqrstuvwxyz'[n]}`, alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email, password: PASSWORD, setuju: true, metode: 'transfer', hp: '081200000000', programs: [{ program_id: prog, level_id: lv }], ...extra });
  expect(r.status).toBe(201);
  const reg = (await api('get', `/api/registrasi?q=${email}`, 'front')).body.items[0];
  return { email, kode: r.body.kode as string, id: reg.id as string, reg };
}
const putus = (id: string, body: object = {}) => api('post', `/api/registrasi/${id}/decide`, 'admin', { decision: 'approve', ...body });
async function siswaBaru(body: object = {}) {
  const d = await daftar({ bukti: png });
  await putus(d.id, body).expect(204);
  const id = (await api('get', `/api/siswa?q=${d.email}`, 'admin')).body.items[0].id as string;
  const enr = (await api('get', `/api/keuangan/siswa/${id}/enrollment`, 'front')).body.items[0].id as string;
  return { ...d, siswa: id, enr };
}
const tagihanOf = async (sid: string) => (await api('get', `/api/keuangan/tagihan?siswa_id=${sid}&pageSize=50`, 'front')).body.items as any[];
const cf = (s: { siswa: string; enr: string }, periode: string, tipe = 'bulanan') => ({ jenis: 'course_fee', siswa_id: s.siswa, enrollment_id: s.enr, tipe, periode });

beforeAll(async () => {
  ({ app, db } = await setup());
  for (const [k, roles] of Object.entries({ admin: ['Admin'], front: ['FrontOffice'], principal: ['Principal'] })) await addUser(db, { email: `${k}@x.id`, roles: roles as any });
  for (const k of ['admin', 'front', 'principal']) t[k] = (await loginAs(app, `${k}@x.id`)).token;
  const pr = (await request(app).get('/api/public/info')).body;
  prog = pr.programs.find((p: any) => p.code === 'inggris').id;
  lv = pr.levels.find((l: any) => l.nama === 'Beginner' && l.program_id === prog).id;
  await db.query(`UPDATE settings SET value = '100000' WHERE key = 'biaya_registrasi'`);
  await api('put', '/api/keuangan/tarif', 'admin', { program_id: prog, level_id: null, tipe: 'bulanan', harga: 300000 }).expect(204);
  await api('put', '/api/keuangan/tarif', 'admin', { program_id: prog, level_id: null, tipe: 'paket4plus', harga: 250000 }).expect(204);
});

describe('metode bayar pendaftaran, bukti opsional', () => {
  it('metode tersimpan dan dipakai di pembayaran; metode asing ditolak', async () => {
    const d = await daftar({ metode: 'qris' });
    expect(d.reg).toMatchObject({ metode: 'qris', has_bukti: false });
    await putus(d.id, { dibayar: 400000 }).expect(204);
    const m = await db.query<{ metode: string }>(`SELECT DISTINCT p.metode FROM pembayaran p JOIN tagihan x ON x.id = p.tagihan_id JOIN registrasi r ON r.siswa_id = x.siswa_id WHERE r.id = $1`, [d.id]);
    expect(m).toEqual([{ metode: 'qris' }]);
    await request(app).post('/api/public/registrasi').send({ nama: 'Murid Salah', alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email: 'salah@x.id', password: PASSWORD, setuju: true, hp: '081200000000', programs: [{ program_id: prog, level_id: lv }], metode: 'cek' }).expect(400);
  });
  it('tanpa bukti: jumlah diterima wajib dan minimal biaya registrasi; staf bisa mengoreksi metode', async () => {
    const d = await daftar({ metode: 'transfer' });
    await putus(d.id).expect(409);
    const r = await putus(d.id, { dibayar: 50000 }).expect(409);
    expect(r.body.error.details.dibayar).toBeTruthy();
    await putus(d.id, { dibayar: 100000, metode: 'tunai' }).expect(204);
    const [p] = await db.query<{ metode: string; tanggal: string }>(`SELECT p.metode, p.tanggal::text AS tanggal FROM pembayaran p JOIN tagihan x ON x.id = p.tagihan_id JOIN registrasi r ON r.siswa_id = x.siswa_id WHERE r.id = $1`, [d.id]);
    expect(p).toEqual({ metode: 'tunai', tanggal: todayJakarta() });
  });
  it('halaman cek status: memilih metode saja cukup, isian kosong ditolak, revisi kembali menunggu', async () => {
    const d = await daftar();
    const kirim = (b: object) => request(app).post('/api/public/registrasi/bukti').send({ kode: d.kode, email: d.email, ...b });
    await kirim({}).expect(400);
    await kirim({ metode: 'cek' }).expect(400);
    await api('post', `/api/registrasi/${d.id}/decide`, 'admin', { decision: 'revise', reason: 'Belum masuk' }).expect(204);
    await kirim({ metode: 'tunai' }).expect(204);
    const st = (await request(app).post('/api/public/registrasi/status').send({ kode: d.kode, email: d.email })).body;
    expect(st).toMatchObject({ status: 'pending', metode: 'tunai', has_bukti: false });
  });
});

describe('konfirmasi pembayaran siswa', () => {
  it('tunai tanpa bukti diterima, diperiksa staf, lalu menjadi kwitansi', async () => {
    const s = await siswaBaru({ dibayar: 100000 });
    t.siswa = (await loginAs(app, s.email)).token;
    const tg = (await tagihanOf(s.siswa)).find((x) => x.jenis === 'course_fee');
    const url = `/api/keuangan/tagihan/${tg.id}/klaim`;
    const besok = await api('post', url, 'siswa', { jumlah: 1000, metode: 'tunai', tanggal: geser(todayJakarta(), 1) }).expect(400);
    expect(besok.body.error.details.tanggal).toBeTruthy();
    await api('post', url, 'siswa', { jumlah: 1000, metode: 'tunai', tanggal: '2026-02-31' }).expect(400);
    await api('post', url, 'siswa', { jumlah: 1000 }).expect(400);
    const id = (await api('post', url, 'siswa', { jumlah: 120000, metode: 'tunai' }).expect(201)).body.id;
    await api('get', `/api/keuangan/klaim/${id}/bukti`, 'front').expect(404);
    await api('post', `/api/keuangan/klaim/${id}/decide`, 'front', { decision: 'approve' }).expect(204);
    const k = (await api('get', '/api/keuangan/kwitansi', 'siswa')).body;
    expect(k.items.find((x: any) => x.tagihan_id === tg.id)).toMatchObject({ metode: 'tunai', jumlah: 120000, urut: 1, nomor: `${tg.nomor}-1`, sisa_setelah: 180000 });
  });
  it('kwitansi: siswa hanya miliknya, nomor tidak berubah saat pembayaran lama dicatat belakangan, tanggal masa depan ditolak', async () => {
    const a = await siswaBaru({ dibayar: 100000 });
    const lain = (await api('get', '/api/keuangan/kwitansi?pageSize=100', 'siswa')).body.items;
    expect(lain.length).toBeGreaterThan(0);
    expect(lain.every((x: any) => x.siswa_nama === lain[0].siswa_nama)).toBe(true);
    const tg = (await tagihanOf(a.siswa)).find((x) => x.jenis === 'course_fee');
    const bayar = (b: object) => api('post', `/api/keuangan/tagihan/${tg.id}/pembayaran`, 'front', { metode: 'tunai', ...b });
    await bayar({ jumlah: 1000, tanggal: geser(todayJakarta(), 1) }).expect(400);
    await bayar({ jumlah: 1000, tanggal: '2026-13-01' }).expect(400);
    await bayar({ jumlah: 100000 }).expect(201);
    await bayar({ jumlah: 50000, tanggal: geser(todayJakarta(), -3) }).expect(201);
    const p = (await api('get', `/api/keuangan/tagihan/${tg.id}`, 'front')).body.pembayaran;
    expect(p.map((x: any) => [x.urut, x.jumlah, x.sisa_setelah])).toEqual([[1, 100000, 200000], [2, 50000, 150000]]);
    expect((await api('get', `/api/keuangan/kwitansi?q=${tg.nomor}-2`, 'principal')).body.items).toHaveLength(1);
    expect((await api('get', '/api/keuangan/kwitansi?metode=qris', 'front')).body.items.every((x: any) => x.metode === 'qris')).toBe(true);
  });
});

describe('catatan diskon', () => {
  it('alasan diskon hanya terlihat staf; siswa tetap melihat potongannya', async () => {
    const s = await siswaBaru({ periode: bulan(0) });
    const token = (await loginAs(app, s.email)).token;
    const id = (await api('post', '/api/keuangan/tagihan', 'front', cf(s, bulan(2))).expect(201)).body.id as string;
    await api('post', `/api/keuangan/tagihan/${id}/diskon`, 'admin', { diskon: 50000, alasan: 'Keluarga karyawan' }).expect(204);
    for (const url of ['/api/keuangan/tagihan?pageSize=50', `/api/keuangan/tagihan/${id}`, '/api/keuangan/kwitansi']) {
      const r = await request(app).get(url).set(bearer(token)).expect(200);
      expect(r.text).not.toContain('Keluarga karyawan');
      expect(r.text).not.toContain('diskon_alasan');
    }
    const lihat = (await request(app).get(`/api/keuangan/tagihan/${id}`).set(bearer(token)).expect(200)).body;
    expect(lihat).toMatchObject({ diskon: 50000, jumlah: 250000, jumlah_kotor: 300000 });
    expect((await api('get', `/api/keuangan/tagihan/${id}`, 'front')).body.diskon_alasan).toBe('Keluarga karyawan');
    expect((await tagihanOf(s.siswa)).find((x) => x.id === id).diskon_alasan).toBe('Keluarga karyawan');
  });
});

describe('tanggal tagihan tidak sebelum tanggal daftar', () => {
  it('semua tagihan pertama jatuh tempo pada atau setelah hari daftar', async () => {
    const s = await siswaBaru({ dibayar: 0, periode: bulan(0) });
    const tg = await tagihanOf(s.siswa);
    expect(tg).toHaveLength(2);
    expect(tg.every((x) => x.jatuh_tempo >= todayJakarta())).toBe(true);
    expect((await api('get', `/api/keuangan/tagihan/${tg[0].id}`, 'front')).body.tanggal_daftar).toBe(todayJakarta());
  });
  it('jatuh tempo yang sudah lewat digeser 7 hari, yang belum lewat tetap', () => {
    expect(jatuhTempoWajar('2026-12-10', '2026-12-23')).toBe('2026-12-30');
    expect(jatuhTempoWajar('2026-12-10', '2026-12-10')).toBe('2026-12-10');
    expect(jatuhTempoWajar('2027-01-10', '2026-12-23')).toBe('2027-01-10');
  });
  it('bulan sebelum daftar ditolak saat persetujuan, tagihan bulanan, dan paket; bulan tidak valid ditolak', async () => {
    const d = await daftar({ bukti: png });
    const r = await putus(d.id, { periode: bulan(-1) }).expect(400);
    expect(r.body.error.details.periode).toBeTruthy();
    const s = await siswaBaru();
    for (const tipe of ['bulanan', 'paket4']) await api('post', '/api/keuangan/tagihan', 'front', cf(s, bulan(-1), tipe)).expect(400);
    await api('post', '/api/keuangan/tagihan', 'front', cf(s, '2027-13')).expect(400);
    await api('post', '/api/keuangan/tagihan', 'front', cf(s, bulan(2))).expect(201);
  });
  it('tagihan bulanan massal: diskon, gratis, dan nomor urut benar; paket, Placement Test, dan klik dua kali tidak menambah tagihan', async () => {
    const [biasa, diskon, gratis, paket, tes] = [await siswaBaru(), await siswaBaru(), await siswaBaru(), await siswaBaru({ periode: bulan(0) }), await siswaBaru()];
    const per = bulan(3);
    await db.query(`UPDATE enrollment SET diskon_cf = 50000, diskon_cf_alasan = 'Kakak adik' WHERE id = $1`, [diskon.enr]);
    await db.query(`UPDATE enrollment SET gratis = true WHERE id = $1`, [gratis.enr]);
    await db.query(`UPDATE enrollment SET level_id = (SELECT id FROM levels WHERE program_id = $2 AND nama = 'Placement Test') WHERE id = $1`, [tes.enr, prog]);
    await api('post', '/api/keuangan/tagihan', 'admin', cf(paket, bulan(2), 'paket4')).expect(201);
    const buat = () => api('post', '/api/keuangan/tagihan/generate-bulanan', 'admin', { periode: per }).expect(200);
    const hasil = (await Promise.all([buat(), buat()])).map((x) => x.body.dibuat as number);
    expect(Math.min(...hasil)).toBe(0);
    const isi = async (s: { siswa: string }) => (await tagihanOf(s.siswa)).filter((x) => x.jenis === 'course_fee' && x.periode_mulai === `${per}-01`);
    expect(await isi(biasa)).toMatchObject([{ jumlah_kotor: 300000, diskon: 0, diskon_alasan: null, jumlah: 300000, periode_bulan: 1, jatuh_tempo: `${per}-10`, status: 'belum_bayar' }]);
    expect((await isi(biasa))[0].nomor).toMatch(/^INV-\d{4}-\d{6}$/);
    expect(await isi(diskon)).toMatchObject([{ diskon: 50000, diskon_alasan: 'Kakak adik', jumlah: 250000 }]);
    expect(await isi(gratis)).toMatchObject([{ diskon: 300000, diskon_alasan: 'Gratis program', jumlah: 0, status: 'lunas' }]);
    expect(await isi(paket)).toEqual([]);
    expect(await isi(tes)).toEqual([]);
  });
  it('tagihan bulanan massal melewati siswa yang belum mendaftar pada bulan itu', async () => {
    const s = await siswaBaru();
    await db.query(`UPDATE registrasi SET created_at = now() - interval '70 days' WHERE id = $1`, [s.id]);
    const r = (await api('post', '/api/keuangan/tagihan/generate-bulanan', 'admin', { periode: bulan(-1) }).expect(200)).body;
    expect(r.dibuat).toBe(1);
    expect(r.dilewati).toBeGreaterThan(0);
  });
});

describe('ubah tagihan', () => {
  it('Admin mengubah jatuh tempo dan nominal dengan alasan; tercatat di audit log', async () => {
    const s = await siswaBaru({ dibayar: 0 });
    const tg = (await tagihanOf(s.siswa)).find((x) => x.jenis === 'course_fee');
    const ubah = (b: object, who = 'admin') => api('patch', `/api/keuangan/tagihan/${tg.id}`, who, b);
    const tempo = geser(todayJakarta(), 20);
    await ubah({ jatuh_tempo: tempo, alasan: 'x' }, 'front').expect(403);
    await ubah({ jatuh_tempo: tempo }).expect(400);
    await ubah({ alasan: 'x' }).expect(400);
    await ubah({ jumlah_kotor: 0, alasan: 'x' }).expect(400);
    expect((await ubah({ jatuh_tempo: geser(todayJakarta(), -1), alasan: 'x' }).expect(400)).body.error.details.jatuh_tempo).toBeTruthy();
    await ubah({ jatuh_tempo: tempo, jumlah_kotor: 280000, alasan: 'Salah tarif' }).expect(204);
    expect((await api('get', `/api/keuangan/tagihan/${tg.id}`, 'front')).body).toMatchObject({ jatuh_tempo: tempo, jumlah: 280000, sisa: 280000 });
    const [a] = await db.query<{ meta: any }>(`SELECT meta FROM audit_logs WHERE action = 'tagihan_ubah' AND entity_id = $1`, [tg.id]);
    expect(a!.meta).toMatchObject({ alasan: 'Salah tarif', sebelum: { nominal: 300000 }, sesudah: { nominal: 280000, jatuh_tempo: tempo } });
    await api('post', `/api/keuangan/tagihan/${tg.id}/diskon`, 'admin', { diskon: 100000, alasan: 'Promo' }).expect(204);
    await ubah({ jumlah_kotor: 90000, alasan: 'x' }).expect(400);
    // menunggu pemeriksaan, lalu sudah dibayar: terkunci
    t.siswa2 = (await loginAs(app, s.email)).token;
    const id = (await api('post', `/api/keuangan/tagihan/${tg.id}/klaim`, 'siswa2', { jumlah: 1000, metode: 'qris' }).expect(201)).body.id;
    await ubah({ jumlah_kotor: 200000, alasan: 'x' }).expect(409);
    await api('post', `/api/keuangan/klaim/${id}/decide`, 'front', { decision: 'approve' }).expect(204);
    await ubah({ jatuh_tempo: geser(todayJakarta(), 30), alasan: 'x' }).expect(409);
  });
  it('nominal paket terkunci, jatuh temponya boleh', async () => {
    const s = await siswaBaru();
    const id = (await api('post', '/api/keuangan/tagihan', 'front', cf(s, bulan(3), 'paket4')).expect(201)).body.id;
    await api('patch', `/api/keuangan/tagihan/${id}`, 'admin', { jumlah_kotor: 900000, alasan: 'x' }).expect(409);
    await api('patch', `/api/keuangan/tagihan/${id}`, 'admin', { jatuh_tempo: geser(todayJakarta(), 5), alasan: 'Permintaan wali' }).expect(204);
  });
});

describe('ringkasan daftar tagihan', () => {
  it('saringan terlambat dan totalnya', async () => {
    const s = await siswaBaru({ dibayar: 0 });
    await db.query(`UPDATE tagihan SET jatuh_tempo = $2::date WHERE siswa_id = $1 AND jenis = 'registrasi'`, [s.siswa, geser(todayJakarta(), -2)]);
    const r = (await api('get', `/api/keuangan/tagihan?siswa_id=${s.siswa}&status=terlambat`, 'front')).body;
    expect(r).toMatchObject({ total: 1, telat_n: 1, telat_sisa: 100000 });
  });
});

describe('diskon menurut status tagihan', () => {
  let sid = '';
  const buat = async (jumlah = 300000) => (await api('post', '/api/keuangan/tagihan', 'admin', { jenis: 'lainnya', siswa_id: sid, keterangan: 'Uji diskon', jumlah, jatuh_tempo: '2099-01-01' }).expect(201)).body.id as string;
  const lihat = async (id: string) => (await api('get', `/api/keuangan/tagihan/${id}`, 'admin').expect(200)).body;
  const diskon = (id: string, n: number) => api('post', `/api/keuangan/tagihan/${id}/diskon`, 'admin', { diskon: n, alasan: n ? 'Beasiswa' : '' });
  const bayar = (id: string, jumlah: number) => api('post', `/api/keuangan/tagihan/${id}/pembayaran`, 'front', { jumlah, metode: 'tunai' }).expect(201);
  beforeAll(async () => { sid = (await siswaBaru()).siswa; });

  it('belum dibayar: bebas; digratiskan (Rp 0): tetap bisa diubah', async () => {
    const id = await buat();
    await diskon(id, 300000).expect(204);
    expect(await lihat(id)).toMatchObject({ status: 'lunas', jumlah: 0, dibayar: 0 });
    await diskon(id, 50000).expect(204);
    await diskon(id, 0).expect(204);
    expect(await lihat(id)).toMatchObject({ status: 'belum_bayar', sisa: 300000 });
  });
  it('dibayar sebagian: paling banyak sebesar sisanya', async () => {
    const id = await buat();
    await bayar(id, 200000);
    expect(String((await diskon(id, 100001).expect(400)).body.error.details.diskon)).toContain('Rp 100.000');
    await diskon(id, 40000).expect(204);
    await diskon(id, 30000).expect(204);
    expect(await lihat(id)).toMatchObject({ status: 'sebagian', sisa: 70000 });
    await diskon(id, 100000).expect(204);
    expect(await lihat(id)).toMatchObject({ status: 'lunas', sisa: 0 });
  });
  it('lunas dibayar: ditambah, dikurangi, dan dihapus ditolak; setelah uang kembali bisa lagi', async () => {
    const id = await buat();
    await diskon(id, 50000).expect(204);
    await bayar(id, 250000);
    for (const n of [60000, 50000, 10000, 0]) await diskon(id, n).expect(409);
    expect(await lihat(id)).toMatchObject({ status: 'lunas', jumlah: 250000, diskon: 50000, sisa: 0 });
    const [p] = (await lihat(id)).pembayaran;
    const k = (await api('post', '/api/keuangan/koreksi', 'front', { pembayaran_id: p.id, jenis: 'uang_kembali', jumlah: 20000, cara: 'tunai', alasan: 'Berhak diskon' }).expect(201)).body.id;
    await diskon(id, 70000).expect(409); // koreksinya belum disetujui
    await api('post', `/api/keuangan/koreksi/${k}/decide`, 'admin', { decision: 'approve' }).expect(204);
    await diskon(id, 70001).expect(400);
    await diskon(id, 70000).expect(204);
    expect(await lihat(id)).toMatchObject({ status: 'lunas', jumlah: 230000, dibayar: 230000, sisa: 0 });
    await diskon(id, 0).expect(409);
  });
});
