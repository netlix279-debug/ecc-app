import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '@ecc/shared';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

/** Data pribadi, data uang, dan jumlah siswa hanya sampai ke peran yang memerlukannya. Aturannya di docs/decisions.md bagian "Data hanya untuk yang memerlukan". */
let ctx: Awaited<ReturnType<typeof setup>>;
const t: Record<string, string> = {}, uid: Record<string, string> = {}, s: Record<string, string> = {}, tg: Record<string, string> = {}, reg: Record<string, string> = {};
let ing: { id: string; program_id: number }, guruId = '', guruLain = '';
const api = (m: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, who: string, body?: object) => {
  const r = (request(ctx.app) as any)[m](url).set(bearer(t[who]!));
  return body ? r.send(body) : r;
};
const one = async (sql: string, a: unknown[] = []) => (await ctx.db.query<any>(sql, a))[0];
const get = async (url: string, who: string) => (await api('get', url, who).expect(200)).body;
const geser = (n: number) => new Date(Date.now() + 7 * 36e5 + n * 864e5).toISOString().slice(0, 10);
const PERAN: Record<string, Role> = { sa: 'SA', admin: 'Admin', principal: 'Principal', hr: 'HRKeuangan', kp: 'KoorProgram', kl: 'KoorLevel', front: 'FrontOffice', staff: 'Staff', guru: 'Guru', guru2: 'Guru', ana: 'Siswa' };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

beforeAll(async () => {
  ctx = await setup();
  const { db } = ctx;
  ing = await one(`SELECT l.id, l.program_id FROM levels l JOIN programs p ON p.id = l.program_id WHERE p.code = 'inggris' AND l.nama = 'Beginner'`);
  for (const [k, r] of Object.entries(PERAN)) uid[k] = await addUser(db, { email: `${k}@x.id`, roles: [r], name: k });
  await db.query('INSERT INTO user_program (user_id, program_id) VALUES ($1,$2)', [uid.kp, ing.program_id]);
  await db.query('INSERT INTO user_level (user_id, level_id) VALUES ($1,$2)', [uid.kl, ing.id]);
  await Promise.all(Object.keys(PERAN).map(async (k) => { t[k] = (await loginAs(ctx.app, `${k}@x.id`)).token; }));
  const guru = async (k: string) => (await one(`INSERT INTO guru (nama, email, hp, alamat, status, user_id, program_ids) VALUES ($1,$2,'081311112222','Jl. Melati 1','approved',$3,$4) RETURNING id`, [k === 'guru' ? 'Bu Satu' : 'Bu Dua', `${k}@x.id`, uid[k], [ing.program_id]])).id;
  guruId = await guru('guru'); guruLain = await guru('guru2');
  const ruang = (await one(`INSERT INTO ruang (kode) VALUES ('A1') RETURNING id`)).id;
  for (const [g, jam] of [[guruId, '13'], [guruLain, '15']])
    await db.query(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,1,$5,$6,$7,$8,'approved')`, [ing.program_id, ing.id, g, ruang, `${jam}:00`, `${jam}:50`, geser(-100), geser(200)]);
  for (const [i, n] of ['Ana', 'Budi'].entries()) {
    s[n] = (await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, hp, alamat, sekolah, kelas_sekolah, tujuan_kursus, wali_nama, wali_hp, status, user_id) VALUES ($1,$2,'2012-01-01',$3,'081299998888','Jl. Mawar 2','SD 1','6','Lomba','Ibu Wali','081277776666','active',$4) RETURNING id`,
      [`S-${i}`, n, `${n.toLowerCase()}@siswa.id`, n === 'Ana' ? uid.ana : null])).id;
    await db.query(`INSERT INTO enrollment (siswa_id, program_id, level_id, status) VALUES ($1,$2,$3,'active')`, [s[n], ing.program_id, ing.id]);
    tg[n] = (await api('post', '/api/keuangan/tagihan', 'admin', { jenis: 'lainnya', siswa_id: s[n], keterangan: 'Seragam', jumlah: 100000, jatuh_tempo: '2099-01-01' }).expect(201)).body.id;
  }
  await api('post', `/api/keuangan/tagihan/${tg.Ana}/pembayaran`, 'admin', { jumlah: 40000, metode: 'tunai' }).expect(201);
  await api('post', `/api/keuangan/tagihan/${tg.Budi}/pembayaran`, 'admin', { jumlah: 50000, metode: 'tunai' }).expect(201);
  // pembayaran Ana sudah lama, pembayaran Budi hari ini
  await db.query(`UPDATE pembayaran SET tanggal = current_date - 30, created_at = now() - interval '30 days' WHERE tagihan_id = $1`, [tg.Ana]);
  await api('put', '/api/registrasi/settings/all', 'admin', { biaya_registrasi: 150000, info_pembayaran: '' }).expect(204);
  for (const [k, bukti] of [['ada', { nama: 'b.png', tipe: 'image/png', data: PNG.toString('base64') }], ['belum', undefined]] as const)
    await request(ctx.app).post('/api/public/registrasi').send({ nama: `Calon ${k}`, alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email: `${k}@calon.id`, hp: '081255554444', password: PASSWORD, setuju: true, metode: 'transfer', programs: [{ program_id: ing.program_id, level_id: ing.id }], bukti }).expect(201);
  for (const k of ['ada', 'belum']) reg[k] = (await one('SELECT id FROM registrasi WHERE email = $1', [`${k}@calon.id`])).id;
});

// pengumuman hanya sampai ke siswa yang setuju info promo, jadi siswa contoh di sini menyetujuinya
beforeAll(async () => { await ctx.db.query('UPDATE siswa SET setuju_promosi = true'); });

describe('akun yang hanya dikelola SA', () => {
  it('Admin tidak mengubah, mereset, menghapus, membuat, atau memberi peran Principal dan HR & Keuangan; SA bisa', async () => {
    for (const k of ['principal', 'hr', 'sa']) {
      const id = uid[k];
      await api('patch', `/api/access/users/${id}`, 'admin', { password: 'Passw0rdBaru1' }).expect(403);
      await api('patch', `/api/access/users/${id}`, 'admin', { status: 'inactive' }).expect(403);
      await api('post', `/api/access/users/${id}/reset-link`, 'admin').expect(403);
      await api('delete', `/api/access/users/${id}`, 'admin').expect(403);
    }
    const baru = (roles: Role[], email: string) => ({ name: 'Orang Baru', email, password: PASSWORD, roles });
    await api('post', '/api/access/users', 'admin', baru(['HRKeuangan'], 'n1@x.id')).expect(403);
    await api('post', '/api/access/users', 'admin', baru(['Staff', 'Principal'], 'n2@x.id')).expect(403);
    await api('put', `/api/access/users/${uid.staff}/roles`, 'admin', { roles: ['Staff', 'HRKeuangan'] }).expect(403);
    await api('post', '/api/access/users', 'admin', baru(['Staff'], 'n3@x.id')).expect(201);
    await api('post', '/api/access/users', 'sa', baru(['HRKeuangan'], 'n4@x.id')).expect(201);
    await api('post', `/api/access/users/${uid.principal}/reset-link`, 'sa').expect((r: any) => { if (r.status >= 300) throw new Error(String(r.status)); });
  });
});

describe('password buatan orang lain', () => {
  const buka = (token: string, url = '/api/master/programs') => request(ctx.app).get(url).set(bearer(token));
  it('akun baru wajib mengganti password dulu, setelah itu terbuka', async () => {
    await api('post', '/api/access/users', 'admin', { name: 'Orang Lain', email: 'awal@x.id', password: PASSWORD, roles: ['Staff'] }).expect(201);
    const { res, token } = await loginAs(ctx.app, 'awal@x.id');
    expect(res.body.user.ganti_password).toBe(true);
    expect((await buka(token).expect(403)).body.error.code).toBe('GANTI_PASSWORD');
    await buka(token, '/api/auth/me').expect(200);
    const ganti = (next: string) => request(ctx.app).post('/api/auth/password').set(bearer(token)).send({ current: PASSWORD, next });
    await ganti(PASSWORD).expect(400);
    const r = await ganti('MilikSaya12345').expect(200);
    expect(r.body.user.ganti_password).toBe(false);
    await buka(r.body.accessToken).expect(200);
  });
  it('password yang diubah pengelola berlaku sama; mengubah hal lain atau punya sendiri tidak', async () => {
    const flag = async (k: string) => (await one('SELECT ganti_password AS g FROM users WHERE id = $1', [uid[k]])).g;
    await api('patch', `/api/access/users/${uid.guru2}`, 'admin', { status: 'active' }).expect(204);
    expect(await flag('guru2')).toBe(false);
    await api('patch', `/api/access/users/${uid.guru2}`, 'admin', { password: 'Dibuatkan1234' }).expect(204);
    expect(await flag('guru2')).toBe(true);
    expect((await loginAs(ctx.app, 'ana@x.id')).res.body.user.ganti_password).toBe(false);
  });
});

describe('uang untuk Front Office', () => {
  it('kwitansi: hari ini saja, yang lama lewat siswanya atau nomornya', async () => {
    const f = await get('/api/keuangan/kwitansi', 'front');
    expect(f.items.map((x: any) => x.siswa_nama)).toEqual(['Budi']);
    expect(f.hari_ini).toBe(true);
    expect((await get('/api/keuangan/kwitansi?q=Ana', 'front')).items).toEqual([]);
    const ana = (await get(`/api/keuangan/kwitansi?siswa_id=${s.Ana}`, 'front')).items;
    expect(ana.map((x: any) => x.jumlah)).toEqual([40000]);
    expect((await get(`/api/keuangan/kwitansi?q=${ana[0].nomor}`, 'front')).items).toHaveLength(1);
    for (const w of ['principal', 'hr', 'kp', 'admin']) expect((await get('/api/keuangan/kwitansi', w)).items).toHaveLength(2);
    expect((await get('/api/keuangan/kwitansi', 'ana')).items).toHaveLength(1);
  });
  it('kwitansi: pembayaran bertanggal mundur yang dicatat hari ini tetap tampil', async () => {
    await api('post', `/api/keuangan/tagihan/${tg.Budi}/pembayaran`, 'front', { jumlah: 10000, metode: 'tunai', tanggal: geser(-3) }).expect(201);
    expect((await get('/api/keuangan/kwitansi', 'front')).items.map((x: any) => x.jumlah).sort()).toEqual([10000, 50000]);
  });
  it('tagihan: pilih siswanya dulu, atau ketik nomornya', async () => {
    const f = await get('/api/keuangan/tagihan', 'front');
    expect(f).toMatchObject({ items: [], pilih_siswa: true, total_sisa: null, telat_n: null, canPay: true });
    expect((await get('/api/keuangan/tagihan?q=Ana', 'front')).items).toEqual([]);
    const ana = await get(`/api/keuangan/tagihan?siswa_id=${s.Ana}`, 'front');
    expect(ana.items).toHaveLength(1); expect(ana.total_sisa).toBe(60000);
    expect((await get(`/api/keuangan/tagihan?q=${ana.items[0].nomor}`, 'front')).items).toHaveLength(1);
    expect((await get('/api/keuangan/tagihan', 'hr')).items).toHaveLength(2);
  });
  it('pembayaran kiriman siswa: antreannya lengkap, riwayatnya hanya hari ini', async () => {
    await api('post', `/api/keuangan/tagihan/${tg.Ana}/klaim`, 'ana', { jumlah: 60000, metode: 'transfer', tanggal: geser(0) }).expect(201);
    const [k] = (await get('/api/keuangan/klaim', 'front')).items;
    await api('post', `/api/keuangan/klaim/${k.id}/decide`, 'front', { decision: 'reject', alasan: 'Belum masuk' }).expect(204);
    expect((await get('/api/keuangan/klaim?status=ditolak', 'front')).items).toHaveLength(1);
    await ctx.db.query(`UPDATE pembayaran_klaim SET diputuskan_at = now() - interval '5 days'`);
    expect((await get('/api/keuangan/klaim?status=ditolak', 'front')).items).toHaveLength(0);
    expect((await get('/api/keuangan/klaim?status=ditolak', 'admin')).items).toHaveLength(1);
  });
});

describe('jumlah siswa', () => {
  it('Front Office dan Staff tidak menerima totalnya; yang lain tetap', async () => {
    for (const w of ['front', 'staff']) {
      expect(await get('/api/siswa?pageSize=1', w)).toMatchObject({ total: null, ada_lagi: true });
      expect(await get('/api/siswa?pageSize=1&page=2', w)).toMatchObject({ total: null, ada_lagi: false });
      expect((await get('/api/registrasi?status=all', w)).total).toBeNull();
      expect((await get('/api/registrasi?status=pending', w)).total).toBe(2);
    }
    for (const w of ['admin', 'principal', 'kp', 'kl', 'guru']) expect((await get('/api/siswa', w)).total).toBe(2);
  });
  it('pesan dari Front Office: penerima disebut tanpa angka', async () => {
    const b = { jenis: 'umum', judul: 'Tes', isi: 'Halo', kanal: ['inapp'], target: { tipe: 'program', program_id: ing.program_id } };
    expect((await api('post', '/api/pesan/preview', 'front', b).expect(200)).body).toEqual({ jumlah: null, ada: true, contoh: [] });
    const p = (await api('post', '/api/pesan', 'front', b).expect(201)).body;
    expect(p.penerima).toBeNull();
    await api('post', `/api/pesan/${p.id}/decide`, 'admin', { decision: 'approve' }).expect(200);
    expect(await get(`/api/pesan/${p.id}`, 'front')).toMatchObject({ jumlah_siswa: null, ringkasan: null });
    expect((await get(`/api/pesan/${p.id}/penerima`, 'front')).total).toBeNull();
    expect((await get('/api/pesan', 'front')).items[0].jumlah_siswa).toBeNull();
    expect((await get(`/api/pesan/${p.id}`, 'admin')).jumlah_siswa).toBe(2);
  });
});

describe('data pribadi guru', () => {
  const lihat = async (who: string, id = guruLain) => { const x = (await get(`/api/master/guru/${id}`, who)).item; return ['email', 'hp', 'alamat'].filter((k) => k in x); };
  it('tiap peran hanya melihat yang diperlukan; guru melihat miliknya lengkap', async () => {
    expect(await lihat('guru')).toEqual([]);
    expect(await lihat('guru', guruId)).toEqual(['email', 'hp', 'alamat']);
    for (const w of ['front', 'kl']) expect(await lihat(w)).toEqual(['hp']);
    for (const w of ['staff', 'kp', 'principal']) expect(await lihat(w)).toEqual(['email', 'hp']);
    for (const w of ['hr', 'admin', 'sa']) expect(await lihat(w)).toEqual(['email', 'hp', 'alamat']);
    const daftar = (await get('/api/master/guru', 'guru')).items.find((x: any) => x.id === guruLain);
    expect(daftar).toMatchObject({ nama: 'Bu Dua', program_ids: [ing.program_id] }); expect('hp' in daftar).toBe(false);
  });
  it('pencarian tidak menebak data yang disembunyikan', async () => {
    expect((await get('/api/master/guru?q=guru2@x.id', 'guru')).items).toEqual([]);
    expect((await get('/api/master/guru?q=0813', 'guru')).items).toEqual([]);
    expect((await get('/api/master/guru?q=guru2@x.id', 'staff')).items).toHaveLength(1);
    expect(JSON.stringify(await get('/api/cari?q=Bu Dua', 'guru'))).not.toContain('@x.id');
  });
  it('pengajuan perubahan guru tidak membocorkan alamat; mengubah hal lain tidak menghapusnya', async () => {
    await api('patch', `/api/master/guru/${guruLain}`, 'staff', { hp: '081300000001', alamat: 'Jl. Baru 9' }).expect(202);
    const p = (await get('/api/approvals', 'kp')).items[0];
    expect(p.payload_after).toEqual({ hp: '081300000001' });
    expect((await get('/api/approvals', 'admin')).items[0].payload_after.alamat).toBe('Jl. Baru 9');
    await api('post', `/api/approvals/${p.id}/decide`, 'kp', { decision: 'reject', reason: 'Tes saja' }).expect(204);
    expect((await get(`/api/master/guru/${guruLain}`, 'admin')).item.alamat).toBe('Jl. Melati 1');
  });
  it('isi dropdown guru hanya nama', async () => {
    expect((await get('/api/master/guru/pilihan', 'staff')).items.map((x: any) => Object.keys(x).sort())).toEqual([['id', 'nama', 'status'], ['id', 'nama', 'status']]);
    await api('get', '/api/master/guru/pilihan', 'ana').expect(403);
  });
});

describe('data siswa untuk yang mengajar', () => {
  const RINGKAS = ['id', 'kelas_sekolah', 'nama', 'no_induk', 'status', 'tujuan_kursus', 'umur', 'wali_hp', 'wali_nama', 'cuti', 'program_aktif'];
  it('Guru dan Koordinator Level menerima ringkasannya saja', async () => {
    for (const w of ['guru', 'kl']) {
      const x = (await get('/api/siswa', w)).items[0];
      expect(Object.keys(x).filter((k) => !RINGKAS.includes(k))).toEqual([]);
      expect(x).toMatchObject({ kelas_sekolah: '6', tujuan_kursus: 'Lomba', wali_nama: 'Ibu Wali', wali_hp: '081277776666' }); expect(x.umur).toBeGreaterThan(12);
      const d = (await get(`/api/siswa/${s.Ana}`, w)).item;
      expect(['email', 'hp', 'alamat', 'tgl_lahir', 'sekolah'].filter((k) => k in d)).toEqual([]);
      for (const q of ['ana@siswa.id', '08129999']) { expect((await get(`/api/siswa?q=${q}`, w)).items).toEqual([]); expect((await get(`/api/cari?q=${q}`, w)).kelompok).toEqual([]); }
    }
  });
  it('yang mengurus siswa tetap melihat lengkap', async () => {
    for (const w of ['kp', 'front', 'staff', 'admin', 'principal']) { expect((await get(`/api/siswa/${s.Ana}`, w)).item).toMatchObject({ hp: '081299998888', alamat: 'Jl. Mawar 2' }); expect((await get('/api/siswa?q=ana@siswa.id', w)).items).toHaveLength(1); }
  });
  it('akun gabungan Koordinator Program dan Guru: lengkap hanya untuk siswa programnya', async () => {
    const cod = await one(`SELECT l.id, l.program_id FROM levels l JOIN programs p ON p.id = l.program_id WHERE p.code = 'coding' LIMIT 1`);
    const u = await addUser(ctx.db, { email: 'dua@x.id', roles: ['KoorProgram', 'Guru'] });
    await ctx.db.query('INSERT INTO user_program (user_id, program_id) VALUES ($1,$2)', [u, cod.program_id]);
    await ctx.db.query('UPDATE jadwal SET guru_id = $1 WHERE guru_id = $2', [(await one(`INSERT INTO guru (nama, email, status, user_id) VALUES ('Dua','dua@x.id','approved',$1) RETURNING id`, [u])).id, guruLain]);
    const c = (await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, status) VALUES ('S-9','Cici','2012-01-01','cici@siswa.id','active') RETURNING id`)).id;
    await ctx.db.query(`INSERT INTO enrollment (siswa_id, program_id, level_id, status) VALUES ($1,$2,$3,'active')`, [c, cod.program_id, cod.id]);
    t.dua = (await loginAs(ctx.app, 'dua@x.id')).token;
    expect((await get('/api/siswa', 'dua')).items.map((x: any) => [x.nama, 'email' in x])).toEqual([['Ana', false], ['Budi', false], ['Cici', true]]);
    expect((await get('/api/siswa?q=siswa.id', 'dua')).items.map((x: any) => x.nama)).toEqual(['Cici']);
  });
});

describe('pendaftaran', () => {
  const ada = (x: object, ...k: string[]) => k.filter((y) => y in x);
  it('HR & Keuangan: nama, program, biaya, cara bayar, dan bukti', async () => {
    const d = await get(`/api/registrasi/${reg.ada}`, 'hr');
    expect(d.item).toMatchObject({ nama: 'Calon ada', biaya: 150000, metode: 'transfer', has_bukti: true });
    expect(d.programs).toHaveLength(1);
    expect(ada(d.item, 'email', 'hp', 'tgl_lahir', 'alamat', 'sekolah', 'wali_nama', 'wali_hp', 'setuju_nama')).toEqual([]);
    expect(ada((await get('/api/registrasi', 'hr')).items[0], 'email', 'hp', 'tgl_lahir')).toEqual([]);
    expect((await get('/api/registrasi?q=calon.id', 'hr')).items).toEqual([]);
    expect((await get('/api/cari?q=calon.id', 'hr')).kelompok).toEqual([]);
    await api('get', `/api/registrasi/${reg.ada}/bukti`, 'hr').expect(200);
  });
  it('Staff: tahu bukti sudah ada atau belum dan bisa mengunggahnya, tanpa melihat uangnya', async () => {
    const d = (await get(`/api/registrasi/${reg.ada}`, 'staff')).item;
    expect(d).toMatchObject({ has_bukti: true, perlu_bukti: true, email: 'ada@calon.id' });
    expect(ada(d, 'biaya', 'metode', 'dibebaskan', 'bukti_nama')).toEqual([]);
    expect(ada((await get('/api/registrasi', 'staff')).items[0], 'biaya', 'metode', 'dibebaskan')).toEqual([]);
    for (const x of ['bukti', 'ringkasan']) await api('get', `/api/registrasi/${reg.ada}/${x}`, 'staff').expect(403);
    await api('post', `/api/registrasi/${reg.belum}/bukti`, 'staff', { nama: 'b.png', tipe: 'image/png', data: PNG.toString('base64') }).expect(204);
    expect((await get(`/api/registrasi/${reg.belum}`, 'staff')).item.has_bukti).toBe(true);
    for (const w of ['front', 'kp']) { await api('get', `/api/registrasi/${reg.ada}/bukti`, w).expect(200); expect((await get(`/api/registrasi/${reg.ada}`, w)).item.biaya).toBe(150000); }
  });
  it('nilai dan raport tertutup untuk Staff', async () => {
    for (const u of [`/api/akademik/nilai/roster?level_id=${ing.id}`, `/api/akademik/komponen/${ing.id}`, '/api/raport']) await api('get', u, 'staff').expect(403);
  });
});

describe('alasan cuti siswa', () => {
  it('hanya untuk yang memutuskan; yang lain melihat tanggalnya', async () => {
    await api('post', '/api/cuti/siswa', 'ana', { tanggal_mulai: geser(3), lama: 1, alasan: 'Operasi kecil' }).expect(201);
    for (const w of ['front', 'staff', 'kl', 'principal']) { const [c] = (await get('/api/cuti/siswa', w)).items; expect(c).toMatchObject({ nama: 'Ana', tanggal_mulai: geser(3), alasan: null }); }
    for (const w of ['kp', 'admin', 'sa']) expect((await get('/api/cuti/siswa', w)).items[0].alasan).toBe('Operasi kecil');
    expect((await get('/api/cuti/siswa/saya', 'ana')).items[0].alasan).toBe('Operasi kecil');
    const id = (await get('/api/cuti/siswa', 'kp')).items[0].id;
    await api('post', `/api/cuti/siswa/${id}/decide`, 'kp', { decision: 'reject', reason: 'Alasan rahasia' }).expect(204);
    expect((await get('/api/cuti/siswa?status=rejected', 'front')).items[0].reason).toBeNull();
    expect(JSON.stringify(await get('/api/audit', 'principal'))).not.toContain('Alasan rahasia');
  });
});

describe('batas baris', () => {
  it('daftar berisi data orang atau uang paling banyak 50 baris; isi dropdown tetap lengkap', async () => {
    for (const u of ['/api/siswa', '/api/registrasi', '/api/keuangan/tagihan', '/api/keuangan/kwitansi', '/api/keuangan/klaim', '/api/master/guru', '/api/access/users', '/api/pesan', '/api/raport', '/api/audit', '/api/akademik/absensi', '/api/cuti/siswa', '/api/cuti/pegawai', '/api/siswa-perubahan', '/api/approvals'])
      expect([u, (await get(`${u}?pageSize=500`, 'admin')).pageSize]).toEqual([u, 50]);
    for (const u of ['/api/master/level', '/api/master/jadwal', '/api/master/ruang', '/api/akademik/ujian']) expect([u, (await get(`${u}?pageSize=500`, 'admin')).pageSize]).toEqual([u, 500]);
  });
});
