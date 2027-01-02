import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '@ecc/shared';
import { addUser, bearer, loginAs, setup } from './helpers';

/**
 * Batas akses peran: Koordinator Program hanya programnya, Koordinator Level hanya levelnya, Staff tanpa data uang, Front Office mengurus uang.
 * kpi memegang Bahasa Inggris, kpb memegang Bimbel dan Coding, klv memegang satu level Bahasa Inggris (Beginner).
 * Ana ikut Inggris, Budi ikut Coding, Cici ikut keduanya.
 */
let ctx: Awaited<ReturnType<typeof setup>>;
type Lv = { id: string; program_id: number };
const t: Record<string, string> = {}, uid: Record<string, string> = {}, g: Record<string, string> = {}, j: Record<string, string> = {}, s: Record<string, string> = {}, enr: Record<string, string> = {};
const bk: Record<string, string> = {}, tg: Record<string, string> = {}, uj: Record<string, string> = {}, rp: Record<string, string> = {};
let ing: Lv, ing2: Lv, cod: Lv, bimbel = 0;
const api = (m: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, who: string, body?: object) => {
  const r = (request(ctx.app) as any)[m](url).set(bearer(t[who]!));
  return body ? r.send(body) : r;
};
const geser = (n: number) => new Date(Date.now() + 7 * 36e5 + n * 864e5).toISOString().slice(0, 10);
const LALU = geser(-7);
const one = async (sql: string, a: unknown[] = []) => (await ctx.db.query<any>(sql, a))[0];
const items = async (url: string, who: string) => (await api('get', url, who).expect(200)).body.items as any[];
const nama = async (url: string, who: string, kolom = 'nama') => (await items(url, who)).map((x) => x[kolom]).sort();
const setujui = async (entity: string, who: string, extra: object = {}) => {
  const a = await one(`SELECT id FROM approval_requests WHERE entity_id = $1 AND status = 'pending'`, [entity]);
  return api('post', `/api/approvals/${a.id}/decide`, who, { decision: 'approve', ...extra });
};

beforeAll(async () => {
  ctx = await setup();
  const { db } = ctx;
  const lv = (kode: string, n: string) => one(`SELECT l.id, l.program_id FROM levels l JOIN programs p ON p.id = l.program_id WHERE p.code = $1 AND l.nama = $2`, [kode, n]);
  ing = await lv('inggris', 'Beginner'); 
  ing2 = await one(`INSERT INTO levels (program_id, nama, status) VALUES ($1, 'Lanjut', 'approved') RETURNING id, program_id`, [ing.program_id]);
  cod = await one(`INSERT INTO levels (program_id, nama, status) SELECT id, 'Zeta', 'approved' FROM programs WHERE code = 'coding' RETURNING id, program_id`);
  bimbel = (await one(`SELECT id FROM programs WHERE code = 'bimbel'`)).id;
  const peran: Record<string, Role> = { sa: 'SA', admin: 'Admin', principal: 'Principal', kpi: 'KoorProgram', kpb: 'KoorProgram', klv: 'KoorLevel', front: 'FrontOffice', front2: 'FrontOffice', hr: 'HRKeuangan', staff: 'Staff', gi: 'Guru', gc: 'Guru', ana: 'Siswa', budi: 'Siswa', cici: 'Siswa' };
  for (const [k, r] of Object.entries(peran)) uid[k] = await addUser(db, { email: `${k}@x.id`, roles: [r], name: k });
  await db.query('INSERT INTO user_program (user_id, program_id) VALUES ($1,$2),($3,$4),($3,$5)', [uid.kpi, ing.program_id, uid.kpb, cod.program_id, bimbel]);
  await db.query('INSERT INTO user_level (user_id, level_id) VALUES ($1,$2)', [uid.klv, ing.id]);
  await Promise.all(Object.keys(peran).map(async (k) => { t[k] = (await loginAs(ctx.app, `${k}@x.id`)).token; }));
  for (const [k, l] of [['gi', ing], ['gc', cod]] as const)
    g[k] = (await one(`INSERT INTO guru (nama, email, status, user_id, program_ids) VALUES ($1,$2,'approved',$3,$4) RETURNING id`, [`Guru ${k}`, `${k}@x.id`, uid[k], [l.program_id]])).id;
  const hari = new Date(LALU).getUTCDay() || 7;
  for (const [k, l, gr] of [['ing', ing, 'gi'], ['ing2', ing2, 'gi'], ['cod', cod, 'gc']] as const) {
    const ruang = (await one('INSERT INTO ruang (kode) VALUES ($1) RETURNING id', [`R${k}`])).id;
    j[k] = (await one(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'approved') RETURNING id`,
      [l.program_id, l.id, g[gr], ruang, hari, k === 'ing' ? '13:00' : k === 'ing2' ? '15:00' : '17:00', k === 'ing' ? '14:30' : k === 'ing2' ? '16:00' : '18:00', geser(-100), geser(200)])).id;
    bk[k] = (await one(`INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, status, program_id, level_id) VALUES ($1,'Uji',50000,30000,4,'approved',$2,$3) RETURNING id`, [`Buku ${k}`, l.program_id, l.id])).id;
    uj[k] = (await one(`INSERT INTO ujian (nama, jenis, program_id, level_id, tanggal) VALUES ($1,'ujian',$2,$3,$4) RETURNING id`, [`Ujian ${k}`, l.program_id, l.id, geser(5)])).id;
  }
  for (const n of ['ana', 'budi', 'cici']) s[n] = (await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, user_id, created_at) VALUES ($1,$2,'2000-01-01',$3,$4, now() - interval '400 days') RETURNING id`, [`ECC-${n}`, n, `${n}@x.id`, uid[n]])).id;
  for (const [n, l, k] of [['ana', ing, 'ing'], ['budi', cod, 'cod'], ['cici', ing, 'ing'], ['cici', cod, 'cod']] as const) {
    const key = `${n}-${k}`;
    enr[key] = (await one('INSERT INTO enrollment (siswa_id, program_id, level_id, mulai) VALUES ($1,$2,$3,$4) RETURNING id', [s[n], l.program_id, l.id, geser(-90)])).id;
    tg[key] = (await one(`INSERT INTO tagihan (nomor, siswa_id, jenis, enrollment_id, periode_mulai, periode_bulan, deskripsi, jumlah_kotor, jumlah, jatuh_tempo) VALUES ($1,$2,'course_fee',$3,'2026-01-01',1,$4,300000,300000,$5) RETURNING id`, [`T-${key}`, s[n], enr[key], `Biaya ${key}`, geser(-10)])).id;
    rp[key] = (await one(`INSERT INTO raport (siswa_id, program_id, level_id, periode, snapshot) VALUES ($1,$2,$3,'2026','{}') RETURNING id`, [s[n], l.program_id, l.id])).id;
    await db.query(`INSERT INTO absensi (jadwal_id, siswa_id, tanggal, status) VALUES ($1,$2,$3,'alpa')`, [j[k], s[n], LALU]);
  }
  await ctx.db.query('INSERT INTO ujian_peserta (ujian_id, siswa_id) VALUES ($1,$2),($1,$3)', [uj.cod, s.budi, s.cici]);
  for (const [l, h] of [[ing, 300000], [cod, 400000]] as const) await db.query(`INSERT INTO tarif (program_id, tipe, harga) VALUES ($1,'bulanan',$2)`, [l.program_id, h]);
});

describe('akun koordinator', () => {
  it('program atau level wajib dipilih, tersimpan, dan tampil di daftar akun', async () => {
    const isi = (roles: string[], x: object = {}) => ({ name: 'Koordinator Baru', email: `k${Math.random().toString(36).slice(2, 8)}@x.id`, password: 'Passw0rd!xyz', roles, ...x });
    await api('post', '/api/access/users', 'admin', isi(['KoorProgram'])).expect(400);
    await api('post', '/api/access/users', 'admin', isi(['KoorLevel'])).expect(400);
    const b = isi(['KoorProgram'], { program_ids: [ing.program_id] });
    const { id } = (await api('post', '/api/access/users', 'admin', b).expect(201)).body;
    expect((await items(`/api/access/users?q=${b.email}`, 'admin'))[0]).toMatchObject({ roles: ['KoorProgram'], program_ids: [ing.program_id] });
    await api('put', `/api/access/users/${id}/roles`, 'admin', { roles: ['Staff'] }).expect(204);
    expect((await ctx.db.query('SELECT 1 FROM user_program WHERE user_id = $1', [id]))).toHaveLength(0);
  });
  it('koordinator, Front Office, Staff, dan Principal tidak mengelola akun', async () => {
    for (const w of ['kpi', 'klv', 'front', 'staff', 'principal']) await api('get', '/api/access/users', w).expect(403);
  });
});

describe('Koordinator Program: data di luar programnya tidak terlihat dan tidak bisa diubah', () => {
  it('siswa: hanya programnya; siswa dua program terlihat keduanya, tetapi hanya program sendiri yang tampil', async () => {
    expect(await nama('/api/siswa', 'kpi')).toEqual(['ana', 'cici']); expect(await nama('/api/siswa', 'kpb')).toEqual(['budi', 'cici']);
    await api('get', `/api/siswa/${s.budi}`, 'kpi').expect(404);
    await api('patch', `/api/siswa/${s.budi}`, 'kpi', { alamat: 'x' }).expect(404);
    const c = (await api('get', `/api/siswa/${s.cici}`, 'kpi').expect(200)).body;
    expect(c.enrollments.map((e: any) => e.program_id)).toEqual([ing.program_id]);
    await api('patch', `/api/siswa/${s.cici}`, 'kpi', { alamat: 'Jl. Baru' }).expect(204);
    await api('post', `/api/siswa/${s.ana}/enrollments`, 'kpi', { program_id: cod.program_id, level_id: cod.id }).expect(403);
    await api('get', `/api/siswa/enrollments/${enr['cici-cod']}/jadwal`, 'kpi').expect(404);
    await api('put', `/api/siswa/enrollments/${enr['cici-cod']}/jadwal`, 'kpi', { jadwal_ids: [] }).expect(404);
    await api('patch', `/api/siswa/enrollments/${enr['budi-cod']}`, 'kpi', { status: 'berhenti' }).expect(404);
  });
  it('level, buku, guru, jadwal: tidak bisa dibuka, diubah, atau dibuat untuk program lain', async () => {
    expect(await nama('/api/master/buku?pageSize=50', 'kpi', 'judul')).toEqual(['Buku ing', 'Buku ing2']);
    expect((await items('/api/master/level?pageSize=100', 'kpi')).every((x) => x.program_id === ing.program_id)).toBe(true);
    expect(await nama('/api/master/guru', 'kpi')).toEqual(['Guru gi']);
    expect((await items('/api/master/jadwal?pageSize=50', 'kpi')).map((x) => x.id).sort()).toEqual([j.ing, j.ing2].sort());
    expect((await api('get', '/api/master/programs', 'kpi')).body.programs.map((p: any) => p.id)).toEqual([ing.program_id]);
    for (const u of [`level/${cod.id}`, `buku/${bk.cod}`, `guru/${g.gc}`, `jadwal/${j.cod}`]) await api('get', `/api/master/${u}`, 'kpi').expect(404);
    await api('patch', `/api/master/buku/${bk.cod}`, 'kpi', { stok: 99 }).expect(404);
    await api('patch', `/api/master/jadwal/${j.cod}`, 'kpi', { jam_mulai: '08:00' }).expect(404);
    await api('post', `/api/master/level/${cod.id}/deactivate`, 'kpi').expect(404);
    await api('post', '/api/master/level', 'kpi', { program_id: cod.program_id, nama: 'Curang' }).expect(400);
    await api('post', '/api/master/buku', 'kpi', { judul: 'Curang', penerbit: 'Uji', program_id: cod.program_id, level_id: cod.id, harga_jual: 1, harga_beli: 1, stok: 1 }).expect(400);
    await api('patch', `/api/master/buku/${bk.ing}`, 'kpi', { program_id: cod.program_id, level_id: cod.id }).expect(400);
  });
  it('absensi, nilai, ujian, raport', async () => {
    expect((await api('get', '/api/akademik/absensi/pertemuan', 'kpi').expect(200)).body.belum.concat((await api('get', '/api/akademik/absensi/pertemuan', 'kpi')).body.hari_ini).every((x: any) => x.guru === 'Guru gi')).toBe(true);
    await api('get', `/api/akademik/absensi/roster?jadwal_id=${j.cod}&tanggal=${LALU}`, 'kpi').expect(404);
    expect((await items('/api/akademik/absensi?pageSize=50', 'kpi')).every((x) => x.program !== 'Coding')).toBe(true);
    const lap = (await api('get', `/api/akademik/absensi/laporan?tanggal=${LALU}`, 'kpi').expect(200)).body;
    expect(lap.tidak_masuk.map((x: any) => x.nama).sort()).toEqual(['ana', 'cici']);
    await api('put', '/api/akademik/absensi', 'kpi', { jadwal_id: j.ing, tanggal: LALU, rows: [{ siswa_id: s.ana, status: 'hadir' }] }).expect(403); // koordinator tidak mengisi absensi
    await api('get', `/api/akademik/nilai/roster?level_id=${cod.id}`, 'kpi').expect((r: any) => expect([403, 404]).toContain(r.status));
    await api('put', `/api/akademik/komponen/${cod.id}`, 'kpi', { items: [{ nama: 'UAS', bobot: 100 }] }).expect((r: any) => expect([403, 404]).toContain(r.status));
    await api('put', `/api/akademik/komponen/${ing.id}`, 'kpi', { items: [{ nama: 'UAS', bobot: 100 }] }).expect(200);
    expect(await nama('/api/akademik/ujian', 'kpi')).toEqual(['Ujian ing', 'Ujian ing2']);
    expect((await api('get', `/api/akademik/ujian/${uj.cod}/peserta`, 'kpi').expect(200)).body.total).toBe(0);
    await api('patch', `/api/akademik/ujian/${uj.cod}`, 'kpi', { nama: 'Curang' }).expect(404);
    await api('post', '/api/akademik/ujian', 'kpi', { nama: 'Curang', jenis: 'ujian', program_id: cod.program_id, level_id: cod.id, tanggal: geser(9) }).expect(400);
    // jenis mengikuti program: Bahasa Inggris ujian, Bimbel try out, Coding belum memakai keduanya
    await api('post', '/api/akademik/ujian', 'kpi', { nama: 'Salah jenis', jenis: 'tryout', program_id: ing.program_id, level_id: ing2.id, tanggal: geser(40) }).expect(400);
    await api('post', '/api/akademik/ujian', 'admin', { nama: 'Ujian coding', jenis: 'ujian', program_id: cod.program_id, level_id: cod.id, tanggal: geser(40) }).expect(400);
    await api('post', '/api/akademik/ujian', 'kpi', { nama: 'Kuis', jenis: 'ujian', program_id: ing.program_id, level_id: ing2.id, tanggal: geser(40) }).expect(201);
    expect((await items('/api/raport', 'kpi')).map((x) => x.id).sort()).toEqual([rp['ana-ing'], rp['cici-ing']].sort());
    await api('get', `/api/raport/${rp['cici-cod']}`, 'kpi').expect(404);
    await api('post', `/api/raport/${rp['cici-cod']}/terbit`, 'kpi').expect(404);
    await api('patch', `/api/raport/${rp['budi-cod']}`, 'kpi', { catatan: 'x' }).expect(404);
  });
  it('tagihan dan pembayaran', async () => {
    const milik = await nama('/api/keuangan/tagihan', 'kpi', 'nomor'); expect(milik).toEqual(['T-ana-ing', 'T-cici-ing']);
    const lain = tg['cici-cod'];
    await api('get', `/api/keuangan/tagihan/${lain}`, 'kpi').expect(404);
    await api('post', `/api/keuangan/tagihan/${lain}/pembayaran`, 'kpi', { jumlah: 1000, metode: 'tunai' }).expect(404);
    await api('post', `/api/keuangan/tagihan/${lain}/diskon`, 'kpi', { diskon: 1000, alasan: 'Curang' }).expect(404);
    await api('patch', `/api/keuangan/tagihan/${lain}`, 'kpi', { jatuh_tempo: geser(3), alasan: 'Curang' }).expect(404);
    await api('post', `/api/keuangan/tagihan/${lain}/batal`, 'kpi', { alasan: 'Curang' }).expect(404);
    const kartu = JSON.stringify((await api('get', `/api/keuangan/kartu/${s.cici}?tahun=2026`, 'kpi').expect(200)).body);
    expect(kartu).toContain('Inggris'); expect(kartu).not.toContain('Coding');
    await api('get', `/api/keuangan/kartu/${s.budi}`, 'kpi').expect(404);
    for (const u of ['biaya', 'buku', 'enrollment']) await api('get', `/api/keuangan/siswa/${s.budi}/${u}`, 'kpi').expect(404);
    expect((await items(`/api/keuangan/siswa/${s.cici}/biaya`, 'kpi')).map((x) => x.program_id ?? x.program)).toHaveLength(1);
    await api('put', `/api/keuangan/enrollment/${enr['cici-cod']}/biaya`, 'kpi', { diskon: 1, alasan: 'Curang' }).expect(404);
    await api('post', `/api/keuangan/enrollment/${enr['cici-cod']}/level`, 'kpi', { level_id: cod.id }).expect(404);
    const buat = (x: object) => api('post', '/api/keuangan/tagihan', 'kpi', { siswa_id: s.cici, ...x });
    await buat({ jenis: 'course_fee', enrollment_id: enr['cici-cod'], tipe: 'bulanan', periode: '2026-05' }).expect((r: any) => expect([400, 404]).toContain(r.status));
    await buat({ jenis: 'buku', items: [{ buku_id: bk.cod, qty: 1 }] }).expect(400);
    await buat({ jenis: 'lainnya', keterangan: 'Seragam', jumlah: 1000, program_id: cod.program_id }).expect(400);
    const l = (await buat({ jenis: 'lainnya', keterangan: 'Seragam', jumlah: 1000 }).expect(201)).body.id; // satu-satunya program Cici yang dipegang
    expect((await api('get', `/api/keuangan/tagihan/${l}`, 'kpi').expect(200)).body.program_id).toBe(ing.program_id);
    await api('get', `/api/keuangan/tagihan/${l}`, 'kpb').expect(404);
    await api('post', '/api/keuangan/tagihan/generate-bulanan', 'kpi', { periode: '2026-06' }).expect(200);
    expect((await ctx.db.query<any>(`SELECT DISTINCT e.program_id FROM tagihan t JOIN enrollment e ON e.id = t.enrollment_id WHERE t.periode_mulai = '2026-06-01'`)).map((x) => x.program_id)).toEqual([ing.program_id]);
  });
  it('pencarian dan kalender kelas', async () => {
    const cari = async (q: string) => Object.fromEntries((await api('get', `/api/cari?q=${q}`, 'kpi').expect(200)).body.kelompok.map((k: any) => [k.jenis, k.items]));
    expect(await cari('budi')).toEqual({});
    expect((await cari('cici')).siswa[0].sub).not.toMatch(/Zeta/);
    expect((await cari('Buku')).buku.map((x: any) => x.judul).sort()).toEqual(['Buku ing', 'Buku ing2']);
    const kelas = (await items(`/api/kalender?dari=${geser(-8)}&sampai=${geser(8)}`, 'kpi')).filter((x) => x.tipe === 'kelas');
    expect(new Set(kelas.map((x) => x.jadwal_id))).toEqual(new Set([j.ing, j.ing2]));
    await api('post', '/api/kalender/kegiatan', 'kpi', { judul: 'Libur bersama', jenis: 'libur', tanggal_mulai: geser(100), tanggal_selesai: geser(100) }).expect(201);
    expect((await items(`/api/kalender?dari=${geser(99)}&sampai=${geser(101)}`, 'kpb')).some((x) => x.judul === 'Libur bersama')).toBe(true); // kalender libur terbuka untuk semua
  });
  it('guru pengganti hanya untuk kelas programnya', async () => {
    const atur = (jd: string) => api('put', '/api/pertemuan', 'kpi', { pertemuan: [{ jadwal_id: jd, tanggal: geser(7) }], guru_id: null, alasan: 'Sakit' });
    await atur(j.cod!).expect((r: any) => expect([403, 404]).toContain(r.status));
    await atur(j.ing2!).expect((r: any) => expect(r.status).toBeLessThan(300));
  });
  it('dashboard dan antrean hanya menghitung programnya', async () => {
    const d = (await api('get', '/api/dashboard/siswa', 'kpi').expect(200)).body;
    expect(d.siswa_aktif).toBe(2); expect(d.per_program).toHaveLength(1); expect(d.absensi.alpa).toBe(2);
    const r = (await api('get', '/api/dashboard/ringkasan', 'kpi').expect(200)).body;
    expect(r.uang_hari_ini).toBeNull(); // koordinator melihat jumlah siswa, bukan nominal
    expect(r.siswa_per_level.every((x: any) => x.program !== 'Coding')).toBe(true); expect(r.ujian_dekat.map((x: any) => x.nama).sort()).toEqual(['Ujian ing', 'Ujian ing2']);
    await api('get', '/api/dashboard/keuangan', 'kpi').expect(403);
    await api('get', '/api/audit', 'kpi').expect(403);
  });
});

describe('Koordinator Program: persetujuan', () => {
  it('jadwal buatannya sendiri boleh; harga buku, level, dan guru harus orang lain', async () => {
    await api('patch', `/api/master/buku/${bk.ing}`, 'kpi', { harga_jual: 1 }).expect(202);
    expect((await setujui(bk.ing!, 'kpi')).status).toBe(403);
    expect((await setujui(bk.ing!, 'kpb')).status).toBe(404); // program lain
    expect((await setujui(bk.ing!, 'principal')).status).toBe(204);
    await api('patch', `/api/master/jadwal/${j.ing2}`, 'kpi', { jam_mulai: '15:15' }).expect(202);
    expect((await setujui(j.ing2!, 'kpi')).status).toBe(204);
    const lv = (await api('post', '/api/master/level?submit=1', 'kpi', { program_id: ing.program_id, nama: 'Baru' }).expect(201)).body.id;
    expect((await setujui(lv, 'kpi')).status).toBe(403);
  });
  it('antrean berisi data programnya saja, termasuk "Setujui semua"', async () => {
    await api('patch', `/api/master/buku/${bk.cod}`, 'staff', { penerbit: 'Baru' }).expect(202);
    await api('patch', `/api/master/buku/${bk.ing2}`, 'staff', { penerbit: 'Baru' }).expect(202);
    const ids = (d: any) => d.items.map((x: any) => x.summary).filter((x: string) => x.includes('Buku'));
    expect(ids((await api('get', '/api/approvals/bisa-disetujui', 'kpi').expect(200)).body)).toEqual([expect.stringContaining('Buku ing2')]);
    const lain = await one(`SELECT id FROM approval_requests WHERE entity_id = $1 AND status = 'pending'`, [bk.cod]);
    expect((await api('post', '/api/approvals/setujui-banyak', 'kpi', { ids: [lain.id] })).body.disetujui).toBe(0);
    expect((await setujui(bk.cod!, 'kpb')).status).toBe(204);
  });
  it('perubahan data dan cuti siswa dua program: salah satu koordinator cukup; siswa program lain tidak', async () => {
    const ubah = async (w: string) => (await api('post', '/api/siswa-perubahan', w, { alamat: `Jl. ${w}` }).expect(201)).body.id;
    const c = await ubah('cici'), b = await ubah('budi');
    expect((await items('/api/siswa-perubahan', 'kpi')).map((x) => x.id)).toEqual([c]);
    await api('post', `/api/siswa-perubahan/${b}/decide`, 'kpi', { decision: 'approve' }).expect(404);
    await api('post', `/api/siswa-perubahan/${c}/decide`, 'staff', { decision: 'approve' }).expect(403);
    await api('post', `/api/siswa-perubahan/${c}/decide`, 'kpb', { decision: 'approve' }).expect(204);
    const d = new Date(Date.now() + 7 * 36e5); const depan = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
    const cuti = async (w: string) => (await api('post', '/api/cuti/siswa', w, { tanggal_mulai: depan, lama: 1, alasan: 'Tes' }).expect(201)).body.id;
    const cb = await cuti('budi'), cc = await cuti('cici');
    const l = await items('/api/cuti/siswa', 'kpi'); expect(l.map((x) => x.id)).toEqual([cc]); expect(l[0].belum_dibayar).toBeLessThan((await items('/api/cuti/siswa', 'admin')).find((x) => x.id === cc).belum_dibayar);
    await api('post', `/api/cuti/siswa/${cb}/decide`, 'kpi', { decision: 'approve' }).expect(404);
    await api('post', `/api/cuti/siswa/${cc}/decide`, 'kpi', { decision: 'reject', reason: 'Tes' }).expect(204);
  });
  it('cuti guru programnya; bukan cuti guru program lain, Staff, atau dirinya sendiri', async () => {
    const minta = async (w: string) => (await api('post', '/api/cuti/pegawai', w, { tanggal_mulai: geser(20), tanggal_selesai: geser(20), alasan: 'Keluarga' }).expect(201)).body.id;
    const a = await minta('gi'), b = await minta('gc'), c = await minta('staff'), d = await minta('kpi');
    expect((await items('/api/cuti/pegawai', 'kpi')).map((x) => x.id)).toEqual([a]);
    for (const x of [b, c, d]) await api('post', `/api/cuti/pegawai/${x}/decide`, 'kpi', { decision: 'approve' }).expect((r: any) => expect([403, 404]).toContain(r.status));
    await api('post', `/api/cuti/pegawai/${a}/decide`, 'kpi', { decision: 'approve' }).expect(204);
    await api('post', `/api/cuti/pegawai/${d}/decide`, 'principal', { decision: 'approve' }).expect(204);
  });
  it('pesan: hanya ke siswa programnya; pengingat tagihan buatannya sendiri boleh disetujui, pesan umum tidak', async () => {
    const isi = (jenis: string, target: object = { tipe: 'semua' }) => ({ jenis, judul: 'Info', isi: '{nama} {total_tagihan}\n{rincian}', kanal: ['inapp'], target });
    const buat = async (w: string, x: object) => (await api('post', '/api/pesan', w, x).expect(201)).body as { id: string; penerima: number };
    await api('post', '/api/pesan', 'kpi', isi('umum', { tipe: 'siswa', siswa_ids: [s.budi] })).expect(400);
    const u = await buat('kpi', isi('umum')); expect(u.penerima).toBe(2);
    await api('post', `/api/pesan/${u.id}/decide`, 'kpi', { decision: 'approve' }).expect(403);
    await api('get', `/api/pesan/${u.id}`, 'kpb').expect(404);
    const p = await buat('kpi', isi('tagihan')); expect(p.penerima).toBe(2);
    await api('post', `/api/pesan/${p.id}/decide`, 'kpi', { decision: 'approve' }).expect(200);
    const pesan = (await items('/api/pesan/inbox', 'cici')).find((x) => x.jenis === 'tagihan');
    expect(pesan.isi).toContain('cici-ing'); expect(pesan.isi).not.toContain('cici-cod');
    // dikirim ke semua program: koordinator tidak memutuskan
    const semua = await buat('front', isi('umum'));
    const baris = (await items('/api/pesan?jenis=umum', 'kpi')).find((x) => x.id === semua.id); expect(baris.boleh).toBe(false);
    await api('post', `/api/pesan/${semua.id}/decide`, 'kpi', { decision: 'approve' }).expect(403);
    await api('post', `/api/pesan/${semua.id}/decide`, 'principal', { decision: 'approve' }).expect(200);
    const khusus = await buat('front', isi('umum', { tipe: 'program', program_id: ing.program_id }));
    await api('post', `/api/pesan/${khusus.id}/decide`, 'kpi', { decision: 'approve' }).expect(200);
    const guru = await buat('gi', isi('umum')); expect(guru.penerima).toBe(2);
    expect((await api('get', '/api/dashboard/antrean', 'kpi')).body.pesan).toBe(1);
    await api('post', `/api/pesan/${guru.id}/decide`, 'kpi', { decision: 'approve' }).expect(200);
  });
});

describe('uang: siapa boleh menerima, memberi keringanan, dan mengatur tarif', () => {
  it('Koordinator Program dan Front Office mencatat pembayaran; nama penerima tercatat; keringanan hanya Koordinator Program', async () => {
    await api('post', `/api/keuangan/tagihan/${tg['ana-ing']}/pembayaran`, 'kpi', { jumlah: 1000, metode: 'tunai' }).expect(201);
    await api('post', `/api/keuangan/tagihan/${tg['ana-ing']}/pembayaran`, 'front', { jumlah: 1000, metode: 'tunai' }).expect(201);
    const d = (await api('get', `/api/keuangan/tagihan/${tg['ana-ing']}`, 'kpi')).body;
    expect(d.pembayaran.map((x: any) => x.dicatat_oleh ?? x.pencatat).sort()).toEqual(['front', 'kpi']);
    for (const w of ['front', 'principal', 'staff']) await api('post', `/api/keuangan/tagihan/${tg['ana-ing']}/diskon`, w, { diskon: 1000, alasan: 'Uji' }).expect(403);
    await api('post', `/api/keuangan/tagihan/${tg['cici-ing']}/diskon`, 'kpi', { diskon: 1000, alasan: 'Saudara' }).expect(204);
    for (const w of ['staff', 'principal', 'klv', 'gi']) await api('post', `/api/keuangan/tagihan/${tg['ana-ing']}/pembayaran`, w, { jumlah: 1, metode: 'tunai' }).expect(403);
  });
  it('pembayaran kiriman siswa: koordinator memeriksa programnya saja', async () => {
    const kirim = async (w: string, id: string) => (await api('post', `/api/keuangan/tagihan/${id}/klaim`, w, { jumlah: 5000, metode: 'tunai', tanggal: geser(0) }).expect(201)).body.id;
    const a = await kirim('cici', tg['cici-ing']!), b = await kirim('cici', tg['cici-cod']!);
    expect((await items('/api/keuangan/klaim', 'kpi')).map((x) => x.id)).toEqual([a]);
    expect((await api('get', '/api/dashboard/antrean', 'kpi')).body.klaim_bayar).toBe(1);
    await api('get', `/api/keuangan/klaim/${b}/bukti`, 'kpi').expect(404);
    await api('post', `/api/keuangan/klaim/${b}/decide`, 'kpi', { decision: 'approve' }).expect(404);
    await api('post', `/api/keuangan/klaim/${a}/decide`, 'kpi', { decision: 'approve' }).expect((r: any) => expect(r.status).toBeLessThan(300));
    await api('post', `/api/keuangan/klaim/${b}/decide`, 'staff', { decision: 'approve' }).expect(403);
    await api('post', `/api/keuangan/klaim/${b}/decide`, 'front', { decision: 'approve' }).expect((r: any) => expect(r.status).toBeLessThan(300));
    // Front Office melihat uang hari ini setelah menghitung uang loket dan menutup buku
    const uang = async () => (await api('get', '/api/dashboard/ringkasan', 'front')).body.uang_hari_ini;
    expect(await uang()).toBeNull();
    await api('post', '/api/tutup-buku', 'front', { kas_awal: 0, uang_fisik: 12000 }).expect(201);
    expect((await uang()).total).toBe(12000);
  });
  it('tarif: koordinator mengusulkan untuk programnya, Principal menyetujui', async () => {
    const usul = (p: number, harga: number | null, w = 'kpi') => api('post', '/api/keuangan/tarif/usulan', w, { program_id: p, tipe: 'bulanan', harga });
    await api('put', '/api/keuangan/tarif', 'kpi', { program_id: ing.program_id, tipe: 'bulanan', harga: 1 }).expect(403);
    await usul(cod.program_id, 1).expect(400); await usul(ing.program_id, 300000).expect(400); await usul(ing.program_id, 1, 'front').expect(403);
    const { id } = (await usul(ing.program_id, 350000).expect(201)).body; await usul(ing.program_id, 360000).expect(409);
    expect((await items('/api/keuangan/tarif', 'kpi')).map((x) => [x.program_id, x.harga])).toEqual([[ing.program_id, 300000]]); // belum berubah
    expect(await items('/api/keuangan/tarif/usulan', 'kpb')).toEqual([]);
    for (const w of ['kpi', 'front', 'staff']) await api('post', `/api/keuangan/tarif/usulan/${id}/decide`, w, { decision: 'approve' }).expect(403);
    expect((await api('get', '/api/dashboard/antrean', 'principal')).body.tarif).toBe(1);
    const m = (await api('get', '/api/keuangan/tarif/usulan/bisa-disetujui', 'principal').expect(200)).body; expect(m.items.map((x: any) => x.id)).toEqual([id]);
    expect((await api('post', '/api/keuangan/tarif/usulan/setujui-banyak', 'principal', { ids: [id] })).body).toEqual({ disetujui: 1, gagal: [] });
    expect((await items('/api/keuangan/tarif', 'kpi'))[0].harga).toBe(350000);
    const hapus = (await usul(ing.program_id, null).expect(201)).body.id;
    await api('post', `/api/keuangan/tarif/usulan/${hapus}/decide`, 'principal', { decision: 'reject' }).expect(400);
    await api('post', `/api/keuangan/tarif/usulan/${hapus}/cancel`, 'kpb').expect(404); await api('post', `/api/keuangan/tarif/usulan/${hapus}/cancel`, 'kpi').expect(204);
  });
});

describe('pendaftaran', () => {
  const reg: Record<string, string> = {};
  const pilih = (l: Lv, k: string) => ({ program_id: l.program_id, jadwal_ids: [j[k]] });
  const isi = (n: string, programs: Lv[]) => ({ nama: `Calon ${n}`, alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email: `calon${n}@x.id`, password: 'Passw0rd!xyz', metode: 'tunai', hp: '081200000000', programs: programs.map((l) => ({ program_id: l.program_id, level_id: l.id })) });
  beforeAll(async () => {
    for (const [k, p] of [['ing', [ing]], ['cod', [cod]], ['dua', [ing, cod]]] as const) {
      await request(ctx.app).post('/api/public/registrasi').send(isi(k, [...p])).expect(201);
      reg[k] = (await one('SELECT id FROM registrasi WHERE email = $1', [`calon${k}@x.id`])).id;
    }
  });
  it('koordinator melihat pendaftaran yang memuat programnya, memutuskan hanya bila semuanya programnya', async () => {
    expect(await nama('/api/registrasi', 'kpi')).toEqual(['Calon dua', 'Calon ing']);
    await api('get', `/api/registrasi/${reg.cod}`, 'kpi').expect(404); await api('get', `/api/registrasi/${reg.cod}/ringkasan`, 'kpi').expect(404);
    await api('post', `/api/registrasi/${reg.cod}/decide`, 'kpi', { decision: 'approve' }).expect(404); await api('post', `/api/registrasi/${reg.cod}/cancel`, 'kpi').expect(404);
    const dua = (await api('get', `/api/registrasi/${reg.dua}`, 'kpi').expect(200)).body; expect(dua.programs).toHaveLength(1); expect(dua.canDecide).toBe(false); expect(dua.alasan).toMatch(/tidak Anda pegang/);
    await api('post', `/api/registrasi/${reg.dua}/decide`, 'kpi', { decision: 'approve' }).expect(403);
    expect((await api('get', '/api/dashboard/antrean', 'kpi')).body.registrasi).toBe(1);
    await api('post', `/api/registrasi/${reg.ing}/decide`, 'kpi', { decision: 'approve', jadwal: [pilih(ing, 'ing')] }).expect(204);
  });
  it('Front Office menyetujui kecuali pendaftaran lama buatannya sendiri dan tidak memberi keringanan; Staff dan Principal tidak memutuskan', async () => {
    for (const w of ['staff', 'principal']) await api('post', `/api/registrasi/${reg.dua}/decide`, w, { decision: 'approve' }).expect(403);
    await api('post', `/api/registrasi/${reg.dua}/decide`, 'front', { decision: 'approve', waive: true, reason: 'x' }).expect(403);
    await api('post', `/api/registrasi/${reg.dua}/decide`, 'front', { decision: 'approve', jadwal: [pilih(ing, 'ing'), pilih(cod, 'cod')] }).expect(204);
    // pendaftaran lama buatan Front Office yang masih menunggu tetap diputuskan orang lain
    await request(ctx.app).post('/api/public/registrasi').send(isi('front', [ing])).expect(201);
    const { id } = await one(`UPDATE registrasi SET requested_by = (SELECT id FROM users WHERE email = 'front@x.id') WHERE email = 'calonfront@x.id' RETURNING id`);
    expect((await api('get', `/api/registrasi/${id}`, 'front')).body.alasan).toMatch(/Anda input sendiri/);
    await api('post', `/api/registrasi/${id}/decide`, 'front', { decision: 'approve' }).expect(403);
    await api('post', `/api/registrasi/${id}/decide`, 'front2', { decision: 'approve', jadwal: [pilih(ing, 'ing')] }).expect(204);
    await api('put', '/api/registrasi/settings/all', 'front', { biaya_registrasi: 1, info_pembayaran: '' }).expect(403);
  });
});

describe('Koordinator Level: hanya levelnya', () => {
  it('data level lain, juga di program yang sama, tidak terlihat', async () => {
    expect(await nama('/api/master/level', 'klv')).toEqual(['Beginner']); expect(await nama('/api/master/buku', 'klv', 'judul')).toEqual(['Buku ing']);
    expect((await items('/api/master/jadwal', 'klv')).map((x) => x.id)).toEqual([j.ing]);
    for (const u of [`level/${ing2.id}`, `buku/${bk.ing2}`, `jadwal/${j.ing2}`, `buku/${bk.cod}`]) await api('get', `/api/master/${u}`, 'klv').expect(404);
    expect((await nama('/api/siswa', 'klv')).filter((x) => ['ana', 'budi', 'cici'].includes(x))).toEqual(['ana', 'cici']);
    await api('get', `/api/siswa/${s.budi}`, 'klv').expect(404);
    await api('get', `/api/akademik/nilai/roster?level_id=${ing2.id}`, 'klv').expect((r: any) => expect([403, 404]).toContain(r.status)); await api('get', `/api/akademik/nilai/roster?level_id=${ing.id}`, 'klv').expect(200);
    expect(await nama('/api/akademik/ujian', 'klv')).toEqual(['Ujian ing']);
    await api('get', `/api/raport/${rp['cici-cod']}`, 'klv').expect(404); await api('patch', `/api/raport/${rp['ana-ing']}`, 'klv', { catatan: 'Bagus' }).expect(204);
    const kelas = (await items(`/api/kalender?dari=${geser(-8)}&sampai=${geser(8)}`, 'klv')).filter((x) => x.tipe === 'kelas'); expect(new Set(kelas.map((x) => x.jadwal_id))).toEqual(new Set([j.ing]));
  });
  it('tidak mengubah data, tidak mengisi absensi, tidak melihat uang', async () => {
    await api('patch', `/api/master/buku/${bk.ing}`, 'klv', { stok: 1 }).expect(403); await api('patch', `/api/siswa/${s.ana}`, 'klv', { alamat: 'x' }).expect(403);
    await api('put', '/api/akademik/absensi', 'klv', { jadwal_id: j.ing, tanggal: LALU, rows: [{ siswa_id: s.ana, status: 'hadir' }] }).expect(403);
    for (const u of ['keuangan/tagihan', 'keuangan/tarif', 'keuangan/klaim', 'registrasi', 'dashboard/keuangan', 'audit']) await api('get', `/api/${u}`, 'klv').expect(403);
    expect((await items('/api/master/buku', 'klv'))[0]).not.toHaveProperty('harga_jual');
    const r = (await api('get', '/api/dashboard/ringkasan', 'klv').expect(200)).body; expect(r).toMatchObject({ uang_hari_ini: null, pendaftaran: null });
    expect((await items('/api/cuti/siswa', 'klv')).every((x) => x.belum_dibayar === null)).toBe(true);
  });
  it('yang juga mengajar melihat levelnya ditambah kelasnya sendiri, tidak lebih', async () => {
    await ctx.db.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = 'Guru'`, [uid.klv]);
    const gid = (await one(`INSERT INTO guru (nama, email, status, user_id) VALUES ('Koor Guru','klv@x.id','approved',$1) RETURNING id`, [uid.klv])).id;
    await ctx.db.query('UPDATE jadwal SET guru_id = $2 WHERE id = $1', [j.cod, gid]);
    t.klv = (await loginAs(ctx.app, 'klv@x.id')).token;
    expect(await nama('/api/master/buku', 'klv', 'judul')).toEqual(['Buku cod', 'Buku ing']); // bukan Buku ing2
    expect((await nama('/api/siswa', 'klv')).filter((x) => ['ana', 'budi', 'cici'].includes(x))).toEqual(['ana', 'budi', 'cici']);
    await api('put', '/api/akademik/absensi', 'klv', { jadwal_id: j.ing, tanggal: LALU, rows: [{ siswa_id: s.ana, status: 'hadir' }] }).expect((r: any) => expect([403, 404]).toContain(r.status)); // levelnya, tetapi bukan kelas yang ia ajar
    await ctx.db.query('UPDATE jadwal SET guru_id = $2 WHERE id = $1', [j.cod, g.gc]);
    await ctx.db.query(`DELETE FROM user_roles WHERE user_id = $1 AND role_id = (SELECT id FROM roles WHERE code = 'Guru')`, [uid.klv]);
  });
});

describe('Staff, Front Office, Principal', () => {
  it('Staff: absensi, data siswa, dan data master tanpa uang', async () => {
    for (const u of ['keuangan/tagihan', 'keuangan/tarif', 'keuangan/klaim', 'keuangan/kwitansi', `keuangan/kartu/${s.ana}`, 'pesan', 'dashboard/keuangan']) await api('get', `/api/${u}`, 'staff').expect(403);
    const r = (await api('get', '/api/dashboard/ringkasan', 'staff').expect(200)).body; expect(r.uang_hari_ini).toBeNull(); expect(r.siswa_per_level).toBeNull(); expect(r.pendaftaran.disetujui_bulan_ini).toBeNull(); await api('get', '/api/dashboard/siswa', 'staff').expect(403);
    expect((await items('/api/master/buku', 'staff')).some((x) => 'harga_jual' in x || 'harga_beli' in x)).toBe(false);
    expect((await api('get', '/api/cari?q=T-ana', 'staff')).body.kelompok).toEqual([]);
    await api('post', '/api/master/ruang', 'staff', { kode: 'BARU' }).expect(201);
    await api('patch', `/api/siswa/${s.ana}`, 'staff', { alamat: 'Jl. Staf' }).expect(204);
    await api('post', `/api/siswa/${s.ana}/enrollments`, 'staff', { program_id: bimbel, level_id: (await one('SELECT id FROM levels WHERE program_id = $1 AND status = $2 LIMIT 1', [bimbel, 'approved'])).id, gratis: true, gratis_alasan: 'x' }).expect(403);
  });
  it('Front Office tidak mengubah data master, nilai, atau absensi', async () => {
    await api('post', '/api/master/level', 'front', { program_id: ing.program_id, nama: 'X' }).expect(403); await api('patch', `/api/master/buku/${bk.ing}`, 'front', { stok: 1 }).expect(403);
    await api('get', `/api/akademik/nilai/roster?level_id=${ing.id}`, 'front').expect(403); await api('get', '/api/raport', 'front').expect(403);
    await api('put', '/api/akademik/absensi', 'front', { jadwal_id: j.ing, tanggal: LALU, rows: [{ siswa_id: s.ana, status: 'hadir' }] }).expect(403);
    expect((await items('/api/master/buku', 'front'))[0]).not.toHaveProperty('harga_beli');
  });
  it('Principal melihat semua program tanpa mengubah', async () => {
    expect((await nama('/api/siswa?pageSize=50', 'principal')).filter((x) => ['ana', 'budi', 'cici'].includes(x))).toEqual(['ana', 'budi', 'cici']);
    await api('get', '/api/dashboard/keuangan', 'principal').expect(200); await api('get', '/api/audit', 'principal').expect(200);
    await api('patch', `/api/siswa/${s.ana}`, 'principal', { alamat: 'x' }).expect(403); await api('post', '/api/keuangan/tagihan', 'principal', { jenis: 'lainnya', siswa_id: s.ana, keterangan: 'x', jumlah: 1 }).expect(403);
  });
  it('Admin mengakses semua program', async () => {
    expect((await nama('/api/siswa?pageSize=50', 'admin')).length).toBeGreaterThanOrEqual(3);
    for (const u of [`master/buku/${bk.cod}`, `keuangan/tagihan/${tg['budi-cod']}`, `raport/${rp['cici-cod']}`]) await api('get', `/api/${u}`, 'admin').expect(200);
  });
});

describe('dashboard Principal dan keuangan', () => {
  it('laporan Principal untuk Principal, SA, dan Admin; dashboard keuangan untuk HR & Keuangan, Principal, Admin, dan SA', async () => {
    for (const w of ['principal', 'sa', 'admin']) await api('get', '/api/dashboard/principal', w).expect(200);
    for (const w of ['hr', 'kpi', 'klv', 'front', 'staff', 'gi', 'ana']) await api('get', '/api/dashboard/principal', w).expect(403);
    for (const w of ['hr', 'principal', 'admin', 'sa']) await api('get', '/api/dashboard/keuangan', w).expect(200);
    for (const w of ['kpi', 'klv', 'front', 'staff', 'gi', 'ana']) await api('get', '/api/dashboard/keuangan', w).expect(403);
  });
  it('angka laporan sesuai data', async () => {
    const kini = geser(0).slice(0, 7);
    const d = (await api('get', `/api/dashboard/principal?bulan=${kini}`, 'principal').expect(200)).body, k = (await api('get', `/api/dashboard/keuangan?bulan=${kini}`, 'hr')).body;
    const uang = (x: any[]) => x.reduce((n, y) => n + (y.total ?? y.kas), 0);
    expect(uang(k.per_metode)).toBe(k.bulan_ini.kas.total); expect(uang(k.per_program)).toBe(k.bulan_ini.kas.total); expect(uang(d.program)).toBe(k.bulan_ini.kas.total);
    expect(Math.abs(d.program.reduce((n: number, x: any) => n + x.pendapatan, 0) - k.bulan_ini.akrual.total)).toBeLessThanOrEqual(3); // pembulatan per program
    expect(k.umur_tunggakan.reduce((n: number, x: any) => n + x.total, 0)).toBe(k.piutang.lewat_jatuh_tempo.total); expect(d.program.reduce((n: number, x: any) => n + x.tunggakan, 0)).toBe(k.piutang.lewat_jatuh_tempo.total);
    expect(d.siswa.aktif).toBe((await one(`SELECT count(*)::int AS n FROM siswa WHERE status = 'active'`)).n); expect(d.siswa.seri).toHaveLength(6);
    expect(d.guru.find((x: any) => x.guru === 'Guru gi')).toMatchObject({ kelas: 2 });
    const masuk = (await one(`SELECT count(*)::int AS n FROM registrasi`)).n; expect(d.pendaftaran.masuk).toBe(masuk);
    const sebelum = d.siswa.berhenti; await api('post', `/api/siswa/${s.budi}/status`, 'admin', { status: 'inactive' }).expect(204);
    const sesudah = (await api('get', '/api/dashboard/principal', 'principal')).body.siswa; expect(sesudah.berhenti).toBe(sebelum + 1); expect(sesudah.aktif).toBe(d.siswa.aktif - 1);
    await api('post', `/api/siswa/${s.budi}/status`, 'admin', { status: 'active' }).expect(204); t.budi = (await loginAs(ctx.app, 'budi@x.id')).token; // sesi lama berakhir saat dinonaktifkan
    await api('get', '/api/dashboard/principal?bulan=2026-13', 'principal').expect(400);
  });
  it('HR & Keuangan membaca data uang semua program, tidak mengubah, dan memutuskan cuti pegawai', async () => {
    expect((await api('get', '/api/keuangan/tagihan', 'hr').expect(200)).body.total).toBe((await api('get', '/api/keuangan/tagihan', 'admin')).body.total);
    for (const u of ['keuangan/tarif', 'registrasi', 'keuangan/kwitansi?tagihan_id=' + tg['ana-ing'], `keuangan/kartu/${s.ana}`]) await api('get', `/api/${u}`, 'hr').expect(200);
    await api('post', `/api/keuangan/tagihan/${tg['ana-ing']}/pembayaran`, 'hr', { jumlah: 1, metode: 'tunai' }).expect(403); await api('post', `/api/keuangan/tagihan/${tg['ana-ing']}/diskon`, 'hr', { diskon: 1, alasan: 'x' }).expect(403);
    for (const u of ['siswa', 'akademik/nilai/roster', 'raport', 'access/users', 'keuangan/klaim', 'dashboard/siswa', 'audit']) await api('get', `/api/${u}`, 'hr').expect(403);
    expect((await items('/api/master/buku', 'hr'))[0]).toHaveProperty('harga_jual');
    const id = (await api('post', '/api/cuti/pegawai', 'front', { tanggal_mulai: geser(30), tanggal_selesai: geser(30), alasan: 'Keluarga' }).expect(201)).body.id, milik = (await api('post', '/api/cuti/pegawai', 'hr', { tanggal_mulai: geser(30), tanggal_selesai: geser(30), alasan: 'Keluarga' }).expect(201)).body.id;
    await api('post', `/api/cuti/pegawai/${id}/decide`, 'hr', { decision: 'approve' }).expect(204); await api('post', `/api/cuti/pegawai/${milik}/decide`, 'hr', { decision: 'approve' }).expect(403);
    expect((await api('get', '/api/dashboard/antrean', 'hr')).body.klaim_bayar).toBe(0);
  });
});

describe('program gratis dan email login', () => {
  it('Koordinator Program menggratiskan program yang dipegang dengan alasan, dan tidak mengubah email login siswa', async () => {
    const url = (k: string) => `/api/siswa/enrollments/${enr[k]}`;
    await api('patch', url('ana-ing'), 'kpi', { gratis: true }).expect(400);
    await api('patch', url('budi-cod'), 'kpi', { gratis: true, alasan: 'Beasiswa' }).expect(404);
    await api('patch', url('ana-ing'), 'front', { gratis: true, alasan: 'Beasiswa' }).expect(403);
    await api('patch', url('ana-ing'), 'kpi', { gratis: true, alasan: 'Beasiswa' }).expect(204);
    await api('patch', url('ana-ing'), 'kpi', { gratis: false }).expect(204);
    await api('patch', `/api/siswa/${s.ana}`, 'kpi', { email: 'lain@x.id' }).expect(400);
  });
});

describe('ujian dan try out mengikuti program', () => {
  it('siswa hanya melihat yang untuk level dan kelasnya, dan jenis untuk nama menu ikut', async () => {
    expect(await nama('/api/akademik/ujian?q=Ujian', 'budi')).toEqual(['Ujian cod']);
    expect(await nama('/api/akademik/ujian?q=Ujian', 'ana')).toEqual(['Ujian ing']);
    const jenis = async (who: string) => (await api('get', '/api/auth/me', who).expect(200)).body.user.jenis_ujian;
    expect(await jenis('ana')).toEqual(['ujian']);
    expect(await jenis('budi')).toEqual(['tryout']);
    expect(await jenis('kpi')).toEqual(['ujian']);
    expect(await jenis('kpb')).toEqual(['tryout']);
    expect(await jenis('admin')).toEqual(['ujian', 'tryout']);
  });
});

describe('jadwal dan biaya ujian', () => {
  const tgl = geser(12);
  const isi = (x: object = {}) => ({ nama: 'Ujian Tengah', jenis: 'ujian', program_id: ing.program_id, level_id: ing.id, tanggal: tgl, jam_mulai: '20:00', jam_selesai: '21:00', biaya: 100000, ...x });
  const biaya = async () => one(`SELECT t.jumlah::int AS jumlah, t.diskon::int AS diskon, t.diskon_alasan AS alasan FROM tagihan t WHERE t.ujian_id = $1 AND t.siswa_id = $2 AND NOT t.batal`, [uid2, s.ana]);
  const kal = async (who: string) => (await items(`/api/kalender?dari=${tgl}&sampai=${tgl}`, who)).filter((x) => x.tipe === 'ujian' || x.tipe === 'tryout');
  let uid2 = '', ruang = '';
  it('jam harus lengkap dan ruang tidak bentrok', async () => {
    ruang = (await one(`INSERT INTO ruang (kode) VALUES ('R-UJIAN') RETURNING id`)).id;
    await api('post', '/api/akademik/ujian', 'kpi', isi({ jam_selesai: null })).expect(400);
    await api('post', '/api/akademik/ujian', 'kpi', isi({ jam_selesai: '19:00' })).expect(400);
    await api('post', '/api/akademik/ujian', 'kpi', isi({ jam_mulai: null, jam_selesai: null, ruang_id: ruang })).expect(400);
    uid2 = (await api('post', '/api/akademik/ujian', 'kpi', isi({ ruang_id: ruang })).expect(201)).body.id;
    await api('post', '/api/akademik/ujian', 'kpi', isi({ nama: 'Bentrok', ruang_id: ruang, jam_mulai: '20:30', jam_selesai: '21:30' })).expect(409);
    await api('patch', `/api/akademik/ujian/${uid2}`, 'kpi', { nama: 'Ujian Tengah Semester' }).expect(204); // tidak bentrok dengan dirinya sendiri
    const hari = new Date(tgl).getUTCDay() || 7;
    const kelas = async (l: Lv, guru: string) => ctx.db.query(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$6,$3,$4,'22:00','23:00',$5,$5,'approved')`, [l.program_id, l.id, ruang, hari, tgl, guru]);
    await kelas(ing, g.gi!);
    const x = (await api('post', '/api/akademik/ujian', 'kpi', isi({ nama: 'Ganti kelas', ruang_id: ruang, jam_mulai: '22:00', jam_selesai: '23:00' })).expect(201)).body.id; // kelas levelnya sendiri
    await api('patch', `/api/akademik/ujian/${x}`, 'kpi', { aktif: false }).expect(204);
    await kelas(cod, g.gc!);
    await api('patch', `/api/akademik/ujian/${x}`, 'kpi', { aktif: true }).expect(409);
  });
  it('tampil di kalender sesuai kelas, level, dan programnya', async () => {
    const [e] = await kal('ana');
    expect(e).toMatchObject({ judul: 'Ujian Tengah Semester', jam: '20:00-21:00', ruang: 'R-UJIAN', terdaftar: false });
    expect(await kal('budi')).toEqual([]);
    expect(await kal('kpb')).toEqual([]);
    expect(await kal('gc')).toEqual([]);
    for (const w of ['gi', 'kpi', 'klv', 'admin', 'staff', 'hr']) expect((await kal(w)).map((x) => x.judul), w).toEqual(['Ujian Tengah Semester']);
  });
  it('gratis dan diskon per siswa, dengan alasan, hanya oleh yang berwenang', async () => {
    const url = `/api/akademik/ujian/${uid2}/peserta`;
    await api('post', url, 'kpb', { siswa_ids: [s.ana], keringanan: { gratis: true, alasan: 'x' } }).expect(404);
    await api('post', url, 'kpi', { siswa_ids: [s.ana], keringanan: { gratis: true } }).expect(400);
    expect((await one('SELECT count(*)::int AS n FROM ujian_peserta WHERE ujian_id = $1', [uid2])).n).toBe(0); // pendaftarannya ikut batal
    await api('post', url, 'kpi', { siswa_ids: [s.ana], keringanan: { diskon: 40000, alasan: 'Kakak adik' } }).expect(204);
    expect(await biaya()).toEqual({ jumlah: 60000, diskon: 40000, alasan: 'Kakak adik' });
    await api('put', `${url}/${s.ana}/biaya`, 'kpi', { diskon: 150000, alasan: 'Salah ketik' }).expect(400);
    for (const w of ['front', 'staff', 'gi', 'ana', 'klv']) await api('put', `${url}/${s.ana}/biaya`, w, { gratis: true, alasan: 'x' }).expect(403);
    await api('put', `${url}/${s.ana}/biaya`, 'admin', { gratis: true, alasan: 'Beasiswa' }).expect(204);
    expect(await biaya()).toMatchObject({ jumlah: 0, diskon: 100000 });
    expect((await items(url, 'kpi'))[0].biaya).toMatchObject({ jumlah: 0, alasan: 'Beasiswa' });
    expect((await items(url, 'ana'))[0].biaya?.alasan).toBeUndefined(); // alasan diskon tidak terlihat siswa
    expect((await kal('ana'))[0].terdaftar).toBe(true);
    await api('put', `${url}/${s.ana}/biaya`, 'kpi', { diskon: 0 }).expect(204);
    expect(await biaya()).toMatchObject({ jumlah: 100000, diskon: 0, alasan: null });
    // lunas dibayar: biayanya terkunci
    const { id } = await one('SELECT id FROM tagihan WHERE ujian_id = $1 AND siswa_id = $2 AND NOT batal', [uid2, s.ana]);
    await api('post', `/api/keuangan/tagihan/${id}/pembayaran`, 'admin', { jumlah: 100000, metode: 'tunai' }).expect(201);
    for (const k of [{ gratis: true, alasan: 'x' }, { diskon: 1000, alasan: 'x' }, { diskon: 0 }]) await api('put', `${url}/${s.ana}/biaya`, 'kpi', k).expect(409);
  });
});
