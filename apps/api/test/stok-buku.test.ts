import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '@ecc/shared';
import { addUser, bearer, loginAs, setup } from './helpers';

/** Stock opname dan pembelian buku. Aturannya di docs/decisions.md bagian "Stock opname dan pembelian buku". */
let ctx: Awaited<ReturnType<typeof setup>>;
const t: Record<string, string> = {}, uid: Record<string, string> = {}, bk: Record<string, string> = {};
let ing = 0, bim = 0, siswa = '';
const api = (m: 'get' | 'post' | 'put' | 'patch', url: string, who: string, body?: object) => { const r = (request(ctx.app) as any)[m]('/api' + url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const one = async (sql: string, a: unknown[] = []) => (await ctx.db.query<any>(sql, a))[0];
const get = async (url: string, who: string) => (await api('get', url, who).expect(200)).body;
const stok = async (k: string) => (await one('SELECT stok FROM buku WHERE id = $1', [bk[k]])).stok as number;
const PERAN: Record<string, Role> = { sa: 'SA', admin: 'Admin', principal: 'Principal', hr: 'HRKeuangan', kp: 'KoorProgram', kb: 'KoorProgram', kl: 'KoorLevel', front: 'FrontOffice', staff: 'Staff', guru: 'Guru', ana: 'Siswa' };

beforeAll(async () => {
  ctx = await setup();
  const { db } = ctx;
  for (const [k, r] of Object.entries(PERAN)) uid[k] = await addUser(db, { email: `${k}@x.id`, roles: [r], name: k });
  ing = (await one(`SELECT id FROM programs WHERE code = 'inggris'`)).id; bim = (await one(`SELECT id FROM programs WHERE code = 'bimbel'`)).id;
  await db.query('INSERT INTO user_program (user_id, program_id) VALUES ($1,$2), ($3,$4)', [uid.kp, ing, uid.kb, bim]);
  await Promise.all(Object.keys(PERAN).map(async (k) => { t[k] = (await loginAs(ctx.app, `${k}@x.id`)).token; }));
  for (const [k, p, n] of [['a', ing, 10], ['b', ing, 5], ['c', ing, 0], ['x', bim, 7]] as const) {
    const l = await one(`SELECT id FROM levels WHERE program_id = $1 AND status = 'approved' AND nama <> 'Placement Test' LIMIT 1`, [p]);
    bk[k] = (await one(`INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, status, program_id, level_id) VALUES ($1,'Uji',50000,$2,$3,'approved',$4,$5) RETURNING id`, [`Buku ${k}`, k === 'c' ? null : 30000, n, p, l.id])).id;
  }
  siswa = (await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, status, user_id) VALUES ('S-1','Ana','2012-01-01','ana@s.id','active',$1) RETURNING id`, [uid.ana])).id;
});
const jual = (k: string, qty = 1) => api('post', '/keuangan/tagihan', 'front', { jenis: 'buku', siswa_id: siswa, items: [{ buku_id: bk[k], qty }] }).expect(201);

describe('stock opname', () => {
  const mulai = async (who: string, program_id = ing) => (await api('post', '/opname-buku', who, { program_id }).expect(201)).body.id as string;
  const hitung = (id: string, k: string, stok_fisik: number | null, who = 'staff') => api('put', `/opname-buku/${id}/item/${bk[k]}`, who, { stok_fisik });
  const alasan = (id: string, k: string, isi: string, who = 'staff') => api('put', `/opname-buku/${id}/item/${bk[k]}`, who, { alasan: isi });
  const ajukan = (id: string, who = 'staff', x: object = {}) => api('post', `/opname-buku/${id}/ajukan`, who, x);
  const putus = (id: string, who: string, x: object = { decision: 'approve' }) => api('post', `/opname-buku/${id}/decide`, who, x);

  it('hanya Staff, Koordinator Program, Admin, dan SA yang menghitung, koordinator di programnya saja', async () => {
    for (const k of ['kl', 'front', 'guru', 'ana', 'hr']) { await api('get', '/opname-buku', k).expect(403); await api('post', '/opname-buku', k, { program_id: ing }).expect(403); }
    await api('get', '/opname-buku', 'principal').expect(200);
    await api('post', '/opname-buku', 'principal', { program_id: ing }).expect(403);
    await api('post', '/opname-buku', 'kb', { program_id: ing }).expect(400);
    await api('post', '/opname-buku', 'admin', { program_id: 99 }).expect(400);
  });

  it('selisih diterapkan setelah disetujui, dan penjualan selagi menunggu tetap dihitung', async () => {
    const id = await mulai('staff');
    await api('post', '/opname-buku', 'admin', { program_id: ing }).expect(409); // satu berjalan per program
    await api('get', `/opname-buku/${id}`, 'kb').expect(404);
    await ajukan(id).expect(409); // belum ada yang dihitung
    await hitung(id, 'x', 1).expect(404); // buku program lain
    await hitung(id, 'a', -1).expect(400); await hitung(id, 'a', 1.5).expect(400);
    await jual('a'); // stok 9
    expect((await hitung(id, 'a', 8).expect(200)).body.item).toMatchObject({ stok_sistem: 9, stok_fisik: 8, selisih: -1, alasan: null, dihitung_oleh: 'staff' });
    await jual('a'); // stok 8, terjual sesudah dihitung
    await hitung(id, 'b', 5).expect(200);
    await alasan(id, 'b', 'Rusak').expect(409); // tidak berbeda
    expect((await ajukan(id).expect(400)).body.error.details.alasan[0]).toContain('1 judul');
    expect((await alasan(id, 'a', 'Hilang').expect(200)).body.item).toMatchObject({ stok_sistem: 9, alasan: 'Hilang' }); // hitungannya tidak bergeser
    expect((await ajukan(id).expect(200)).body.status).toBe('pending');
    await hitung(id, 'a', 9).expect(409);
    expect(await stok('a')).toBe(8);
    for (const [k, n] of [['kp', 1], ['kb', 0], ['admin', 1], ['staff', 0], ['hr', 0]] as const) expect((await get('/dashboard/antrean', k)).stok_opname, k).toBe(n);
    for (const k of ['staff', 'hr', 'front']) await putus(id, k).expect(403);
    await putus(id, 'kb').expect(404);
    await putus(id, 'kp').expect(204); await putus(id, 'admin').expect(409);
    expect([await stok('a'), await stok('b'), await stok('c')]).toEqual([7, 5, 0]);
    const d = await get(`/opname-buku/${id}`, 'principal');
    expect(d).toMatchObject({ status: 'selesai', dihitung: 2, beda: 1, lebih: 0, kurang: 1, boleh_putus: false, boleh_hitung: false, boleh_batal: false });
    expect(d.items.map((x: any) => x.judul)).toEqual(['Buku a', 'Buku b']); // yang tidak dihitung tidak berubah dan tidak disebut
  });

  it('dikembalikan untuk dihitung ulang, lalu disetujui koordinator yang menghitungnya sendiri', async () => {
    const id = await mulai('kp');
    await hitung(id, 'c', 20, 'kp').expect(200); await hitung(id, 'b', 6, 'kp').expect(200);
    expect((await ajukan(id, 'kp', { alasan: 'Stok awal' }).expect(200)).body.status).toBe('pending');
    await putus(id, 'principal', { decision: 'reject' }).expect(400);
    await putus(id, 'principal', { decision: 'reject', reason: 'Hitung lagi buku b' }).expect(204);
    expect(await get(`/opname-buku/${id}`, 'kp')).toMatchObject({ status: 'draft', alasan: 'Hitung lagi buku b', boleh_hitung: true });
    expect((await hitung(id, 'b', 5, 'kp').expect(200)).body.item).toMatchObject({ selisih: 0, alasan: null });
    await hitung(id, 'a', 1, 'kp').expect(200); await hitung(id, 'a', null, 'kp').expect(200); // batal dihitung
    await ajukan(id, 'kp').expect(200);
    expect((await get('/opname-buku/bisa-disetujui', 'kp')).items).toMatchObject([{ id, ket: '1 judul berbeda, lebih 20 dan kurang 0 buku' }]);
    expect((await api('post', '/opname-buku/setujui-banyak', 'kp', { ids: [id] })).body).toEqual({ disetujui: 1, gagal: [] });
    expect([await stok('a'), await stok('b'), await stok('c')]).toEqual([7, 5, 20]);
  });

  it('semua cocok langsung selesai; yang dibatalkan tidak mengubah stok', async () => {
    const id = await mulai('staff'); await hitung(id, 'b', 5).expect(200);
    expect((await ajukan(id).expect(200)).body.status).toBe('selesai');
    const dua = await mulai('staff'); await hitung(dua, 'b', 1).expect(200); await ajukan(dua, 'staff', { alasan: 'Hilang' }).expect(200);
    await api('post', `/opname-buku/${dua}/cancel`, 'principal').expect(403);
    await api('post', `/opname-buku/${dua}/cancel`, 'staff').expect(204); await api('post', `/opname-buku/${dua}/cancel`, 'staff').expect(409);
    await putus(dua, 'admin').expect(409);
    expect(await stok('b')).toBe(5);
  });

  it('hasil di bawah 0 dan pengajuan stok lama yang menunggu ditolak dengan jelas', async () => {
    const id = await mulai('staff'); await hitung(id, 'b', 0).expect(200); await ajukan(id, 'staff', { alasan: 'Hilang' }).expect(200);
    await ctx.db.query('UPDATE buku SET stok = 2 WHERE id = $1', [bk.b]);
    expect((await putus(id, 'admin').expect(409)).body.error.message).toContain('Buku b');
    expect(await stok('b')).toBe(2);
    await api('post', `/opname-buku/${id}/cancel`, 'admin').expect(204);
    await ctx.db.query('UPDATE buku SET stok = 5 WHERE id = $1', [bk.b]);
    await ctx.db.query(`INSERT INTO approval_requests (entity_type, entity_id, action, summary, payload_before, payload_after, requested_by) VALUES ('buku',$1,'update','Buku b','{"stok":5}','{"stok":6}',$2)`, [bk.b, uid.staff]);
    const lagi = await mulai('staff'); await hitung(lagi, 'b', 6).expect(409); await hitung(lagi, 'a', 7).expect(200);
    await api('post', `/opname-buku/${lagi}/cancel`, 'staff').expect(204);
    await ctx.db.query('DELETE FROM approval_requests WHERE entity_id = $1', [bk.b]);
  });
});

describe('pembelian buku', () => {
  const beli = (who: string, x: object = {}) => api('post', '/pembelian-buku', who, { program_id: ing, pemasok: 'Erlangga', sumber: 'rekening', biaya_lain: 20000, items: [{ buku_id: bk.b, qty: 10, harga: 31000 }, { buku_id: bk.c, qty: 4, harga: 40000 }], ...x });
  const terima = (id: string, who: string, items: [string, number][], x: object = {}) => api('post', `/pembelian-buku/${id}/terima`, who, { items: items.map(([k, qty]) => ({ buku_id: bk[k], qty })), ...x });
  const setuju = (pengeluaran: string, who = 'hr') => api('post', `/pengeluaran/${pengeluaran}/decide`, who, { decision: 'approve' });
  let id = '', uang = '';

  it('diajukan koordinator untuk programnya; isian diperiksa; totalnya menjadi satu pengeluaran', async () => {
    for (const k of ['staff', 'front', 'hr', 'principal', 'kl', 'guru', 'ana']) await beli(k).expect(403);
    for (const k of ['front', 'kl', 'guru', 'ana']) await api('get', '/pembelian-buku', k).expect(403);
    await beli('kb').expect(400); // program lain
    await beli('kp', { items: [] }).expect(400); await beli('kp', { items: [{ buku_id: bk.x, qty: 1, harga: 1 }] }).expect(400);
    await beli('kp', { items: [{ buku_id: bk.b, qty: 1, harga: 1 }, { buku_id: bk.b, qty: 1, harga: 1 }] }).expect(400);
    await beli('kp', { biaya_lain: 0, items: [{ buku_id: bk.b, qty: 1, harga: 0 }] }).expect(400);
    await api('post', '/pengeluaran', 'kp', { kategori: 'buku', jumlah: 1000, sumber: 'loket', keterangan: 'Buku tulis', program_id: ing }).expect(400);
    expect((await get('/pembelian-buku/pilihan', 'kp')).items.map((x: any) => x.judul)).toEqual(['Buku b', 'Buku a', 'Buku c']);
    ({ id, pengeluaran_id: uang } = (await beli('kp').expect(201)).body);
    expect(await get(`/pembelian-buku/${id}`, 'kp')).toMatchObject({ status: 'menunggu', jumlah: 490000, dipesan: 14, diterima: 0, boleh_terima: false, boleh_batal: true, pemasok: 'Erlangga' });
    const p = await get(`/pengeluaran/${uang}`, 'hr');
    expect(p).toMatchObject({ kategori: 'buku', jumlah: 490000, status: 'pending', pembelian: { biaya_lain: 20000 } });
    expect(p.pembelian.items).toHaveLength(2);
  });

  it('buku datang sebagian menambah stok dan harga beli; tidak sebelum disetujui dan tidak lebih dari pesanan', async () => {
    await terima(id, 'staff', [['b', 1]]).expect(409);
    await setuju(uang, 'kp').expect(403); await setuju(uang).expect(204);
    await terima(id, 'kb', [['b', 1]]).expect(404); await terima(id, 'principal', [['b', 1]]).expect(403); await terima(id, 'hr', [['b', 1]]).expect(403);
    await terima(id, 'staff', [['b', 11]]).expect(400); await terima(id, 'staff', [['a', 1]]).expect(400); await terima(id, 'staff', [['b', 1]], { tanggal: '2099-01-01' }).expect(400);
    expect(await stok('b')).toBe(5);
    await terima(id, 'staff', [['b', 6], ['c', 4]]).expect(201);
    expect([await stok('b'), await stok('c')]).toEqual([11, 24]);
    expect((await ctx.db.query(`SELECT judul, harga_beli::int AS h FROM buku WHERE program_id = $1 AND judul LIKE 'Buku _' ORDER BY judul`, [ing]))).toEqual([{ judul: 'Buku a', h: 30000 }, { judul: 'Buku b', h: 31000 }, { judul: 'Buku c', h: 40000 }]);
    const s = await get(`/pembelian-buku/${id}`, 'staff');
    expect(s).toMatchObject({ status: 'sebagian', diterima: 10, boleh_terima: true, boleh_tutup: false });
    expect(JSON.stringify(s)).not.toMatch(/harga|jumlah|biaya|490000/); // Staff tidak melihat uangnya
    expect(JSON.stringify((await get('/pembelian-buku', 'staff')).items)).not.toMatch(/jumlah|biaya/);
    await terima(id, 'kp', [['b', 5]]).expect(400);
    // bukunya sudah masuk stok, jadi uangnya tidak bisa dibatalkan begitu saja
    await api('post', `/pengeluaran/${uang}/cancel`, 'kp', { alasan: 'Tidak jadi' }).expect(409);
  });

  it('salah catat dibatalkan, kecuali stoknya sudah dihitung ulang atau terjual', async () => {
    await terima(id, 'kp', [['b', 4]]).expect(201);
    let d = await get(`/pembelian-buku/${id}`, 'kp'); expect(d).toMatchObject({ status: 'diterima', boleh_terima: false });
    const [pertama, kedua] = d.penerimaan.map((x: any) => x.id);
    const batal = (tid: string, who = 'kp', x: object = { alasan: 'Salah ketik' }) => api('post', `/pembelian-buku/${id}/terima/${tid}/batal`, who, x);
    await batal(kedua, 'staff').expect(403); await batal(kedua, 'kp', {}).expect(400);
    await batal(kedua).expect(204); await batal(kedua).expect(409);
    expect(await stok('b')).toBe(11);
    expect((await get(`/pembelian-buku/${id}`, 'kp')).status).toBe('sebagian');
    await ctx.db.query('UPDATE buku SET stok = 3 WHERE id = $1', [bk.b]);
    expect((await batal(pertama).expect(409)).body.error.message).toContain('Buku b');
    expect(await stok('c')).toBe(24); // tidak setengah jalan
    await ctx.db.query('UPDATE buku SET stok = 11 WHERE id = $1', [bk.b]);
    const o = (await api('post', '/opname-buku', 'staff', { program_id: ing }).expect(201)).body.id;
    expect((await get(`/opname-buku/${o}`, 'staff')).pembelian_ditunggu).toBe(1);
    await api('put', `/opname-buku/${o}/item/${bk.c}`, 'staff', { stok_fisik: 24 }).expect(200);
    expect((await batal(pertama).expect(409)).body.error.message).toContain('stock opname');
    await api('post', `/opname-buku/${o}/cancel`, 'staff').expect(204);
  });

  it('sisa yang tidak datang ditutup; setelah itu tidak bisa diterima', async () => {
    await api('post', `/pembelian-buku/${id}/tutup`, 'staff', { alasan: 'Habis di penerbit' }).expect(403);
    await api('post', `/pembelian-buku/${id}/tutup`, 'kp', { alasan: 'Habis di penerbit' }).expect(204);
    await terima(id, 'kp', [['b', 1]]).expect(409);
    expect((await get('/pembelian-buku?status=ditutup', 'hr')).items).toMatchObject([{ id, status: 'ditutup', ditutup_alasan: 'Habis di penerbit' }]);
  });

  it('dibatalkan pengajunya atau ditolak: tidak bisa diterima', async () => {
    const x = (await beli('kp').expect(201)).body;
    await api('post', `/pengeluaran/${x.pengeluaran_id}/cancel`, 'kp', {}).expect(204);
    expect((await get(`/pembelian-buku/${x.id}`, 'kp')).status).toBe('batal'); await terima(x.id, 'kp', [['b', 1]]).expect(409);
    const y = (await beli('admin').expect(201)).body;
    await api('post', `/pengeluaran/${y.pengeluaran_id}/decide`, 'principal', { decision: 'reject', reason: 'Belum perlu' }).expect(204);
    expect(await get(`/pembelian-buku/${y.id}`, 'kp')).toMatchObject({ status: 'ditolak', alasan: 'Belum perlu' });
    expect((await get('/pembelian-buku', 'kb')).items).toEqual([]);
    expect((await get('/pembelian-buku?q=erlangga', 'kp')).total).toBe(3);
  });
});
