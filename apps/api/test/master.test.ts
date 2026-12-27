import { syncGuruAccount } from '../src/modules/approval/guru-account';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, addUser, bearer, loginAs, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app'];
let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {};
let programs: Record<string, number> = {};
let level: { id: string; program_id: number };
const jam = { jam_mulai: '09:00', jam_selesai: '10:30', tanggal_mulai: '2027-01-01', tanggal_selesai: '2027-06-30' };

const api = (m: 'get' | 'post' | 'patch' | 'put' | 'delete', url: string, who: string, body?: object) => {
  const r = (request(app) as any)[m](url).set(bearer(t[who]!));
  return body ? r.send(body) : r;
};

beforeAll(async () => {
  ({ app, db } = await setup());
  for (const [k, roles] of Object.entries({ sa: ['SA'], admin: ['Admin'], admin2: ['Admin'], staff: ['Staff'], principal: ['Principal'], siswa: ['Siswa'], guruU: ['Guru'] }))
    await addUser(db, { email: `${k}@x.id`, roles: roles as any });
  for (const k of ['sa', 'admin', 'admin2', 'staff', 'principal', 'siswa', 'guruU']) t[k] = (await loginAs(app, `${k}@x.id`)).token;
  const p = (await api('get', '/api/master/programs', 'sa')).body.programs as { id: number; code: string }[];
  programs = Object.fromEntries(p.map((x) => [x.code, x.id]));
  const lv = (await api('get', '/api/master/level?pageSize=500', 'sa')).body.items as any[];
  level = lv.find((l) => l.nama === 'Beginner');
});

const guruBody = (n: number) => ({ nama: `Guru ${'abcdefghij'[n % 10]}${'klmnopqrst'[Math.floor(n / 10) % 10]}`, email: `guru${n}@x.id`, hp: '08123456789', password: PASSWORD });
async function makeGuru(n: number, creator = 'admin', approver = 'admin2') {
  const id = (await api('post', '/api/master/guru?submit=1', creator, guruBody(n))).body.id;
  const reqs = (await api('get', '/api/approvals?view=pending&pageSize=500', approver)).body.items as any[];
  const rid = reqs.find((x) => x.entity_id === id).id;
  await api('post', `/api/approvals/${rid}/decide`, approver, { decision: 'approve' }).expect(204);
  return id as string;
}

describe('seed', () => {
  it('3 program dan level awal tersedia', async () => {
    expect(Object.keys(programs).sort()).toEqual(['bimbel', 'coding', 'inggris']);
    const lv = (await api('get', '/api/master/level?pageSize=500', 'siswa')).body.items as any[];
    expect(lv.filter((l) => l.program_id === programs.bimbel).length).toBe(13); // tanpa Placement Test
    expect(lv.filter((l) => l.nama === 'Placement Test').map((l) => l.program_id)).toEqual([programs.inggris]);
    expect(lv.every((l) => l.status === 'approved')).toBe(true);
  });
  it('Placement Test hanya untuk Bahasa Inggris: tidak bisa dibuat atau diaktifkan lagi di program lain', async () => {
    const r = await api('post', '/api/master/level', 'admin', { program_id: programs.bimbel, nama: 'placement test', urutan: 0 }).expect(400);
    expect(r.body.error.message).toMatch(/hanya untuk program Bahasa Inggris/);
    const [lama] = await db.query<{ id: string }>(`SELECT id FROM levels WHERE nama = 'Placement Test' AND status = 'inactive' AND program_id = $1`, [programs.coding]);
    await api('post', `/api/master/level/${lama!.id}/activate`, 'admin').expect(400);
  });
});

describe('level approval', () => {
  it('Staff dan Admin boleh membuat level; Principal tidak', async () => {
    await api('post', '/api/master/level', 'principal', { program_id: programs.coding, nama: 'Expert' }).expect(403);
    await api('post', '/api/master/level', 'admin', { program_id: programs.coding, nama: 'Expert' }).expect(201);
    await api('post', '/api/master/level', 'staff', { program_id: programs.coding, nama: 'Expert Dua' }).expect(201);
  });
  it('nama level unik per program', async () => {
    await api('post', '/api/master/level', 'admin', { program_id: programs.coding, nama: 'expert' }).expect(409);
  });
  it('Staff tidak bisa menyetujui, Admin lain bisa; hanya approved terlihat Siswa', async () => {
    const id = (await api('post', '/api/master/level?submit=1', 'admin', { program_id: programs.inggris, nama: 'Proficiency' })).body.id;
    const rid = ((await api('get', '/api/approvals?view=pending&pageSize=500', 'admin')).body.items as any[]).find((x) => x.entity_id === id).id;
    await api('post', `/api/approvals/${rid}/decide`, 'staff', { decision: 'approve' }).expect(403);
    expect(((await api('get', '/api/master/level?pageSize=500', 'siswa')).body.items as any[]).some((l) => l.nama === 'Proficiency')).toBe(false);
    await api('post', `/api/approvals/${rid}/decide`, 'admin2', { decision: 'approve' }).expect(204);
    expect(((await api('get', '/api/master/level?pageSize=500', 'siswa')).body.items as any[]).some((l) => l.nama === 'Proficiency')).toBe(true);
    await api('post', `/api/approvals/${rid}/decide`, 'admin2', { decision: 'approve' }).expect(409);
  });
  it.each(['sa', 'admin'])('%s boleh menyetujui data baru dan perubahan buatannya sendiri', async (who) => {
    const approveOwn = async (id: string) => {
      const rid = ((await api('get', '/api/approvals?view=pending&pageSize=500', who)).body.items as any[]).find((x) => x.entity_id === id).id;
      await api('post', `/api/approvals/${rid}/decide`, who, { decision: 'approve' }).expect(204);
    };
    const id = (await api('post', '/api/master/level?submit=1', who, { program_id: programs.inggris, nama: `Level ${who}` })).body.id;
    await approveOwn(id);
    await api('patch', `/api/master/level/${id}`, who, { nama: `Level ${who} Dua` }).expect(202);
    await approveOwn(id);
    expect((await api('get', `/api/master/level/${id}`, 'siswa')).body.item.nama).toBe(`Level ${who} Dua`);
  });
  it('tolak wajib alasan; ditolak bisa diperbaiki dan diajukan ulang', async () => {
    const id = (await api('post', '/api/master/level?submit=1', 'admin', { program_id: programs.inggris, nama: 'Salah' })).body.id;
    const rid = ((await api('get', '/api/approvals?view=pending&pageSize=500', 'admin2')).body.items as any[]).find((x) => x.entity_id === id).id;
    await api('post', `/api/approvals/${rid}/decide`, 'admin2', { decision: 'reject' }).expect(400);
    await api('post', `/api/approvals/${rid}/decide`, 'admin2', { decision: 'reject', reason: 'Nama salah' }).expect(204);
    await api('patch', `/api/master/level/${id}`, 'admin', { nama: 'Benar' }).expect(200);
    await api('post', `/api/master/level/${id}/submit`, 'admin').expect(204);
  });
  it('perubahan data approved lewat change request; data lama tetap berlaku', async () => {
    const id = level.id;
    const r = await api('patch', `/api/master/level/${id}`, 'admin', { nama: 'Beginner A1' });
    expect(r.status).toBe(202);
    expect(((await api('get', `/api/master/level/${id}`, 'siswa')).body.item.nama)).toBe('Beginner');
    await api('patch', `/api/master/level/${id}`, 'admin', { nama: 'Beginner A2' }).expect(409);
    const rid = ((await api('get', '/api/approvals?view=pending&pageSize=500', 'admin2')).body.items as any[]).find((x) => x.entity_id === id).id;
    await api('post', `/api/approvals/${rid}/decide`, 'admin2', { decision: 'approve' }).expect(204);
    expect((await api('get', `/api/master/level/${id}`, 'siswa')).body.item.nama).toBe('Beginner A1');
    // kembalikan
    await api('patch', `/api/master/level/${id}`, 'admin', { nama: 'Beginner' });
    const rid2 = ((await api('get', '/api/approvals?view=pending&pageSize=500', 'admin2')).body.items as any[]).find((x) => x.entity_id === id).id;
    await api('post', `/api/approvals/${rid2}/decide`, 'admin2', { decision: 'approve' }).expect(204);
  });
  it('pembuat bisa membatalkan pengajuan; orang lain tidak', async () => {
    const id = (await api('post', '/api/master/level?submit=1', 'admin', { program_id: programs.coding, nama: 'Batal' })).body.id;
    const rid = ((await api('get', '/api/approvals?view=mine&pageSize=500', 'admin')).body.items as any[]).find((x) => x.entity_id === id).id;
    await api('post', `/api/approvals/${rid}/cancel`, 'admin2').expect(403);
    await api('post', `/api/approvals/${rid}/cancel`, 'admin').expect(204);
    expect((await api('get', `/api/master/level/${id}`, 'admin')).body.item.status).toBe('draft');
  });
});

describe('buku', () => {
  let buku: Record<string, unknown>;
  beforeAll(() => { buku = { ...isi, program_id: level.program_id, level_id: level.id }; });
  const isi = { judul: 'English Grammar 1', penerbit: 'Erlangga', harga_jual: 85000, harga_beli: 60000, stok: 10, hp_sales: '081234567890' };
  it('Staff membuat tanpa harga; harga diisi penyetuju; harga beli & HP sales tersembunyi dari Siswa', async () => {
    const id = (await api('post', '/api/master/buku?submit=1', 'staff', buku).expect(201)).body.id;
    const lihat = (await api('get', `/api/master/buku/${id}`, 'staff')).body.item;
    expect(lihat).not.toHaveProperty('harga_jual'); expect(lihat).not.toHaveProperty('harga_beli');
    const rid = ((await api('get', '/api/approvals?view=pending&pageSize=500', 'admin')).body.items as any[]).find((x) => x.entity_id === id).id;
    expect((await api('post', `/api/approvals/${rid}/decide`, 'admin', { decision: 'approve' }).expect(400)).body.error.message).toMatch(/Harga jual belum diisi/);
    await api('post', `/api/approvals/${rid}/decide`, 'admin', { decision: 'approve', harga_jual: 85000, harga_beli: 60000 }).expect(204);
    const a = (await api('get', `/api/master/buku/${id}`, 'admin')).body.item;
    expect(a.harga_beli).toBe(60000);
    expect(a.harga_jual).toBe(85000);
    const s = (await api('get', `/api/master/buku/${id}`, 'siswa')).body.item;
    expect(s.harga_jual).toBe(85000);
    expect(s.harga_beli).toBeUndefined();
    expect(s.hp_sales).toBeUndefined();
    expect((await api('get', '/api/master/buku?pageSize=500', 'principal')).body.items[0].harga_beli).toBe(60000); // ikut menyetujui, jadi perlu melihatnya
  });
  it('validasi: harga negatif ditolak, level harus cocok program', async () => {
    await api('post', '/api/master/buku', 'admin', { ...buku, harga_jual: -1 }).expect(400);
    await api('post', '/api/master/buku', 'staff', { ...buku, program_id: programs.coding, level_id: level.id }).expect(409);
    await api('post', '/api/master/buku', 'admin', { ...buku, level_id: null }).expect(400);
  });
  it('pengajuan lama yang masih memuat penanda wajib tetap bisa disetujui', async () => {
    const pending = async (id: string) => ((await api('get', '/api/approvals?view=pending&pageSize=500', 'admin')).body.items as any[]).find((x) => x.entity_id === id).id;
    const id = (await api('post', '/api/master/buku?submit=1', 'admin', { ...buku, judul: 'Lama' })).body.id;
    await api('post', `/api/approvals/${await pending(id)}/decide`, 'admin', { decision: 'approve' }).expect(204);
    await api('patch', `/api/master/buku/${id}`, 'staff', { harga_jual: 90000 }).expect(400); // Staff tidak mengubah harga
    await api('patch', `/api/master/buku/${id}`, 'admin', { harga_jual: 90000 }).expect(202);
    const rid = await pending(id);
    await db.query(`UPDATE approval_requests SET payload_before = payload_before || '{"wajib":false}', payload_after = payload_after || '{"wajib":true}' WHERE id = $1`, [rid]);
    await api('post', `/api/approvals/${rid}/decide`, 'admin', { decision: 'approve' }).expect(204);
    expect((await api('get', `/api/master/buku/${id}`, 'admin')).body.item).toMatchObject({ harga_jual: 90000 });
  });
  it('daftar buku membawa nama level, dan buku nonaktif ada di urutan terakhir', async () => {
    await db.query(`INSERT INTO buku (judul, penerbit, stok, status, program_id, level_id, created_at) VALUES ('Nonaktif Lama','Uji',0,'inactive',$1,$2,'2020-01-01'), ('Aktif Lama','Uji',0,'approved',$1,$2,'2020-01-02')`, [level.program_id, level.id]);
    const items = (await api('get', '/api/master/buku?pageSize=500', 'admin').expect(200)).body.items as { judul: string; status: string; level_nama: string }[];
    expect(items.at(-1)).toMatchObject({ judul: 'Nonaktif Lama', status: 'inactive' });
    const [l] = await db.query<{ nama: string }>('SELECT nama FROM levels WHERE id = $1', [level.id]);
    expect(items[0]).toMatchObject({ judul: 'Aktif Lama', level_nama: l!.nama });
  });
  it('Siswa tidak bisa membuat buku; draft tidak terlihat Siswa', async () => {
    await api('post', '/api/master/buku', 'siswa', buku).expect(403);
    const id = (await api('post', '/api/master/buku', 'staff', { ...buku, judul: 'Draft' })).body.id;
    await api('get', `/api/master/buku/${id}`, 'siswa').expect(404);
  });
});

/** Pengajuan stok dari sebelum ada stock opname, yang masih mungkin menunggu di database. */
const pengajuanStokLama = (id: string, sebelum: number, isi: object) => db.query(
  `INSERT INTO approval_requests (entity_type, entity_id, action, summary, payload_before, payload_after, requested_by) SELECT 'buku', $1, 'update', 'Buku uji', $2::jsonb, $3::jsonb, id FROM users WHERE email = 'admin@x.id'`,
  [id, JSON.stringify({ stok: sebelum }), JSON.stringify(isi)]);

describe('perubahan stok lewat approval', () => {
  it('stok buku aktif tidak diubah dari formulir buku', async () => {
    const [b] = await db.query<{ id: string }>(`INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, status, program_id, level_id) VALUES ('Buku Kunci','Uji',1000,500,10,'approved',$1,$2) RETURNING id`, [level.program_id, level.id]);
    const r = await api('patch', `/api/master/buku/${b!.id}`, 'admin', { stok: 11 }).expect(400);
    expect(r.body.error.details.stok[0]).toContain('Stock opname');
    await api('patch', `/api/master/buku/${b!.id}`, 'admin', { stok: 10, penerbit: 'Lain' }).expect(202); // nilainya sama, bukan perubahan
  });
  it('menerapkan selisih sehingga penjualan selagi menunggu tetap dihitung; hasil minus ditolak', async () => {
    const [{ id }] = await db.query<{ id: string }>(`INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, status, program_id, level_id) VALUES ('Buku Selisih','Uji',1000,500,10,'approved',$1,$2) RETURNING id`, [level.program_id, level.id]) as [{ id: string }];
    const stok = async () => (await api('get', `/api/master/buku/${id}`, 'admin')).body.item.stok;
    const ajukan = async (body: object) => {
      await pengajuanStokLama(id, await stok(), body);
      return ((await api('get', '/api/approvals?view=pending&pageSize=500', 'admin')).body.items as any[]).find((x) => x.entity_id === id).id;
    };
    const naik = await ajukan({ stok: 30, harga_jual: 2000 });
    await db.query('UPDATE buku SET stok = stok - 3 WHERE id = $1', [id]);
    await api('post', `/api/approvals/${naik}/decide`, 'admin', { decision: 'approve' }).expect(204);
    expect(await stok()).toBe(27);
    expect((await api('get', `/api/master/buku/${id}`, 'admin')).body.item.harga_jual).toBe(2000);
    const turun = await ajukan({ stok: 2 });
    await db.query('UPDATE buku SET stok = 20 WHERE id = $1', [id]);
    expect((await api('post', `/api/approvals/${turun}/decide`, 'admin', { decision: 'approve' }).expect(409)).body.error.message).toMatch(/melebihi stok/);
    expect(await stok()).toBe(20);
  });
});

describe('guru dan akun', () => {
  const userOf = async (email: string) => (await db.query<{ id: string; name: string; status: string }>('SELECT id, name, status FROM users WHERE email = $1 AND deleted_at IS NULL', [email]))[0];
  const requestOf = async (id: string) => ((await api('get', '/api/approvals?view=pending&pageSize=500', 'sa')).body.items as any[]).find((x) => x.entity_id === id);

  it('Principal tidak bisa membuat guru; password wajib; email unik', async () => {
    await api('post', '/api/master/guru', 'principal', guruBody(1)).expect(403);
    const { password: _p, ...tanpa } = guruBody(1);
    expect((await api('post', '/api/master/guru', 'admin', tanpa).expect(400)).body.error.details.password).toBeTruthy();
    expect(await userOf('guru1@x.id')).toBeUndefined();
    await api('post', '/api/master/guru', 'admin', guruBody(1)).expect(201);
    await api('post', '/api/master/guru', 'admin', guruBody(1)).expect(409);
  });
  it('satu input membuat akun Guru yang baru aktif setelah disetujui; password tidak ikut ke pengajuan', async () => {
    const id = (await api('post', '/api/master/guru?submit=1', 'admin', guruBody(11)).expect(201)).body.id;
    const u = (await userOf('guru11@x.id'))!;
    expect(u.status).toBe('pending');
    expect((await loginAs(app, 'guru11@x.id')).res.status).toBe(401);
    // approval tidak bisa dilewati lewat Access Management
    for (const status of ['active', 'inactive']) await api('patch', `/api/access/users/${u.id}`, 'sa', { status }).expect(409);
    const req = await requestOf(id);
    expect(JSON.stringify(req)).not.toContain('password');
    await api('post', `/api/approvals/${req.id}/decide`, 'admin2', { decision: 'approve' }).expect(204);
    const g = await loginAs(app, 'guru11@x.id');
    expect(g.res.status).toBe(200);
    expect(g.res.body.user.roles).toEqual(['Guru']);
  });
  it('perbaikan nama/email draft ikut ke akun; email milik akun lain ditolak', async () => {
    const id = (await api('post', '/api/master/guru', 'admin', guruBody(12)).expect(201)).body.id;
    await api('patch', `/api/master/guru/${id}`, 'admin', { nama: 'Guru Baru', email: 'gurubaru@x.id' }).expect(200);
    expect(await userOf('gurubaru@x.id')).toMatchObject({ name: 'Guru Baru', status: 'pending' });
    expect((await api('patch', `/api/master/guru/${id}`, 'admin', { email: 'staff@x.id' }).expect(409)).body.error.details.email).toBeTruthy();
    expect((await api('get', `/api/master/guru/${id}`, 'admin')).body.item.email).toBe('gurubaru@x.id'); // dibatalkan utuh
  });
  it('akun Guru yang sudah ada dihubungkan tanpa mengubah password; akun bukan guru ditolak tanpa sisa data', async () => {
    const uid = await addUser(db, { email: 'gurulama@x.id', roles: ['Guru'] });
    const id = (await api('post', '/api/master/guru', 'admin', { ...guruBody(13), email: 'gurulama@x.id', password: 'LainSekali123' }).expect(201)).body.id;
    expect((await api('get', `/api/master/guru/${id}`, 'admin')).body.item.user_id).toBe(uid);
    expect((await loginAs(app, 'gurulama@x.id')).res.status).toBe(200);
    expect((await api('post', '/api/master/guru', 'admin', { ...guruBody(14), email: 'staff@x.id' }).expect(409)).body.error.details.email).toBeTruthy();
    expect(await db.query(`SELECT 1 FROM guru WHERE email = 'staff@x.id'`)).toEqual([]);
  });
  it('guru tanpa akun (data lama atau akunnya dihapus): SA atau Admin membuatkan akun', async () => {
    const id = await makeGuru(15);
    await api('post', `/api/master/guru/${id}/account`, 'sa', { password: PASSWORD }).expect(409);
    await request(app).delete(`/api/access/users/${(await userOf('guru15@x.id'))!.id}`).set(bearer(t.sa!)).expect(204);
    await api('post', `/api/master/guru/${id}/account`, 'staff', { password: PASSWORD }).expect(403);
    await api('post', `/api/master/guru/${id}/account`, 'admin', { password: PASSWORD }).expect(201);
    expect((await loginAs(app, 'guru15@x.id')).res.status).toBe(200);
  });
  it('akun ikut nonaktif dan aktif bersama master guru; akun dengan role lain tidak disentuh', async () => {
    const putuskan = async (id: string, aksi: 'deactivate' | 'activate') => {
      await api('post', `/api/master/guru/${id}/${aksi}`, 'admin').expect(202);
      await api('post', `/api/approvals/${(await requestOf(id)).id}/decide`, 'admin2', { decision: 'approve' }).expect(204);
    };
    const id = await makeGuru(16);
    const sesi = await loginAs(app, 'guru16@x.id');
    await putuskan(id, 'deactivate');
    expect((await loginAs(app, 'guru16@x.id')).res.status).toBe(401);
    expect((await request(app).get('/api/auth/me').set(bearer(sesi.token))).status).toBe(401);
    expect((await request(app).post('/api/auth/refresh').set('Cookie', sesi.cookie!)).status).toBe(401);
    await putuskan(id, 'activate');
    expect((await loginAs(app, 'guru16@x.id')).res.status).toBe(200);

    const uid = await addUser(db, { email: 'rangkap@x.id', roles: ['Guru', 'Admin'] });
    const rangkap = await makeGuru(17);
    await db.query('UPDATE guru SET user_id = $2 WHERE id = $1', [rangkap, uid]);
    await putuskan(rangkap, 'deactivate');
    expect((await loginAs(app, 'rangkap@x.id')).res.status).toBe(200);
  });
});

describe('jadwal', () => {
  let guruId: string, ruangId: string, ruang2: string;
  const body = (o: object = {}) => ({ program_id: programs.inggris, level_id: level.id, guru_id: guruId, ruang_id: ruangId, hari: 1, ...jam, ...o });
  beforeAll(async () => {
    guruId = await makeGuru(2);
    ruangId = (await api('post', '/api/master/ruang', 'staff', { kode: 'R1' })).body.id;
    ruang2 = (await api('post', '/api/master/ruang', 'staff', { kode: 'R2' })).body.id;
  });
  it('validasi jam, tanggal, dan level-program', async () => {
    await api('post', '/api/master/jadwal', 'staff', body({ jam_selesai: '08:00' })).expect(400);
    await api('post', '/api/master/jadwal', 'staff', body({ tanggal_selesai: '2026-01-01' })).expect(400);
    await api('post', '/api/master/jadwal', 'staff', body({ program_id: programs.coding })).expect(409);
  });
  it('bentrok guru/ruang terdeteksi, periode berbeda tidak bentrok', async () => {
    const id = (await api('post', '/api/master/jadwal?submit=1', 'staff', body())).body.id;
    // pending pun sudah memblokir
    await api('post', '/api/master/jadwal', 'staff', body({ ruang_id: ruang2, jam_mulai: '10:00', jam_selesai: '11:00' })).expect(409);
    const daftar = (await api('get', '/api/approvals?view=pending&pageSize=500', 'admin')).body;
    expect(daftar.items.find((x: any) => x.entity_id === id).summary).toBe('Jadwal Senin 09:00-10:30');
    expect(daftar.rujukan).toMatchObject({ guru_id: { [guruId]: guruBody(2).nama }, ruang_id: { [ruangId]: 'R1' }, level_id: { [level.id]: 'Beginner' }, program_id: { [programs.inggris!]: 'Bahasa Inggris' } });
    const g2 = await makeGuru(3);
    await api('post', '/api/master/jadwal', 'staff', body({ guru_id: g2, jam_mulai: '10:00', jam_selesai: '11:00' })).expect(409);
    // jam bersinggungan tepat (selesai = mulai) boleh
    await api('post', '/api/master/jadwal', 'staff', body({ jam_mulai: '10:30', jam_selesai: '11:30' })).expect(201);
    // periode berbeda boleh
    await api('post', '/api/master/jadwal', 'staff', body({ tanggal_mulai: '2027-07-01', tanggal_selesai: '2027-12-31' })).expect(201);
    // hari berbeda boleh
    await api('post', '/api/master/jadwal', 'staff', body({ hari: 2 })).expect(201);
    const rid = ((await api('get', '/api/approvals?view=pending&pageSize=500', 'admin')).body.items as any[]).find((x) => x.entity_id === id).id;
    await api('post', `/api/approvals/${rid}/decide`, 'admin', { decision: 'approve' }).expect(204);
    const row = (await api('get', `/api/master/jadwal/${id}`, 'admin')).body.item;
    expect(row.jam_mulai).toBe('09:00');
    expect(row.tanggal_mulai).toBe('2027-01-01');
  });
  it('guru dengan akun hanya melihat jadwal sendiri; siswa belum melihat apa pun', async () => {
    const g = await makeGuru(4);
    t.guru4 = (await loginAs(app, 'guru4@x.id')).token;
    // password awal dibuatkan staf, jadi harus diganti dulu
    await api('get', '/api/master/jadwal', 'guru4').expect(403);
    t.guru4 = (await api('post', '/api/auth/password', 'guru4', { current: PASSWORD, next: 'kopi-pagi-hujan' }).expect(200)).body.accessToken;
    const id = (await api('post', '/api/master/jadwal?submit=1', 'staff', body({ guru_id: g, hari: 5 }))).body.id;
    const rid = ((await api('get', '/api/approvals?view=pending&pageSize=500', 'admin')).body.items as any[]).find((x) => x.entity_id === id).id;
    await api('post', `/api/approvals/${rid}/decide`, 'admin', { decision: 'approve' }).expect(204);
    const mine = (await api('get', '/api/master/jadwal?pageSize=500', 'guru4')).body.items as any[];
    expect(mine.length).toBe(1);
    expect(mine[0].id).toBe(id);
    expect((await api('get', '/api/master/jadwal?pageSize=500', 'siswa')).body.items).toEqual([]);
  });
  it('menonaktifkan guru/level yang masih dipakai jadwal ditolak', async () => {
    await api('post', `/api/master/guru/${guruId}/deactivate`, 'admin').expect(409);
  });
});

describe('inbox approval', () => {
  it('SA, Admin, dan Principal melihat antrean; Staff hanya miliknya', async () => {
    await api('get', '/api/approvals?view=pending&pageSize=500', 'staff').expect(403);
    await api('get', '/api/approvals?view=mine&pageSize=500', 'staff').expect(200);
    await api('get', '/api/approvals?view=history&pageSize=500', 'principal').expect(200);
    expect(((await api('get', '/api/approvals?view=history&pageSize=500', 'sa')).body.items as any[]).length).toBeGreaterThan(0);
  });
  it('tanpa login ditolak', async () => {
    await request(app).get('/api/master/buku').expect(401);
  });
});

describe('paging dan pencarian', () => {
  it('default 8 per halaman dengan total, halaman 2 berisi sisanya', async () => {
    const p1 = (await api('get', '/api/master/level', 'principal')).body;
    expect(p1.pageSize).toBe(8);
    expect(p1.items.length).toBe(8);
    expect(p1.total).toBeGreaterThan(21);
    const p3 = (await api('get', `/api/master/level?page=${Math.ceil(p1.total / 8)}`, 'principal')).body;
    expect(p3.items.length).toBe(p1.total % 8 || 8);
  });
  it('pencarian memakai nama level dan nama program, aman dari karakter %', async () => {
    const a = (await api('get', '/api/master/level?q=sma', 'principal')).body;
    expect(a.total).toBe(3);
    const b = (await api('get', '/api/master/level?q=coding', 'principal')).body;
    expect(b.items.every((l: any) => l.program_id === programs.coding)).toBe(true);
    expect((await api('get', '/api/master/level?q=%25', 'principal')).body.total).toBe(0);
  });
  it('pencarian jadwal lewat nama guru', async () => {
    const r = (await api('get', '/api/master/jadwal?q=Guru%20ck', 'admin')).body;
    expect(r.total).toBeGreaterThan(0);
  });
  it('access users dan audit ikut paging', async () => {
    const u = (await api('get', '/api/access/users?q=admin2', 'sa')).body;
    expect(u.total).toBe(1);
    expect((await api('get', '/api/audit', 'sa')).body.items.length).toBe(8);
  });
});

describe('setujui banyak', () => {
  const bisa = async (who: string, jenis = '') => (await api('get', `/api/approvals/bisa-disetujui${jenis && `?jenis=${jenis}`}`, who).expect(200)).body as { items: any[]; total: number; dilewati: number };
  const status = async (key: string, id: string) => (await api('get', `/api/master/${key}/${id}`, 'sa')).body.item.status;
  // sisa pengajuan dari tes lain dibatalkan agar jumlah di bawah pasti
  const bersihkan = () => db.query(`UPDATE approval_requests SET status = 'cancelled', decided_at = now() WHERE status = 'pending'`);

  it('per jenis hanya menyetujui jenis itu; angka tab dan saringan jenis benar', async () => {
    await bersihkan();
    const lv = (await api('post', '/api/master/level?submit=1', 'admin', { program_id: programs.coding, nama: 'Massal A' })).body.id;
    const gr = (await api('post', '/api/master/guru?submit=1', 'admin', guruBody(71))).body.id;
    const d = (await api('get', '/api/approvals?view=pending&jenis=guru', 'admin2')).body;
    expect(d.items.every((i: any) => i.entity_type === 'guru')).toBe(true);
    expect(d.jumlah.level).toBeGreaterThanOrEqual(1);
    const g = await bisa('admin2', 'guru');
    expect(g.items.map((i) => i.entity_type)).toEqual(g.items.map(() => 'guru'));
    const r = (await api('post', '/api/approvals/setujui-banyak', 'admin2', { ids: g.items.map((i) => i.id) }).expect(200)).body;
    expect(r).toMatchObject({ disetujui: g.items.length, gagal: [] });
    expect(await status('guru', gr)).toBe('approved');
    expect(await status('level', lv)).toBe('pending');
  });
  it('buatan sendiri ikut disetujui, untuk Admin maupun SA', async () => {
    await bersihkan();
    const id = (await api('post', '/api/master/level?submit=1', 'admin', { program_id: programs.coding, nama: 'Massal B' })).body.id;
    const punya = await bisa('admin');
    expect(punya).toMatchObject({ total: 1, dilewati: 0 });
    const rid = punya.items[0].id;
    const r = (await api('post', '/api/approvals/setujui-banyak', 'admin', { ids: [rid] })).body;
    expect(r).toMatchObject({ disetujui: 1, gagal: [] });
    expect(await status('level', id)).toBe('approved');
    const sa = (await api('post', '/api/master/level?submit=1', 'sa', { program_id: programs.coding, nama: 'Massal C' })).body.id;
    const s = await bisa('sa');
    await api('post', '/api/approvals/setujui-banyak', 'sa', { ids: s.items.map((i) => i.id) }).expect(200);
    expect(await status('level', sa)).toBe('approved');
  });
  it('yang saling bergantung disetujui berurutan, yang gagal tidak membatalkan yang lain', async () => {
    await bersihkan();
    const guru = await makeGuru(72);
    const ruang = (await api('post', '/api/master/ruang', 'admin', { kode: 'MASSAL-1' })).body.id;
    const jadwal = (await api('post', '/api/master/jadwal?submit=1', 'admin', { program_id: level.program_id, level_id: level.id, guru_id: guru, ruang_id: ruang, hari: 7, ...jam })).body.id;
    await api('post', '/api/approvals/setujui-banyak', 'admin2', { ids: (await bisa('admin2')).items.map((i) => i.id) }).expect(200);
    // jadwal dan gurunya sama-sama diajukan nonaktif: guru baru bisa setelah jadwalnya
    await api('post', `/api/master/jadwal/${jadwal}/deactivate`, 'admin').expect(202);
    await db.query(`INSERT INTO approval_requests (entity_type, entity_id, action, summary, requested_by) SELECT 'guru', $1, 'deactivate', 'Guru uji', id FROM users WHERE email = 'admin@x.id'`, [guru]);
    // buku dengan stok yang tidak cukup lagi: gagal
    const buku = (await api('post', '/api/master/buku?submit=1', 'admin', { judul: 'Buku Massal', penerbit: 'Penerbit', harga_jual: 1, harga_beli: 1, stok: 5, program_id: level.program_id, level_id: level.id })).body.id;
    const b1 = (await bisa('admin2', 'buku')).items.map((i) => i.id);
    await api('post', '/api/approvals/setujui-banyak', 'admin2', { ids: b1 });
    await pengajuanStokLama(buku, 5, { stok: 0 });
    await db.query('UPDATE buku SET stok = 2 WHERE id = $1', [buku]);
    const p = await bisa('admin2');
    const r = (await api('post', '/api/approvals/setujui-banyak', 'admin2', { ids: p.items.map((i) => i.id) }).expect(200)).body;
    expect(r.disetujui).toBe(2);
    expect(r.gagal).toHaveLength(1);
    expect(r.gagal[0].entity_type).toBe('buku');
    expect(await status('jadwal', jadwal)).toBe('inactive');
    expect(await status('guru', guru)).toBe('inactive');
  });
  it('Staff tidak boleh', async () => {
    await api('get', '/api/approvals/bisa-disetujui', 'staff').expect(403);
    const id = (await api('post', '/api/master/level?submit=1', 'admin', { program_id: programs.coding, nama: 'Massal D' })).body.id;
    const rid = (await bisa('sa')).items.at(-1).id;
    expect((await api('post', '/api/approvals/setujui-banyak', 'staff', { ids: [rid] })).body.disetujui).toBe(0);
    expect(await status('level', id)).toBe('pending');
  });
});

describe('akun mengikuti data guru', () => {
  const setuju = async (id: string, who: string) => api('post', `/api/approvals/${(await db.query<{ id: string }>(`SELECT id FROM approval_requests WHERE entity_id = $1 AND status = 'pending'`, [id]))[0]!.id}/decide`, who, { decision: 'approve' });
  it('nama dan email yang disetujui berlaku di akunnya; email akun lain ditolak; nama tidak diubah dari Profil', async () => {
    const id = await makeGuru(31);
    expect((await api('patch', `/api/master/guru/${id}`, 'admin', { email: 'staff@x.id' }).expect(409)).body.error.details.email).toBeTruthy();
    await api('patch', `/api/master/guru/${id}`, 'admin', { nama: 'Nama Betul', email: 'betul31@x.id' }).expect(202);
    expect((await loginAs(app, 'guru31@x.id')).res.status).toBe(200); // belum disetujui
    expect((await setuju(id, 'admin2')).status).toBe(204);
    expect((await loginAs(app, 'guru31@x.id')).res.status).toBe(401);
    const { res, token } = await loginAs(app, 'betul31@x.id');
    expect(res.body.user).toMatchObject({ name: 'Nama Betul', data_guru: true });
    await request(app).patch('/api/auth/me').set(bearer(token)).send({ name: 'Lain' }).expect(403);
  });
  it('akun yang juga HR & Keuangan hanya ikut berubah bila SA yang menyetujui', async () => {
    const id = await makeGuru(32);
    const uid = await addUser(db, { email: 'hrguru@x.id', roles: ['HRKeuangan', 'Guru'] });
    await db.query('UPDATE guru SET user_id = $2 WHERE id = $1', [id, uid]);
    await api('patch', `/api/master/guru/${id}`, 'admin', { nama: 'Bu Hana' }).expect(202);
    expect((await setuju(id, 'admin2')).status).toBe(403);
    expect((await setuju(id, 'sa')).status).toBe(204);
    expect((await db.query('SELECT name, email FROM users WHERE id = $1', [uid]))[0]).toEqual({ name: 'Bu Hana', email: 'hrguru@x.id' }); // email tidak diubah, jadi tetap
  });
  it('akun yang juga Admin hanya ikut berubah bila Admin atau SA yang menyetujui', async () => {
    const id = await makeGuru(33);
    const uid = await addUser(db, { email: 'adminguru@x.id', roles: ['Admin', 'Guru'] });
    await db.query('UPDATE guru SET user_id = $2 WHERE id = $1', [id, uid]);
    await expect(db.transaction((tx) => syncGuruAccount(tx, id, ['email'], ['KoorProgram']))).rejects.toMatchObject({ status: 403 });
    expect((await db.query('SELECT email FROM users WHERE id = $1', [uid]))[0]).toEqual({ email: 'adminguru@x.id' });
    await api('patch', `/api/master/guru/${id}`, 'admin', { nama: 'Bu Rina' }).expect(202);
    expect((await setuju(id, 'admin2')).status).toBe(204);
    expect((await db.query('SELECT name FROM users WHERE id = $1', [uid]))[0]).toEqual({ name: 'Bu Rina' });
  });
  it('peran Guru dari Akun pengguna langsung punya data guru, dan akun yang dibuat ulang tersambung lagi', async () => {
    const buat = () => api('post', '/api/access/users', 'sa', { name: 'Rangkap Dua', email: 'rd@x.id', password: PASSWORD, roles: ['Staff'] }).expect(201);
    await buat();
    const id = async () => (await db.query<{ id: string }>(`SELECT id FROM users WHERE email = 'rd@x.id' AND deleted_at IS NULL`))[0]!.id;
    const guru = () => db.query(`SELECT nama, status, user_id FROM guru WHERE email = 'rd@x.id'`);
    await api('put', `/api/access/users/${await id()}/roles`, 'sa', { roles: ['Staff', 'Guru'] }).expect(204);
    expect(await guru()).toEqual([{ nama: 'Rangkap Dua', status: 'approved', user_id: await id() }]);
    await api('delete', `/api/access/users/${await id()}`, 'sa').expect(204);
    await buat();
    await api('put', `/api/access/users/${await id()}/roles`, 'sa', { roles: ['Guru'] }).expect(204);
    expect(await guru()).toEqual([{ nama: 'Rangkap Dua', status: 'approved', user_id: await id() }]);
  });
});
