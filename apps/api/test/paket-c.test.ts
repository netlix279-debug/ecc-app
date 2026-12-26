import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { WALI_HUBUNGAN, type Role } from '@ecc/shared';
import { addUser, bearer, loginAs, setup } from './helpers';

/** Rekap belajar di detail siswa dan nama data di Riwayat perubahan. */
let ctx: Awaited<ReturnType<typeof setup>>;
const t: Record<string, string> = {}, uid: Record<string, string> = {}, s: Record<string, string> = {};
const PERAN: Record<string, Role> = { sa: 'SA', admin: 'Admin', kp: 'KoorProgram', front: 'FrontOffice', staff: 'Staff', hr: 'HRKeuangan', guru: 'Guru', guru2: 'Guru' };
const get = (url: string, who: string) => request(ctx.app).get(url).set(bearer(t[who]!));
const one = async (sql: string, a: unknown[] = []) => (await ctx.db.query<any>(sql, a))[0];

beforeAll(async () => {
  ctx = await setup();
  const { db } = ctx;
  const lv = async (kode: string) => one(`SELECT l.id, l.program_id FROM levels l JOIN programs p ON p.id = l.program_id WHERE p.code = $1 ORDER BY l.nama LIMIT 1`, [kode]);
  const ing = await one(`SELECT l.id, l.program_id FROM levels l JOIN programs p ON p.id = l.program_id WHERE p.code = 'inggris' AND l.nama = 'Beginner'`), lain = await lv('coding');
  for (const [k, r] of Object.entries(PERAN)) uid[k] = await addUser(db, { email: `${k}@x.id`, roles: [r], name: k });
  await db.query('INSERT INTO user_program (user_id, program_id) VALUES ($1,$2)', [uid.kp, ing.program_id]);
  await Promise.all(Object.keys(PERAN).map(async (k) => { t[k] = (await loginAs(ctx.app, `${k}@x.id`)).token; }));
  const ruang = (await one(`INSERT INTO ruang (kode) VALUES ('A1') RETURNING id`)).id;
  const guru = (await one(`INSERT INTO guru (nama, email, status, user_id, program_ids) VALUES ('Bu Satu','g@x.id','approved',$1,$2) RETURNING id`, [uid.guru, [ing.program_id]])).id;
  const jadwal = async (l: any, hari: number) => (await one(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,$5,'13:00','13:50','2026-01-01','2099-01-01','approved') RETURNING id`, [l.program_id, l.id, guru, ruang, hari])).id;
  const j = await jadwal(ing, 1);
  for (const n of ['Ana', 'Budi']) s[n] = (await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, status) VALUES ($1,$2,'2012-01-01',$3,'active') RETURNING id`, [`S-${n}`, n, `${n}@s.id`])).id;
  await db.query(`INSERT INTO enrollment (siswa_id, program_id, level_id, status) VALUES ($1,$2,$3,'active'), ($1,$4,$5,'active'), ($6,$4,$5,'active')`, [s.Ana, ing.program_id, ing.id, lain.program_id, lain.id, s.Budi]);
  for (const [tgl, st] of [['2026-01-05', 'hadir'], ['2026-01-12', 'alpa'], ['2026-01-19', 'hadir']]) await db.query(`INSERT INTO absensi (jadwal_id, siswa_id, tanggal, status) VALUES ($1,$2,$3,$4)`, [j, s.Ana, tgl, st]);
  const k = await one(`INSERT INTO komponen_nilai (level_id, nama, bobot, urutan) VALUES ($1,'Kuis',100,9) RETURNING id`, [ing.id]);
  await db.query('INSERT INTO nilai (siswa_id, komponen_id, nilai) VALUES ($1,$2,88)', [s.Ana, k.id]);
});

describe('kehadiran dan nilai di detail siswa', () => {
  const url = (n: string) => `/api/akademik/siswa/${s[n]}/belajar`;
  it('merangkum kehadiran dan nilai per program', async () => {
    const b = (await get(url('Ana'), 'admin').expect(200)).body;
    expect(b.absensi).toHaveLength(2);
    expect(b.absensi.find((x: any) => x.level === 'Beginner')).toMatchObject({ hadir: 2, alpa: 1, izin: 0, total: 3, terakhir: [{ tanggal: '2026-01-19', status: 'hadir' }, { status: 'alpa' }, { status: 'hadir' }] });
    expect(b.nilai.find((x: any) => x.level === 'Beginner').komponen).toEqual(expect.arrayContaining([expect.objectContaining({ nama: 'Kuis', nilai: 88 })]));
  });
  it('Front Office dan Staff tidak menerima nilai; koordinator dan guru hanya programnya', async () => {
    for (const who of ['front', 'staff']) { const b = (await get(url('Ana'), who).expect(200)).body; expect(b.nilai).toBeNull(); expect(b.absensi).toHaveLength(2); }
    for (const who of ['kp', 'guru']) { const b = (await get(url('Ana'), who).expect(200)).body; expect(b.absensi.map((x: any) => x.level)).toEqual(['Beginner']); expect(b.nilai).toHaveLength(1); }
  });
  it('siswa di luar cakupan tidak bisa dibuka', async () => {
    await get(url('Budi'), 'kp').expect(404);
    await get(url('Ana'), 'guru2').expect(404);
    await get(url('Ana'), 'hr').expect(403);
  });
});

describe('Riwayat perubahan', () => {
  it('memuat nama datanya dan bisa dicari dengan kata yang terbaca', async () => {
    await request(ctx.app).patch(`/api/siswa/${s.Ana}`).set(bearer(t.admin!)).send({ alamat: 'Jl. Baru 1', wali_nama: 'Ibu Ana', wali_hp: '081234567890', wali_hubungan: WALI_HUBUNGAN[0] }).expect((r: any) => expect(r.status).toBeLessThan(300));
    const x = (await get('/api/audit?q=mengubah%20data%20siswa', 'admin').expect(200)).body.items;
    expect(x[0]).toMatchObject({ action: 'siswa_update', actor_name: 'admin', objek: 'Ana' });
    expect((await get('/api/audit?q=login', 'admin').expect(200)).body.items[0].objek).toBeTruthy();
  });
});
