import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '@ecc/shared';
import { addUser, bearer, loginAs, setup } from './helpers';

/** Menambah program ke siswa lama: jadwal, biaya kursus, buku, diskon, dan uangnya tersimpan sekaligus. */
let ctx: Awaited<ReturnType<typeof setup>>;
const t: Record<string, string> = {}, bk: Record<string, string> = {};
let ing = 0, bim = 0, A = '', B = '', P = '', jadwal = '', sid = '', n = 0;
const api = (m: 'get' | 'post', url: string, who: string, body?: object) => { const r = (request(ctx.app) as any)[m]('/api' + url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const one = async (sql: string, a: unknown[] = []) => (await ctx.db.query<any>(sql, a))[0];
const tambah = (who: string, x: object = {}) => api('post', `/siswa/${sid}/enrollments`, who, { program_id: bim, level_id: B, ...x });
const tagihan = () => ctx.db.query<any>(`SELECT jenis, jumlah::int AS jumlah, diskon::int AS diskon, periode_bulan AS bulan, (SELECT coalesce(sum(jumlah), 0)::int FROM pembayaran p WHERE p.tagihan_id = t.id) AS dibayar FROM tagihan t WHERE siswa_id = $1 ORDER BY jenis DESC, jumlah`, [sid]);
const kosong = async () => { expect(await tagihan()).toEqual([]); expect((await one('SELECT count(*)::int AS n FROM enrollment WHERE siswa_id = $1', [sid])).n).toBe(1); };

beforeAll(async () => {
  ctx = await setup();
  const { db } = ctx;
  ing = (await one(`SELECT id FROM programs WHERE code = 'inggris'`)).id; bim = (await one(`SELECT id FROM programs WHERE code = 'bimbel'`)).id;
  const level = async (nama: string, p: number) => (await one(`INSERT INTO levels (program_id, nama, urutan, status) VALUES ($1,$2,900,'approved') RETURNING id`, [p, nama])).id as string;
  A = await level('Level A', ing); B = await level('Level B', bim);
  P = (await one(`SELECT id FROM levels WHERE program_id = $1 AND nama = 'Placement Test'`, [ing]))?.id ?? await level('Placement Test', ing);
  await db.query(`INSERT INTO tarif (program_id, level_id, tipe, harga) VALUES ($1,$2,'bulanan',200000),($1,$2,'paket',180000) ON CONFLICT DO NOTHING`, [bim, B]).catch(() => db.query(`INSERT INTO tarif (program_id, level_id, tipe, harga) VALUES ($1,$2,'bulanan',200000)`, [bim, B]));
  for (const [k, r] of Object.entries({ admin: 'Admin', front: 'FrontOffice', staff: 'Staff', kp: 'KoorProgram', kpb: 'KoorProgram', guru: 'Guru' } as Record<string, Role>)) {
    const id = await addUser(db, { email: `${k}@x.id`, roles: [r], name: k });
    if (r === 'KoorProgram') await db.query('INSERT INTO user_program (user_id, program_id) VALUES ($1,$2)', [id, k === 'kp' ? ing : bim]);
    t[k] = (await loginAs(ctx.app, `${k}@x.id`)).token;
  }
  const g = (await one(`INSERT INTO guru (nama, email, status, program_ids) VALUES ('G','g@x.id','approved',$1) RETURNING id`, [[bim]])).id, r = (await one(`INSERT INTO ruang (kode) VALUES ('R1') RETURNING id`)).id;
  jadwal = (await one(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,1,'13:00','14:00','2020-01-01','2099-12-31','approved') RETURNING id`, [bim, B, g, r])).id;
  for (const [k, stok] of [['satu', 50], ['dua', 50], ['habis', 0]] as const) bk[k] = (await one(`INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, status, program_id, level_id) VALUES ($1,'Uji',50000,30000,$2,'approved',$3,$4) RETURNING id`, [`Buku ${k}`, stok, bim, B])).id;
});
beforeEach(async () => {
  n++;
  sid = (await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, hp) VALUES ($1,$2,'2000-01-01',$3,'0812345678') RETURNING id`, [`T-${n}`, `Siswa ${n}`, `s${n}@x.id`])).id;
  await ctx.db.query('INSERT INTO enrollment (siswa_id, program_id, level_id) VALUES ($1,$2,$3)', [sid, ing, A]);
});

describe('tambah program', () => {
  it('rinciannya tanpa biaya registrasi, dengan jadwal dan stok; hanya program yang dipegang', async () => {
    const url = `/siswa/${sid}/program-baru?program_id=${bim}&level_id=${B}`;
    const r = (await api('get', url, 'front').expect(200)).body;
    expect(r).toMatchObject({ biaya_registrasi: 0, buku_dimiliki: [], items: [{ course_fee: 200000, tipe: 'bulanan' }] });
    expect(r.items[0].buku.map((b: any) => [b.judul, b.stok])).toEqual([['Buku dua', 50], ['Buku habis', 0], ['Buku satu', 50]]);
    expect(r.items[0].jadwal.map((j: any) => j.id)).toEqual([jadwal]);
    for (const w of ['staff', 'admin']) await api('get', url, w).expect(200);
    await api('get', url, 'kp').expect(403);
    await api('get', url, 'guru').expect(403);
  });
  it('biaya kursus dan buku langsung ditagih, diskon melekat, uangnya dibagi', async () => {
    const r = (await tambah('front', { jadwal_ids: [jadwal], buku: [{ buku_id: bk.satu, pilihan: 'beli' }, { buku_id: bk.dua, pilihan: 'tidak' }], diskon: { nominal: 20000, alasan: 'Saudara' }, dibayar: 200000, metode: 'qris' }).expect(201)).body;
    expect(r).toMatchObject({ tagihan_baru: 2, peringatan: [] });
    expect(await tagihan()).toEqual([{ jenis: 'course_fee', jumlah: 180000, diskon: 20000, bulan: 1, dibayar: 180000 }, { jenis: 'buku', jumlah: 50000, diskon: 0, bulan: null, dibayar: 20000 }]);
    expect(await one('SELECT diskon_cf::int AS d, (SELECT count(*)::int FROM enrollment_jadwal j WHERE j.enrollment_id = e.id) AS j FROM enrollment e WHERE id = $1', [r.id])).toEqual({ d: 20000, j: 1 });
    await tambah('front').expect(409);
    // buku yang sudah ditagihkan tidak ditawarkan lagi
    await ctx.db.query(`UPDATE enrollment SET status = 'berhenti' WHERE id = $1`, [r.id]);
    const d = (await api('get', `/siswa/${sid}/program-baru?program_id=${bim}&level_id=${B}`, 'front')).body;
    expect([d.buku_dimiliki, d.items[0].buku.length]).toEqual([['Buku satu'], 2]);
  });
  it('tanpa uang tagihannya terbuka, juga saat ditambahkan Staff', async () => {
    await tambah('staff', { buku: [{ buku_id: bk.satu, pilihan: 'beli' }] }).expect(201);
    expect((await tagihan()).map((x) => [x.jenis, x.jumlah, x.dibayar])).toEqual([['course_fee', 200000, 0], ['buku', 50000, 0]]);
  });
  it('buku gratis perlu hak dan alasan; Staff tidak memberi diskon atau mencatat uang', async () => {
    const gratis = { buku: [{ buku_id: bk.satu, pilihan: 'gratis' }], buku_alasan: 'Beasiswa' };
    await tambah('staff', gratis).expect(403);
    await tambah('staff', { diskon: { nominal: 1000, alasan: 'x' } }).expect(403);
    await tambah('staff', { dibayar: 1000, metode: 'tunai' }).expect(403);
    await tambah('admin', { buku: gratis.buku }).expect(400);
    await tambah('front', { diskon: { nominal: 1000 } }).expect(400);
    await tambah('front', { dibayar: 1000 }).expect(400);
    await kosong();
    await tambah('admin', gratis).expect(201);
    expect((await tagihan()).map((x) => [x.jenis, x.jumlah])).toEqual([['course_fee', 200000], ['buku', 0]]);
  });
  it('stok habis, kelebihan bayar, atau buku level lain: tidak ada yang tersimpan', async () => {
    await tambah('front', { buku: [{ buku_id: bk.habis, pilihan: 'beli' }] }).expect(409);
    await tambah('front', { dibayar: 200001, metode: 'tunai' }).expect(400);
    await tambah('front', { tipe: 'privat' }).expect(400);
    await api('post', `/siswa/${sid}/enrollments`, 'front', { program_id: bim, level_id: B, buku: [{ buku_id: '00000000-0000-4000-8000-000000000000', pilihan: 'beli' }] }).expect(400);
    await kosong();
  });
  it('dua klik bersamaan hanya menagih sekali', async () => {
    const r = await Promise.all([tambah('front'), tambah('front')]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
    expect(await tagihan()).toHaveLength(1);
  });
  it('siswa cuti: programnya ditambah, biaya kursus bulan itu tidak dibuat dan diberitahukan', async () => {
    const bulan = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 7);
    await ctx.db.query(`INSERT INTO cuti_siswa (siswa_id, bulan_mulai, lama, tanggal_mulai, alasan, status) VALUES ($1,$2::date,2,$2::date,'x','approved')`, [sid, `${bulan}-01`]);
    const r = (await tambah('front', { periode: bulan }).expect(201)).body;
    expect(r.tagihan_baru).toBe(0);
    expect(r.peringatan.join()).toMatch(/cuti/);
  });
  it('Placement Test belum ditagih', async () => {
    await ctx.db.query(`UPDATE enrollment SET status = 'berhenti' WHERE siswa_id = $1`, [sid]);
    const r = (await api('post', `/siswa/${sid}/enrollments`, 'front', { program_id: ing, level_id: P }).expect(201)).body;
    expect(r).toMatchObject({ tagihan_baru: 0, peringatan: [] });
  });
});
