import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { hapusDataPendaftar } from '../src/modules/siswa/retensi';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let ctx: Awaited<ReturnType<typeof setup>>;
let siswa = '', guru = '', admin = '', prog = 0, lv = '';
const one = async (sql: string, a: unknown[] = []) => (await ctx.db.query<any>(sql, a))[0]!;
const daftar = async (email: string) => {
  const r = await request(ctx.app).post('/api/public/registrasi').send({ nama: 'Calon Siswa', alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-05-17', email, hp: '081234567890', password: PASSWORD, setuju: true, metode: 'tunai', programs: [{ program_id: prog, level_id: lv }] }).expect(201);
  return (await one('SELECT id FROM registrasi WHERE kode = $1', [r.body.kode])).id as string;
};

beforeAll(async () => {
  ctx = await setup();
  for (const [e, r] of [['s', 'Siswa'], ['g', 'Guru'], ['a', 'Admin']] as const) await addUser(ctx.db, { email: `${e}@x.id`, roles: [r], name: `Akun ${e}` });
  [siswa, guru, admin] = await Promise.all(['s', 'g', 'a'].map(async (e) => (await loginAs(ctx.app, `${e}@x.id`)).token)) as [string, string, string];
  ({ id: lv, program_id: prog } = await one(`SELECT id, program_id FROM levels WHERE status = 'approved' AND nama <> 'Placement Test' ORDER BY program_id, urutan LIMIT 1`));
});

describe('akses siswa', () => {
  it('tidak bisa mengganti nama akunnya langsung; staf tetap bisa', async () => {
    await request(ctx.app).patch('/api/auth/me').set(bearer(siswa)).send({ name: 'Admin ECC' }).expect(403);
    await request(ctx.app).patch('/api/auth/me').set(bearer(guru)).send({ name: 'Guru Baru' }).expect(200);
  });
  it('tidak bisa membuka rincian jadwal kelas lain walau tahu id-nya', async () => {
    const g = (await one(`INSERT INTO guru (nama, email, status) VALUES ('Guru Lain', 'lain@x.id', 'approved') RETURNING id`)).id;
    const r = (await one(`INSERT INTO ruang (kode) VALUES ('RX') RETURNING id`)).id;
    const j = (await one(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status, catatan) VALUES ($1,$2,$3,$4,1,'09:00','10:00','2026-01-01','2030-01-01','approved','internal') RETURNING id`, [prog, lv, g, r])).id;
    await request(ctx.app).get(`/api/master/jadwal/${j}`).set(bearer(siswa)).expect(404);
    await request(ctx.app).get(`/api/master/jadwal/${j}`).set(bearer(admin)).expect(200);
    expect((await request(ctx.app).get('/api/master/jadwal').set(bearer(siswa)).expect(200)).body.items).toEqual([]);
  });
});

describe('permintaan yang rusak dijawab 4xx', () => {
  it('alamat, karakter kosong, encoding, dan angka terlalu besar', async () => {
    const get = (u: string) => request(ctx.app).get(u).set(bearer(admin));
    await get('/api/siswa/%E0%A4%A').expect(400);
    await get('/api/siswa?q=%00').expect(400);
    await get('/api/siswa?q=a&q=b').expect(400);
    await get('/api/siswa?page=99999999999999999999').expect(400);
    await request(ctx.app).post('/api/auth/login').send({ email: 'a\u0000@x.id', password: 'x' }).expect(400);
    await request(ctx.app).post('/api/auth/login').set('Content-Type', 'application/json; charset=aneh').send('{}').expect(415);
    await request(ctx.app).post('/api/auth/login').set('Content-Type', 'application/json').set('Content-Encoding', 'aneh').send('{}').expect(415);
    await request(ctx.app).post('/api/master/ruang').set(bearer(admin)).send({ kode: 'R\u0000X' }).expect(400);
    await request(ctx.app).post('/api/auth/login').set('Content-Type', 'application/json').send('null').expect(400);
  });
});

describe('masa simpan data pendaftar', () => {
  it('yang ditolak atau dibatalkan dihapus setelah 90 hari; lainnya utuh', async () => {
    const [lama, baru, batal, tunggu] = [await daftar('p1@x.id'), await daftar('p2@x.id'), await daftar('p3@x.id'), await daftar('p4@x.id')];
    await ctx.db.query(`UPDATE registrasi SET status = 'rejected', reason = 'Penuh', bukti_nama = 'a.png', bukti_tipe = 'image/png', bukti_data = '\\x00'::bytea, decided_at = now() - interval '91 days' WHERE id = $1`, [lama]);
    await ctx.db.query(`UPDATE registrasi SET status = 'rejected', decided_at = now() - interval '89 days' WHERE id = $1`, [baru]);
    await ctx.db.query(`UPDATE registrasi SET status = 'cancelled', created_at = now() - interval '91 days' WHERE id = $1`, [batal]);
    await ctx.db.query(`UPDATE registrasi SET created_at = now() - interval '400 days' WHERE id = $1`, [tunggu]);
    expect(await hapusDataPendaftar(ctx.db)).toBe(2);
    expect(await hapusDataPendaftar(ctx.db)).toBe(0);
    const r = await one('SELECT *, tgl_lahir::text AS lahir FROM registrasi WHERE id = $1', [lama]);
    expect(r).toMatchObject({ status: 'rejected', nama: 'Data sudah dihapus', email: '', lahir: '2000-01-01', hp: null, bukti_data: null, bukti_nama: null, password_hash: null, reason: null, setuju_nama: null });
    expect(JSON.stringify(r)).not.toContain('Calon Siswa');
    expect(await one('SELECT count(*)::int AS n FROM registrasi_program WHERE registrasi_id = $1', [lama])).toEqual({ n: 1 });
    for (const id of [baru, tunggu]) expect((await one('SELECT nama FROM registrasi WHERE id = $1', [id])).nama).toBe('Calon Siswa');
    await request(ctx.app).get(`/api/registrasi/${lama}`).set(bearer(admin)).expect(200);
    await daftar('p1@x.id'); // emailnya bisa dipakai mendaftar lagi
  });
});
