import { beforeAll, describe, expect, it } from 'vitest';
import { rapikanDummy, resetDummy, seedAkunPeran, seedDummy } from '../src/scripts/dummy';
import request from 'supertest';
import { addUser, bearer, loginAs, setup } from './helpers';

describe('seed dummy', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  let adminId: string, saId: string;
  beforeAll(async () => {
    ctx = await setup();
    adminId = await addUser(ctx.db, { email: 'asli.admin@ecc.id', roles: ['Admin'] });
    saId = await addUser(ctx.db, { email: 'asli.sa@ecc.id', roles: ['SA'] });
    // akun admin yang kebetulan berdomain dummy tidak boleh ikut terhapus
    await addUser(ctx.db, { email: 'admin.demo@dummy.ecc.id', roles: ['Admin'] });
  });
  it('mengisi semua tabel, tidak menyentuh Admin/SA, dan bisa diulang', async () => {
    const before = await ctx.db.query<{ id: string; password_hash: string; name: string }>(`SELECT id, password_hash, name FROM users WHERE id IN ($1,$2)`, [adminId, saId]);
    const out = await seedDummy(ctx.db, { password: 'Dummy#12345' });
    expect(out.skipped).toBe(false);
    for (const t of ['guru', 'ruang', 'buku', 'jadwal', 'siswa', 'enrollment', 'nilai', 'absensi', 'ujian', 'ujian_peserta', 'registrasi', 'tarif', 'tagihan', 'pembayaran', 'raport'])
      expect((await ctx.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`))[0]!.n, t).toBeGreaterThan(8);
    for (const t of ['pesan', 'pesan_penerima', 'siswa_perubahan']) expect((await ctx.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`))[0]!.n, t).toBeGreaterThan(0);
    expect((await seedDummy(ctx.db, { password: 'x' })).skipped).toBe(true);
    const after = await ctx.db.query(`SELECT id, password_hash, name FROM users WHERE id IN ($1,$2)`, [adminId, saId]);
    expect(after).toEqual(before);
    expect((await loginAs(ctx.app, 'siswa01@dummy.ecc.id', 'Dummy#12345')).res.status).toBe(200);
  });
  it('akun guru dummy bisa masuk dan melihat jadwalnya', async () => {
    const g = await loginAs(ctx.app, 'guru1@dummy.ecc.id', 'Dummy#12345');
    expect(g.res.body.user.roles).toEqual(['Guru']);
    expect((await request(ctx.app).get('/api/master/jadwal').set(bearer(g.token))).body.total).toBeGreaterThan(0);
  });
  it('jadwal dummy tidak bentrok dan reset hanya menghapus dummy', async () => {
    const clash = await ctx.db.query(
      `SELECT 1 FROM jadwal a JOIN jadwal b ON a.id < b.id AND a.hari = b.hari AND a.jam_mulai < b.jam_selesai AND b.jam_mulai < a.jam_selesai
         AND (a.guru_id = b.guru_id OR a.ruang_id = b.ruang_id)`);
    expect(clash.length).toBe(0);
    await resetDummy(ctx.db);
    expect((await ctx.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM siswa`))[0]!.n).toBe(0);
    expect((await ctx.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM users WHERE email IN ('asli.admin@ecc.id','asli.sa@ecc.id','admin.demo@dummy.ecc.id')`))[0]!.n).toBe(3);
    expect((await ctx.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM levels`))[0]!.n).toBeGreaterThan(20);
  });
  it('mode master hanya mengisi master data', async () => {
    const out = await seedDummy(ctx.db, { password: 'Dummy#12345', masterOnly: true });
    expect(Object.keys((out as { counts: Record<string, number> }).counts).sort()).toEqual(['akun guru', 'buku', 'guru', 'jadwal', 'ruang', 'tarif']);
    for (const t of ['siswa', 'registrasi', 'tagihan', 'pesan', 'ujian']) expect((await ctx.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`))[0]!.n, t).toBe(0);
    expect((await seedDummy(ctx.db, { password: 'x', masterOnly: true })).skipped).toBe(true);
    await resetDummy(ctx.db);
    expect((await ctx.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM guru`))[0]!.n).toBe(0);
  });
  it('akun contoh per peran: lengkap, tidak dobel, dan hanya memegang programnya', async () => {
    await seedDummy(ctx.db, { password: 'Dummy#12345', masterOnly: true });
    const tanpaAdmin = await seedAkunPeran(ctx.db, { password: 'Dummy#12345' });
    expect(new Set(tanpaAdmin.map((a) => a.peran))).toEqual(new Set(['KoorProgram', 'KoorLevel', 'FrontOffice', 'HRKeuangan', 'Staff', 'Principal']));
    expect((await seedAkunPeran(ctx.db, { password: 'lain#12345', denganAdmin: true })).map((a) => a.peran)).toEqual(['Admin']);
    expect(await seedAkunPeran(ctx.db, { password: 'x', denganAdmin: true })).toEqual([]);
    const kode = async (email: string) => {
      const { res } = await loginAs(ctx.app, `${email}@dummy.ecc.id`, 'Dummy#12345');
      expect(res.status, email).toBe(200);
      return res.body.user;
    };
    expect((await kode('koor.inggris')).program_ids).toHaveLength(1);
    expect((await kode('koor.inggris')).jenis_ujian).toEqual(['ujian']);
    expect((await kode('koor.bimbel')).program_ids).toHaveLength(2);
    expect((await kode('koor.bimbel')).jenis_ujian).toEqual(['tryout']);
    expect((await kode('level.bimbel')).level_ids).toHaveLength(3);
    for (const e of ['front', 'keuangan', 'staff', 'principal']) await kode(e);
  });
  it('data dummy lama disesuaikan sekali, data pengguna tidak disentuh', async () => {
    await ctx.db.query(`UPDATE guru SET program_ids = '{}'`);
    await ctx.db.query(`UPDATE buku SET level_id = NULL WHERE id IN (SELECT id FROM buku WHERE created_by IS NULL LIMIT 1)`);
    await ctx.db.query(`INSERT INTO ujian (nama, jenis, program_id, tanggal, biaya, created_by) SELECT 'Punya pengguna', 'ujian', id, '2027-01-10', 0, $1 FROM programs WHERE code = 'bimbel'`, [adminId]);
    const a = await rapikanDummy(ctx.db);
    expect(a.guru).toBeGreaterThan(0);
    expect(a.buku).toBeGreaterThan(0);
    expect(await rapikanDummy(ctx.db)).toEqual({ buku: 0, guru: 0, ujian: 0 });
    expect((await ctx.db.query<{ jenis: string }>(`SELECT jenis FROM ujian WHERE nama = 'Punya pengguna'`))[0]!.jenis).toBe('ujian');
  });
});
