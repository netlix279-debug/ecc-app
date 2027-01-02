import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app'];
let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {};
let progInggris = 0, progCoding = 0, lvBeginner = '', lvDasar = '', jadwalId = '', guruId = '';

const api = (m: 'get' | 'post' | 'patch' | 'put' | 'delete', url: string, who: string, body?: object) => {
  const r = (request(app) as any)[m](url).set(bearer(t[who]!));
  return body ? r.send(body) : r;
};
const png = { nama: 'bukti.png', tipe: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64') };
const dewasa = (n: number, extra: object = {}) => ({
  nama: `Siswa ${'abcdefghij'[n % 10]}${'klmnopqrst'[Math.floor(n / 10) % 10]}`, alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', jenis_kelamin: 'L', email: `siswa${n}@x.id`, hp: '08111111111', password: PASSWORD, metode: 'transfer',
  programs: [{ program_id: progInggris, level_id: lvBeginner }], ...extra,
});

/** Beginner punya jadwal aktif di fixture; yang lain dikirim kosong (tentukan nanti). */
const jadwalUji = () => [{ program_id: progInggris, jadwal_ids: [jadwalId] }, { program_id: progCoding, jadwal_ids: [] }];

async function daftarDanSetujui(n: number, extra: object = {}) {
  const reg = await request(app).post('/api/public/registrasi').send(dewasa(n, { bukti: png, ...extra }));
  expect(reg.status).toBe(201);
  const list = (await api('get', `/api/registrasi?q=siswa${n}@x.id`, 'staff')).body.items;
  await api('post', `/api/registrasi/${list[0].id}/decide`, 'admin', { decision: 'approve', jadwal: jadwalUji() }).expect(204);
  return (await api('get', `/api/siswa?q=siswa${n}@x.id`, 'admin')).body.items[0] as { id: string };
}

beforeAll(async () => {
  ({ app, db } = await setup());
  for (const [k, roles] of Object.entries({ sa: ['SA'], admin: ['Admin'], admin2: ['Admin'], staff: ['Staff'], principal: ['Principal'], front: ['FrontOffice'], guru: ['Guru'], guru2: ['Guru'] }))
    await addUser(db, { email: `${k}@x.id`, roles: roles as any });
  for (const k of ['sa', 'admin', 'admin2', 'staff', 'principal', 'front', 'guru', 'guru2']) t[k] = (await loginAs(app, `${k}@x.id`)).token;
  const pr = (await request(app).get('/api/public/info')).body;
  progInggris = pr.programs.find((p: any) => p.code === 'inggris').id;
  progCoding = pr.programs.find((p: any) => p.code === 'coding').id;
  lvBeginner = pr.levels.find((l: any) => l.nama === 'Beginner').id;
  lvDasar = pr.levels.find((l: any) => l.nama === 'Dasar').id;
  // guru + jadwal Senin (hari 1), periode mencakup Senin 2026-06-01
  const [g] = await db.query<{ id: string }>(`INSERT INTO guru (nama, email, status, user_id) VALUES ('Bu Guru','guru@x.id','approved',(SELECT id FROM users WHERE email='guru@x.id')) RETURNING id`);
  guruId = g!.id;
  await db.query(`INSERT INTO guru (nama, email, status, user_id) VALUES ('Pak Dua','guru2@x.id','approved',(SELECT id FROM users WHERE email='guru2@x.id'))`);
  const [rg] = await db.query<{ id: string }>(`INSERT INTO ruang (kode) VALUES ('A1') RETURNING id`);
  const [j] = await db.query<{ id: string }>(
    `INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status)
     VALUES ($1,$2,$3,$4,1,'09:00','10:00','2026-01-01','2099-12-31','approved') RETURNING id`, [progInggris, lvBeginner, guruId, rg!.id]);
  jadwalId = j!.id;
});

describe('registrasi publik', () => {
  it('info publik tidak butuh login dan hanya berisi level approved', async () => {
    const r = await request(app).get('/api/public/info').expect(200);
    expect(r.body.programs.length).toBe(3);
    expect(r.body.biaya_registrasi).toBe(0);
  });
  it('siswa di bawah 18 wajib data wali; password wajib', async () => {
    const minor = dewasa(1, { tgl_lahir: new Date(Date.now() - 10 * 365.25 * 864e5).toISOString().slice(0, 10) });
    await request(app).post('/api/public/registrasi').send(minor).expect(400);
    await request(app).post('/api/public/registrasi').send({ ...minor, wali_nama: 'Ibu', wali_hp: '0822222222', wali_hubungan: 'Orang tua' }).expect(201);
    const { password: _p, ...nopw } = dewasa(2);
    await request(app).post('/api/public/registrasi').send(nopw).expect(400);
  });
  it('pendaftar dewasa wajib HP; level Placement Test tersedia', async () => {
    const { hp: _h, ...tanpaHp } = dewasa(151);
    const e2 = await request(app).post('/api/public/registrasi').send(tanpaHp).expect(400);
    expect(e2.body.error.details.hp).toBeTruthy();
    const info = (await request(app).get('/api/public/info')).body;
    const pl = info.levels.find((l: any) => l.nama === 'Placement Test' && l.program_id === progInggris);
    expect(pl).toBeTruthy();
    await request(app).post('/api/public/registrasi').send(dewasa(152, { programs: [{ program_id: progInggris, level_id: pl.id }] })).expect(201);
  });
  it('pendaftaran ganda, level tidak cocok program, dan file palsu ditolak', async () => {
    await request(app).post('/api/public/registrasi').send(dewasa(152)).expect(409);
    await request(app).post('/api/public/registrasi').send(dewasa(3, { programs: [{ program_id: progCoding, level_id: lvBeginner }] })).expect(400);
    await request(app).post('/api/public/registrasi').send(dewasa(3, { bukti: { ...png, data: Buffer.from('bukan gambar sama sekali').toString('base64') } })).expect(400);
  });
  it('status bisa dicek dengan kode + email, tanpa membocorkan data lain', async () => {
    const reg = await request(app).post('/api/public/registrasi').send(dewasa(4)).expect(201);
    const ok = await request(app).post('/api/public/registrasi/status').send({ kode: reg.body.kode, email: 'siswa4@x.id' }).expect(200);
    expect(ok.body.status).toBe('pending');
    expect(ok.body.id).toBeUndefined();
    await request(app).post('/api/public/registrasi/status').send({ kode: reg.body.kode, email: 'orang@x.id' }).expect(404);
  });
});

describe('approval registrasi', () => {
  it('biaya > 0: approve butuh bukti, kecuali dibebaskan; hanya Admin/SA yang memutuskan', async () => {
    await api('put', '/api/registrasi/settings/all', 'admin', { biaya_registrasi: 150000, info_pembayaran: 'QRIS ECC' }).expect(204);
    await api('put', '/api/registrasi/settings/all', 'staff', { biaya_registrasi: 1, info_pembayaran: '' }).expect(403);
    expect((await request(app).get('/api/public/info')).body.biaya_registrasi).toBe(150000);
    const reg = await request(app).post('/api/public/registrasi').send(dewasa(5)).expect(201);
    const row = (await api('get', '/api/registrasi?q=siswa5@x.id', 'staff')).body.items[0];
    expect(row).toMatchObject({ has_bukti: false, perlu_bukti: true }); // Staff tidak melihat nominalnya
    expect('biaya' in row).toBe(false);
    await api('post', `/api/registrasi/${row.id}/decide`, 'staff', { decision: 'approve' }).expect(403);
    await api('post', `/api/registrasi/${row.id}/decide`, 'admin', { decision: 'approve' }).expect(409);
    await request(app).post('/api/public/registrasi/bukti').send({ kode: reg.body.kode, email: 'siswa5@x.id', bukti: png }).expect(204);
    await api('get', `/api/registrasi/${row.id}/bukti`, 'admin').expect(200).expect('Content-Type', /image\/png/);
    await api('post', `/api/registrasi/${row.id}/decide`, 'admin', { decision: 'approve', jadwal: jadwalUji() }).expect(204);
    await api('put', '/api/registrasi/settings/all', 'admin', { biaya_registrasi: 0, info_pembayaran: '' }).expect(204);
  });
  it('dibebaskan Admin: tanpa bukti boleh. Siswa + akun + enrollment terbentuk, bisa login', async () => {
    await api('put', '/api/registrasi/settings/all', 'admin', { biaya_registrasi: 100000, info_pembayaran: '' }).expect(204);
    await request(app).post('/api/public/registrasi').send(dewasa(6)).expect(201);
    const row = (await api('get', '/api/registrasi?q=siswa6@x.id', 'staff')).body.items[0];
    await api('post', `/api/registrasi/${row.id}/decide`, 'admin', { decision: 'approve', waive: true, jadwal: jadwalUji() }).expect(204);
    const s = (await api('get', '/api/siswa?q=siswa6@x.id', 'admin')).body.items[0];
    expect(s.no_induk).toMatch(/^ECC\d{8}$/);
    expect(s.punya_akun).toBe(true);
    expect(s.program_aktif).toContain('Bahasa Inggris');
    expect((await loginAs(app, 'siswa6@x.id')).res.status).toBe(200);
    await api('post', `/api/registrasi/${row.id}/decide`, 'admin', { decision: 'approve' }).expect(409);
    await api('put', '/api/registrasi/settings/all', 'admin', { biaya_registrasi: 0, info_pembayaran: '' }).expect(204);
  });
  it('tolak wajib alasan; revisi lalu bukti baru mengembalikan ke pending; password dibuang saat ditolak', async () => {
    await request(app).post('/api/public/registrasi').send(dewasa(7)).expect(201);
    const row = (await api('get', '/api/registrasi?q=siswa7@x.id', 'staff')).body.items[0];
    await api('post', `/api/registrasi/${row.id}/decide`, 'admin', { decision: 'reject' }).expect(400);
    await api('post', `/api/registrasi/${row.id}/decide`, 'admin', { decision: 'revise', reason: 'Bukti buram' }).expect(204);
    await api('post', `/api/registrasi/${row.id}/bukti`, 'staff', png).expect(204);
    expect((await api('get', `/api/registrasi/${row.id}`, 'admin')).body.item.status).toBe('pending');
    await api('post', `/api/registrasi/${row.id}/decide`, 'admin', { decision: 'reject', reason: 'Data palsu' }).expect(204);
    const [pw] = await db.query<{ password_hash: string | null }>('SELECT password_hash FROM registrasi WHERE id = $1', [row.id]);
    expect(pw!.password_hash).toBeNull();
  });
});

describe('pendaftaran yang diinput di portal', () => {
  const isi = (n: number, x: object = {}) => { const { password: _p, ...b } = dewasa(n); return { ...b, jadwal: jadwalUji().slice(0, 1), ...x }; };
  const biaya = (n: number) => api('put', '/api/registrasi/settings/all', 'admin', { biaya_registrasi: n, info_pembayaran: '' }).expect(204);
  const uang = async (email: string) => (await db.query(`SELECT coalesce(sum(t.jumlah), 0)::int AS tagihan, coalesce(sum((SELECT sum(p.jumlah) FROM pembayaran p WHERE p.tagihan_id = t.id)), 0)::int AS dibayar FROM tagihan t JOIN siswa s ON s.id = t.siswa_id WHERE s.email = $1`, [email]))[0];
  it('langsung menjadi siswa aktif tanpa persetujuan, dengan jadwal dan pembayarannya', async () => {
    await biaya(100000);
    for (const [who, n] of [['front', 71], ['admin', 72], ['sa', 73]] as const) {
      const r = (await api('post', '/api/registrasi', who, isi(n, { dibayar: 100000, bukti: png })).expect(201)).body;
      expect(r).toMatchObject({ total: 100000, dibayar: 100000 }); expect(r.no_induk).toMatch(/^ECC\d{8}$/);
      expect((await api('get', `/api/registrasi/${r.id}`, 'admin')).body).toMatchObject({ canDecide: expect.any(Boolean), item: { status: 'approved', siswa_id: r.siswa_id, has_bukti: true } });
      expect((await api('get', `/api/siswa?q=siswa${n}@x.id`, 'admin')).body.items[0]).toMatchObject({ status: 'active', punya_akun: false });
      expect(await uang(`siswa${n}@x.id`)).toEqual({ tagihan: 100000, dibayar: 100000 });
      await api('post', `/api/registrasi/${r.id}/decide`, 'admin', { decision: 'approve' }).expect(409);
    }
    expect((await api('get', '/api/registrasi?status=pending&q=siswa7', 'admin')).body.items.filter((x: any) => /siswa7[123]@/.test(x.email))).toEqual([]);
  });
  it('gagal di tengah jalan tidak meninggalkan apa pun, dan bisa dikirim lagi', async () => {
    const e = await api('post', '/api/registrasi', 'front', isi(78, { dibayar: 50000 })).expect(409);
    expect(e.body.error.details.dibayar[0]).toMatch(/minimal biaya registrasi/); expect(e.body.error.message).not.toMatch(/bebaskan/);
    await api('post', '/api/registrasi', 'front', isi(78, { dibayar: 100001 })).expect(409);
    expect((await api('post', '/api/registrasi', 'front', isi(78, { dibayar: 100000, jadwal: undefined })).expect(400)).body.error.details.jadwal).toBeTruthy();
    expect(await db.query(`SELECT 1 FROM registrasi WHERE email = 'siswa78@x.id' UNION ALL SELECT 1 FROM siswa WHERE email = 'siswa78@x.id'`)).toEqual([]);
    await api('post', '/api/registrasi', 'front', isi(78, { dibayar: 100000 })).expect(201);
    await api('post', '/api/registrasi', 'front', isi(78, { dibayar: 100000 })).expect(409); // klik dua kali
  });
  it('diskon juga Front Office, pembebasan hanya Admin/SA; Staff mendaftarkan tanpa mencatat uang dan tanpa melihat nominal', async () => {
    await api('post', '/api/registrasi', 'front', isi(75, { waive: true })).expect(403);
    const diskon = [{ program_id: progInggris, nominal: 10000, alasan: 'Saudara' }];
    await api('post', '/api/registrasi', 'staff', isi(79, { diskon })).expect(403);
    await api('post', '/api/registrasi', 'front', isi(79, { dibayar: 100000, diskon: [{ ...diskon[0], alasan: undefined }] })).expect(400);
    await api('post', '/api/registrasi', 'front', isi(79, { dibayar: 100000, diskon })).expect(201);
    expect(await db.query(`SELECT e.diskon_cf::int AS n, e.diskon_cf_alasan AS alasan FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE s.email = 'siswa79@x.id'`)).toEqual([{ n: 10000, alasan: 'Saudara' }]);
    await api('post', '/api/registrasi', 'admin', isi(75, { waive: true })).expect(201);
    expect(await uang('siswa75@x.id')).toEqual({ tagihan: 0, dibayar: 0 });
    const r = (await api('post', '/api/registrasi', 'staff', isi(76, { dibayar: 100000 })).expect(201)).body;
    expect('total' in r || 'dibayar' in r).toBe(false);
    expect(await uang('siswa76@x.id')).toEqual({ tagihan: 100000, dibayar: 0 });
    for (const w of ['principal', 'guru']) { await api('post', '/api/registrasi', w, isi(77)).expect(403); await api('get', '/api/registrasi/pilihan', w).expect(403); }
    const p = (await api('get', `/api/registrasi/pilihan?picks=${progInggris}:${lvBeginner}`, 'staff').expect(200)).body;
    expect(p.items[0].jadwal.map((x: any) => x.id)).toEqual([jadwalId]);
    await biaya(0);
  });
  it('hubungan wali hanya Orang tua, Keluarga, atau Kerabat', async () => {
    const minor = { tgl_lahir: new Date(Date.now() - 9 * 365.25 * 864e5).toISOString().slice(0, 10), wali_nama: 'Wali', wali_hp: '0822222222' };
    await request(app).post('/api/public/registrasi').send(dewasa(74, { ...minor, wali_hubungan: 'Ayah' })).expect(400);
    await request(app).post('/api/public/registrasi').send(dewasa(74, { ...minor, wali_hubungan: 'Keluarga' })).expect(201);
  });
});

describe('siswa dan scope', () => {
  let s1: { id: string }, s2: { id: string };
  beforeAll(async () => {
    s1 = await daftarDanSetujui(21);
    s2 = await daftarDanSetujui(22, { programs: [{ program_id: progCoding, level_id: lvDasar }] });
  });
  it('Siswa hanya melihat dirinya; Guru hanya siswa kelasnya; Admin/Principal semua; paging 8', async () => {
    t.s21 = (await loginAs(app, 'siswa21@x.id')).token;
    const own = (await api('get', '/api/siswa', 's21')).body;
    expect(own.total).toBe(1);
    await api('get', `/api/siswa/${s2.id}`, 's21').expect(404);
    const g = (await api('get', '/api/siswa?pageSize=500', 'guru')).body.items;
    expect(g.map((x: any) => x.id)).toContain(s1.id);
    expect(g.map((x: any) => x.id)).not.toContain(s2.id);
    expect(g.some((x: any) => 'email' in x)).toBe(false);
    await api('get', `/api/siswa/${s2.id}`, 'guru').expect(404);
    for (const n of [61, 62, 63, 64, 65]) await daftarDanSetujui(n);
    const all = (await api('get', '/api/siswa', 'principal')).body;
    expect(all.pageSize).toBe(8);
    expect(all.total).toBeGreaterThan(8);
    expect(all.items.length).toBe(8);
    expect((await api('get', '/api/siswa?q=siswa22', 'principal')).body.total).toBe(1);
  });
  it('edit biodata: Admin boleh, Principal/Guru/Siswa tidak; nonaktif mencabut login', async () => {
    await api('patch', `/api/siswa/${s1.id}`, 'principal', { alamat: 'x' }).expect(403);
    await api('patch', `/api/siswa/${s1.id}`, 'guru', { alamat: 'x' }).expect(403);
    await api('patch', `/api/siswa/${s1.id}`, 's21', { alamat: 'x' }).expect(403);
    await api('patch', `/api/siswa/${s1.id}`, 'staff', { alamat: 'Jl. Baru 1' }).expect(204);
    expect((await api('get', `/api/siswa/${s1.id}`, 'admin')).body.item.alamat).toBe('Jl. Baru 1');
    await api('post', `/api/siswa/${s1.id}/status`, 'staff', { status: 'inactive' }).expect(403);
    await api('post', `/api/siswa/${s1.id}/status`, 'admin', { status: 'inactive' }).expect(204);
    expect((await loginAs(app, 'siswa21@x.id')).res.status).toBe(401);
    await api('post', `/api/siswa/${s1.id}/status`, 'admin', { status: 'active' }).expect(204);
  });
  it('enrollment: tidak boleh ganda aktif di program yang sama; level harus cocok', async () => {
    await api('post', `/api/siswa/${s1.id}/enrollments`, 'admin', { program_id: progInggris, level_id: lvBeginner }).expect(409);
    await api('post', `/api/siswa/${s1.id}/enrollments`, 'admin', { program_id: progCoding, level_id: lvBeginner }).expect(400);
    await api('post', `/api/siswa/${s1.id}/enrollments`, 'admin', { program_id: progCoding, level_id: lvDasar, gratis: true }).expect(400);
    await api('post', `/api/siswa/${s1.id}/enrollments`, 'staff', { program_id: progCoding, level_id: lvDasar, gratis: true, alasan: 'Beasiswa' }).expect(403);
    await api('post', `/api/siswa/${s1.id}/enrollments`, 'admin', { program_id: progCoding, level_id: lvDasar, gratis: true, alasan: 'Beasiswa' }).expect(201);
    const [log] = await db.query<{ meta: any }>(`SELECT meta FROM audit_logs WHERE action = 'enrollment_create' ORDER BY created_at DESC LIMIT 1`);
    expect(log!.meta).toMatchObject({ gratis: true, alasan: 'Beasiswa' });
  });
  it('program gratis dan email siswa hanya diubah Admin atau SA', async () => {
    const e = (await api('get', `/api/siswa/${s1.id}`, 'admin')).body.enrollments.find((x: any) => x.program_id === progInggris);
    const url = `/api/siswa/enrollments/${e.id}`;
    await api('patch', url, 'staff', { gratis: true, alasan: 'x' }).expect(403);
    await api('patch', url, 'admin', { gratis: true }).expect(400);
    await api('patch', url, 'admin', { gratis: true, alasan: 'Beasiswa' }).expect(204);
    await api('patch', url, 'staff', { gratis: false }).expect(403);
    await api('patch', url, 'admin', { gratis: false }).expect(204);
    const tolak = await api('patch', `/api/siswa/${s1.id}`, 'staff', { email: 'lain21@x.id' }).expect(400);
    expect(tolak.body.error.details.email[0]).toMatch('Admin');
    await api('patch', `/api/siswa/${s1.id}`, 'staff', { email: 'SISWA21@x.id', alamat: 'Jl. Baru 2' }).expect(204);
    await api('patch', `/api/siswa/${s1.id}`, 'admin', { email: 'lain21@x.id' }).expect(204);
    await api('patch', `/api/siswa/${s1.id}`, 'admin', { email: 'siswa21@x.id' }).expect(204);
  });
  it('mengubah satu isian tidak mengosongkan isian lain', async () => {
    const baca = async () => (await api('get', `/api/siswa/${s1.id}`, 'admin')).body.item;
    await api('patch', `/api/siswa/${s1.id}`, 'admin', { sekolah: 'SMA 1', wali_nama: 'Ibu Wali', wali_hp: '081200000001', wali_hubungan: 'Orang tua' }).expect(204);
    const lama = await baca();
    await api('patch', `/api/siswa/${s1.id}`, 'staff', { alamat: 'Jl. Baru 3' }).expect(204);
    const { updated_at: _a, ...baru } = await baca(); const { updated_at: _b, ...awal } = lama;
    expect(baru).toEqual({ ...awal, alamat: 'Jl. Baru 3' });
  });
});

describe('absensi', () => {
  let sid: string;
  beforeAll(async () => { sid = (await daftarDanSetujui(31)).id; });
  const body = (tanggal: string, status = 'hadir') => ({ jadwal_id: jadwalId, tanggal, rows: [{ siswa_id: sid, status }] });
  it('roster berisi siswa enrollment aktif di program+level jadwal', async () => {
    const r = (await api('get', `/api/akademik/absensi/roster?jadwal_id=${jadwalId}&tanggal=2026-06-01&pageSize=500`, 'guru')).body;
    expect(r.items.some((x: any) => x.siswa_id === sid)).toBe(true);
    await api('get', `/api/akademik/absensi/roster?jadwal_id=${jadwalId}&tanggal=2026-06-01`, 'guru2').expect(404);
  });
  it('validasi hari, periode, dan tanggal masa depan', async () => {
    await api('put', '/api/akademik/absensi', 'guru', body('2026-06-02')).expect(400); // Selasa
    await api('put', '/api/akademik/absensi', 'guru', body('2025-06-02')).expect(400); // di luar periode
    await api('put', '/api/akademik/absensi', 'guru', body('2099-01-05')).expect(400);
    await api('put', '/api/akademik/absensi', 'guru2', body('2026-06-01')).expect(404);
  });
  it('guru menyimpan dan mengubah; Admin juga; Principal ditolak', async () => {
    await api('put', '/api/akademik/absensi', 'admin', body('2026-06-01')).expect(204);
    await api('put', '/api/akademik/absensi', 'guru', body('2026-06-01')).expect(204);
    await api('put', '/api/akademik/absensi', 'guru', body('2026-06-01', 'izin')).expect(204);
    await api('put', '/api/akademik/absensi', 'admin', body('2026-06-01', 'sakit')).expect(204);
    await api('put', '/api/akademik/absensi', 'principal', body('2026-06-01')).expect(403);
    const rec = (await api('get', '/api/akademik/absensi?q=Siswa bn', 'principal')).body;
    expect(rec.total).toBe(1);
    expect(rec.items[0].status).toBe('sakit');
    expect((await api('get', '/api/akademik/absensi', 'guru2')).body.total).toBe(0);
  });
  it('siswa melihat absensinya sendiri', async () => {
    t.s31 = (await loginAs(app, 'siswa31@x.id')).token;
    expect((await api('get', '/api/akademik/absensi', 's31')).body.total).toBe(1);
    await api('get', `/api/akademik/absensi/roster?jadwal_id=${jadwalId}&tanggal=2026-06-01`, 's31').expect(403);
  });
});

describe('nilai', () => {
  let sid: string, k: { id: string }[];
  beforeAll(async () => { sid = (await daftarDanSetujui(41)).id; });
  it('komponen: total bobot harus 100; Staff tidak bisa', async () => {
    const items = [{ nama: 'Tugas', bobot: 30 }, { nama: 'UTS', bobot: 30 }, { nama: 'UAS', bobot: 40 }];
    await api('put', `/api/akademik/komponen/${lvBeginner}`, 'guru', { items }).expect(403);
    await api('put', `/api/akademik/komponen/${lvBeginner}`, 'staff', { items }).expect(403);
    await api('put', `/api/akademik/komponen/${lvBeginner}`, 'admin', { items: [{ nama: 'Tugas', bobot: 30 }] }).expect(400);
    const r = await api('put', `/api/akademik/komponen/${lvBeginner}`, 'admin', { items }).expect(200);
    k = r.body.items;
    expect(k.length).toBe(3);
  });
  it('guru mengisi nilai kelasnya, rata-rata berbobot dihitung; level lain ditolak', async () => {
    const rows = [{ siswa_id: sid, komponen_id: k[0]!.id, nilai: 80 }, { siswa_id: sid, komponen_id: k[1]!.id, nilai: 70 }];
    await api('put', '/api/akademik/nilai', 'guru', { level_id: lvBeginner, rows }).expect(204);
    let r = (await api('get', `/api/akademik/nilai/roster?level_id=${lvBeginner}&q=Siswa bo`, 'guru')).body;
    expect(r.items[0].rata).toBeNull(); // belum lengkap
    await api('put', '/api/akademik/nilai', 'guru', { level_id: lvBeginner, rows: [{ siswa_id: sid, komponen_id: k[2]!.id, nilai: 90 }] }).expect(204);
    r = (await api('get', `/api/akademik/nilai/roster?level_id=${lvBeginner}&q=Siswa bo`, 'guru')).body;
    expect(r.items[0].rata).toBe(81); // 80*.3 + 70*.3 + 90*.4
    await api('put', '/api/akademik/nilai', 'guru', { level_id: lvBeginner, rows: [{ siswa_id: sid, komponen_id: k[0]!.id, nilai: 101 }] }).expect(400);
    await api('get', `/api/akademik/nilai/roster?level_id=${lvBeginner}`, 'guru2').expect(403);
    await api('put', '/api/akademik/nilai', 'admin', { level_id: lvBeginner, rows: [{ siswa_id: sid, komponen_id: k[0]!.id, nilai: 85 }] }).expect(204);
  });
  it('komponen yang sudah punya nilai tidak bisa dihapus', async () => {
    await api('put', `/api/akademik/komponen/${lvBeginner}`, 'admin', { items: [{ id: k[0]!.id, nama: 'Tugas', bobot: 50 }, { id: k[1]!.id, nama: 'UTS', bobot: 50 }] }).expect(409);
  });
});

describe('ujian / try out', () => {
  let ujianId: string, sid: string;
  beforeAll(async () => { sid = (await daftarDanSetujui(51)).id; });
  it('Admin membuat; Staff dan siswa tidak; level harus cocok program', async () => {
    await api('post', '/api/akademik/ujian', 'admin', { nama: 'Try Out 1', jenis: 'ujian', program_id: progCoding, level_id: lvBeginner, tanggal: '2099-01-01' }).expect(400);
    const r = await api('post', '/api/akademik/ujian', 'admin', { nama: 'Try Out 1', jenis: 'ujian', program_id: progInggris, level_id: lvBeginner, tanggal: '2099-01-01', biaya: 50000 }).expect(201);
    ujianId = r.body.id;
    await api('post', '/api/akademik/ujian', 'staff', { nama: 'Try Out 2', jenis: 'ujian', program_id: progInggris, level_id: lvBeginner, tanggal: '2099-01-01' }).expect(403);
    t.s51 = (await loginAs(app, 'siswa51@x.id')).token;
    expect((await api('get', '/api/akademik/ujian', 's51')).body.canWrite).toBe(false);
  });
  it('siswa mendaftar sendiri bila memenuhi syarat; siswa lain program ditolak', async () => {
    await api('post', `/api/akademik/ujian/${ujianId}/peserta`, 's51').expect(204);
    const coding = await daftarDanSetujui(52, { programs: [{ program_id: progCoding, level_id: lvDasar }] });
    t.s52 = (await loginAs(app, 'siswa52@x.id')).token;
    await api('post', `/api/akademik/ujian/${ujianId}/peserta`, 's52').expect(400);
    await api('post', `/api/akademik/ujian/${ujianId}/peserta`, 'admin', { siswa_ids: [coding.id] }).expect(400);
    expect((await api('get', `/api/akademik/ujian/${ujianId}/peserta`, 's51')).body.total).toBe(1);
  });
  it('hasil diisi guru kelasnya; guru lain ditolak; peserta ber-hasil tidak bisa dihapus', async () => {
    // ujiannya belum berlangsung
    await api('put', `/api/akademik/ujian/${ujianId}/hasil`, 'guru', { rows: [{ siswa_id: sid, nilai: 88 }] }).expect(400);
    await db.query(`UPDATE ujian SET tanggal = (now() AT TIME ZONE 'Asia/Jakarta')::date WHERE id = $1`, [ujianId]);
    await api('put', `/api/akademik/ujian/${ujianId}/hasil`, 'guru2', { rows: [{ siswa_id: sid, nilai: 88 }] }).expect(400);
    await api('put', `/api/akademik/ujian/${ujianId}/hasil`, 'guru', { rows: [{ siswa_id: sid, nilai: 88 }] }).expect(204);
    expect((await api('get', `/api/akademik/ujian/${ujianId}/peserta`, 'principal')).body.items[0].nilai).toBe(88);
    await api('delete', `/api/akademik/ujian/${ujianId}/peserta/${sid}`, 'admin').expect(409);
    await api('put', `/api/akademik/ujian/${ujianId}/hasil`, 'principal', { rows: [{ siswa_id: sid, nilai: 1 }] }).expect(403);
  });
});
