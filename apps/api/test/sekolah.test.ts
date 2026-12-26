import { kunciSekolah, type Role } from '@ecc/shared';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let ctx: Awaited<ReturnType<typeof setup>>;
const t: Record<string, string> = {};
let level: { id: string; program_id: number }, ana = '';
const api = (m: 'get' | 'post' | 'patch', url: string, who: string, body?: object) => { const r = (request(ctx.app) as any)[m]('/api' + url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const one = async (sql: string, a: unknown[] = []) => (await ctx.db.query<any>(sql, a))[0];
const idDari = async (nama: string) => (await one('SELECT id FROM sekolah WHERE nama = $1', [nama])).id as string;
const sekolahAna = async () => (await one('SELECT sekolah FROM siswa WHERE id = $1', [ana])).sekolah;
const daftar = (email: string, sekolah: string) => request(ctx.app).post('/api/public/registrasi').send({ nama: 'Calon Siswa', alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email, hp: '081255554444', password: PASSWORD, setuju: true, metode: 'tunai', sekolah, kecamatan: 'Tebet', programs: [{ program_id: level.program_id, level_id: level.id }] }).expect(201);
const luar = async () => (await api('get', '/sekolah/luar-daftar', 'staff').expect(200)).body.items.map((x: any) => x.nama);

beforeAll(async () => {
  ctx = await setup();
  const peran: Record<string, Role> = { admin: 'Admin', staff: 'Staff', kp: 'KoorProgram', guru: 'Guru', principal: 'Principal', ana: 'Siswa' };
  const id: Record<string, string> = {};
  for (const [k, r] of Object.entries(peran)) { id[k] = await addUser(ctx.db, { email: `${k}@x.id`, roles: [r], name: k }); t[k] = (await loginAs(ctx.app, `${k}@x.id`)).token; }
  level = await one(`SELECT l.id, l.program_id FROM levels l JOIN programs p ON p.id = l.program_id WHERE p.code = 'inggris' AND l.status = 'approved' ORDER BY l.urutan LIMIT 1`);
  ana = (await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, hp, sekolah, status, user_id) VALUES ('S-1','Ana','2000-01-01','ana@x.id','081255554444','SMP 53','active',$1) RETURNING id`, [id.ana])).id;
});

describe('daftar sekolah', () => {
  it('publik mendapat 42 sekolah awal tanpa data lain', async () => {
    const { items } = (await request(ctx.app).get('/api/public/sekolah').expect(200)).body;
    expect(items).toHaveLength(42);
    expect(items[0]).toEqual({ nama: expect.any(String), jenjang: expect.any(String) });
  });
  it('kunci di SQL sama dengan di shared', async () => {
    for (const n of ['SMP Negeri 53  Jakarta', 'MTs Al-Anwariyah', 'mts n 5', 'SMA N 52', "SMA Al-Khairiyah's", '---', 'Sekolah Négeri'])
      expect((await one('SELECT sekolah_kunci($1) AS k', [n])).k).toBe(kunciSekolah(n));
  });
  it('ejaan pendaftar mengikuti daftar; yang tidak dikenal masuk ke daftar yang perlu dirapikan', async () => {
    await daftar('a@c.id', 'smp negeri 53 jakarta');
    await daftar('b@c.id', 'SMP Harapan');
    expect(await one(`SELECT sekolah, kecamatan FROM registrasi WHERE email = 'a@c.id'`)).toEqual({ sekolah: 'SMPN 53 Jakarta', kecamatan: null });
    expect(await luar()).toEqual(['SMP 53', 'SMP Harapan']);
  });
  it('menggabungkan mengubah siswa dan pengajuan yang menunggu', async () => {
    await api('post', '/siswa-perubahan', 'ana', { sekolah: 'SMP Harapan' }).expect(201);
    await api('post', '/sekolah/gabung', 'staff', { dari: 'smp 53', ke: await idDari('SMPN 53 Jakarta') }).expect(204);
    expect(await sekolahAna()).toBe('SMPN 53 Jakarta');
    await api('post', '/sekolah', 'staff', { nama: 'SMP Harapan Bangsa', jenjang: 'SMP', dari: 'SMP Harapan' }).expect(201);
    expect((await one(`SELECT payload->>'sekolah' AS s FROM siswa_perubahan WHERE status = 'pending'`)).s).toBe('SMP Harapan Bangsa');
    expect((await one(`SELECT sekolah FROM registrasi WHERE email = 'b@c.id'`)).sekolah).toBe('SMP Harapan Bangsa');
    expect(await luar()).toEqual([]);
  });
  it('mengubah nama ikut mengubah siswanya, dan nama kembar ditolak', async () => {
    const id = await idDari('SMPN 53 Jakarta');
    await api('patch', `/sekolah/${id}`, 'staff', { nama: 'smpn 121 jakarta' }).expect(409);
    await api('post', '/sekolah', 'staff', { nama: 'SMP Negeri 53 Jakarta', jenjang: 'SMP' }).expect(409);
    await api('post', '/sekolah', 'staff', { nama: '53', jenjang: 'SMP' }).expect(400);
    await api('patch', `/sekolah/${id}`, 'staff', { nama: 'SMPN 53 Jakarta Utara' }).expect(204);
    expect(await sekolahAna()).toBe('SMPN 53 Jakarta Utara');
    await api('patch', `/sekolah/${id}`, 'staff', { nama: 'SMPN 53 Jakarta' }).expect(204);
  });
  it('sekolah di daftar bisa digabung ke yang lain, lalu hilang dari daftar', async () => {
    const id = await idDari('SMPN 53 Jakarta');
    await api('post', '/sekolah/gabung', 'staff', { dari: 'SMPN 53 Jakarta', ke: id }).expect(400);
    await api('post', '/sekolah/gabung', 'staff', { dari: 'SMP Harapan Bangsa', ke: id }).expect(204);
    expect(await one(`SELECT 1 FROM sekolah WHERE nama = 'SMP Harapan Bangsa'`)).toBeUndefined();
  });
  it('nonaktif tidak muncul di formulir tetapi tetap dikenal', async () => {
    await api('patch', `/sekolah/${await idDari('SMPN 53 Jakarta')}`, 'staff', { aktif: false }).expect(204);
    expect((await request(ctx.app).get('/api/public/sekolah')).body.items.some((s: any) => s.nama === 'SMPN 53 Jakarta')).toBe(false);
    expect(await luar()).toEqual([]);
  });
  it('hak akses: jumlah siswa hanya untuk yang menerima rekap', async () => {
    const baca = async (who: string) => (await api('get', '/sekolah?q=smp negeri 53', who).expect(200)).body.items[0];
    expect(await baca('admin')).toMatchObject({ nama: 'SMPN 53 Jakarta', siswa: 1 });
    expect(await baca('staff')).not.toHaveProperty('siswa');
    for (const who of ['kp', 'guru', 'ana']) { await api('get', '/sekolah', who).expect(403); await api('post', '/sekolah', who, { nama: 'SMA Baru', jenjang: 'SMA' }).expect(403); }
    await api('get', '/sekolah', 'principal').expect(200);
    await api('post', '/sekolah/gabung', 'principal', { dari: 'x', ke: ana }).expect(403);
  });
});
