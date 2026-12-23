import { beforeAll, describe, expect, it } from 'vitest';
import { resetDummy, seedDummy } from '../src/scripts/dummy';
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
});
