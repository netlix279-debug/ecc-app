import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { addUser, bearer, loginAs, setup } from './helpers';

let ctx: Awaited<ReturnType<typeof setup>>;
const t: Record<string, string> = {}, g: Record<string, string> = {}, j: Record<string, string> = {}, s: Record<string, string> = {}, raport: Record<string, string> = {}, ujian: Record<string, string> = {};
let inggris: { id: string; program_id: number }, coding: { id: string; program_id: number };
let komponen = '', komponenCoding = '';
const api = (m: 'get' | 'post' | 'put' | 'patch', url: string, who: string, body?: object) => {
  const r = (request(ctx.app) as any)[m](url).set(bearer(t[who]!));
  return body ? r.send(body) : r;
};
const geser = (n: number) => new Date(Date.now() + 7 * 36e5 + n * 864e5).toISOString().slice(0, 10);
const LALU = geser(-7);
const nama = async (url: string, who: string, kolom = 'nama') => ((await api('get', url, who).expect(200)).body.items as any[]).map((x) => x[kolom]).sort();

/** x dan y mengajar level yang sama pada jadwal berbeda; z mengajar program lain. Ana di kelas x dan z, Budi di kelas y, Cici belum memilih jadwal. */
beforeAll(async () => {
  ctx = await setup();
  const { db } = ctx;
  const one = async (sql: string, a: unknown[]) => (await db.query<any>(sql, a))[0];
  inggris = await one(`SELECT l.id, l.program_id FROM levels l JOIN programs p ON p.id = l.program_id WHERE p.code = 'inggris' AND l.nama = 'Beginner'`, []);
  coding = await one(`INSERT INTO levels (program_id, nama, status) SELECT id, 'Zeta', 'approved' FROM programs WHERE code = 'coding' RETURNING id, program_id`, []);
  for (const k of ['x', 'y', 'z']) {
    const uid = await addUser(db, { email: `${k}@x.id`, roles: ['Guru'] });
    g[k] = (await one(`INSERT INTO guru (nama, email, status, user_id) VALUES ($1,$2,'approved',$3) RETURNING id`, [`Guru ${k}`, `${k}@x.id`, uid])).id;
  }
  for (const [k, r] of [['staff', 'Staff'], ['principal', 'Principal']] as const) await addUser(db, { email: `${k}@x.id`, roles: [r] });
  for (const k of ['x', 'y', 'z', 'staff', 'principal']) t[k] = (await loginAs(ctx.app, `${k}@x.id`)).token;
  const hari = new Date(LALU).getUTCDay() || 7;
  for (const [k, lv] of [['x', inggris], ['y', inggris], ['z', coding]] as const) {
    const ruang = (await one('INSERT INTO ruang (kode) VALUES ($1) RETURNING id', [`R${k}`])).id;
    j[k] = (await one(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,$5,'13:00','14:30',$6,$7,'approved') RETURNING id`,
      [lv.program_id, lv.id, g[k], ruang, hari, geser(-100), geser(200)])).id;
  }
  const ikut = async (siswa: string, lv: typeof inggris, jadwal?: string) => {
    const e = await one('INSERT INTO enrollment (siswa_id, program_id, level_id, mulai) VALUES ($1,$2,$3,$4) RETURNING id', [s[siswa], lv.program_id, lv.id, geser(-90)]);
    if (jadwal) await db.query('INSERT INTO enrollment_jadwal (enrollment_id, jadwal_id) VALUES ($1,$2)', [e.id, j[jadwal]]);
  };
  for (const n of ['Ana', 'Budi', 'Cici']) s[n] = (await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email) VALUES ($1,$2,'2000-01-01',$3) RETURNING id`, [`ECC-${n}`, n, `${n}@x.id`])).id;
  await ikut('Ana', inggris, 'x'); await ikut('Ana', coding, 'z'); await ikut('Budi', inggris, 'y'); await ikut('Cici', inggris);
  const komp = async (lv: typeof inggris) => (await one(`INSERT INTO komponen_nilai (level_id, nama, bobot, urutan) VALUES ($1,'UAS',100,1) RETURNING id`, [lv.id])).id;
  komponen = await komp(inggris); komponenCoding = await komp(coding);
  for (const [k, siswa, lv] of [['ana', 'Ana', inggris], ['anaCoding', 'Ana', coding], ['budi', 'Budi', inggris]] as const)
    raport[k] = (await one(`INSERT INTO raport (siswa_id, program_id, level_id, periode, snapshot) VALUES ($1,$2,$3,'2026','{}') RETURNING id`, [s[siswa], lv.program_id, lv.id])).id;
  for (const [k, lv] of [['inggris', inggris], ['coding', coding]] as const)
    ujian[k] = (await one(`INSERT INTO ujian (nama, jenis, program_id, level_id, tanggal) VALUES ($1,'ujian',$2,$3,$4) RETURNING id`, [`Ujian ${k}`, lv.program_id, lv.id, LALU])).id;
  for (const [u, n] of [['inggris', 'Ana'], ['inggris', 'Budi'], ['coding', 'Ana']] as const) await db.query('INSERT INTO ujian_peserta (ujian_id, siswa_id) VALUES ($1,$2)', [ujian[u], s[n]]);
  const absen = (jd: string, n: string) => db.query(`INSERT INTO absensi (jadwal_id, siswa_id, tanggal, status) VALUES ($1,$2,$3,'alpa')`, [j[jd], s[n], LALU]);
  await absen('x', 'Ana'); await absen('z', 'Ana'); await absen('y', 'Budi');
});

// pengumuman hanya sampai ke siswa yang setuju info promo, jadi siswa contoh di sini menyetujuinya
beforeAll(async () => { await ctx.db.query('UPDATE siswa SET setuju_promosi = true'); });

describe('Guru hanya mengakses kelasnya sendiri', () => {
  it('siswa: hanya peserta jadwalnya dan yang belum memilih jadwal di levelnya', async () => {
    expect([await nama('/api/siswa', 'x'), await nama('/api/siswa', 'y'), await nama('/api/siswa', 'z')]).toEqual([['Ana', 'Cici'], ['Budi', 'Cici'], ['Ana']]);
    expect(await nama('/api/siswa', 'staff')).toEqual(['Ana', 'Budi', 'Cici']);
    await api('get', `/api/siswa/${s.Budi}`, 'x').expect(404);
    await api('get', `/api/siswa/${s.Ana}`, 'x').expect(200);
    expect((await api('get', '/api/cari?q=Budi', 'x').expect(200)).body.kelompok).toEqual([]);
  });
  it('siswa yang cuti tetap terlihat oleh gurunya', async () => {
    await ctx.db.query(`INSERT INTO cuti_siswa (siswa_id, tanggal_mulai, bulan_mulai, lama, alasan, status) VALUES ($1,$2,$3,1,'Tes','approved')`, [s.Budi, geser(-1), geser(0).slice(0, 8) + '01']);
    expect(await nama('/api/siswa', 'y')).toEqual(['Budi', 'Cici']);
    await ctx.db.query('DELETE FROM cuti_siswa');
  });
  it('jadwal: rincian jadwal guru lain tidak bisa dibuka', async () => {
    await api('get', `/api/master/jadwal/${j.x}`, 'x').expect(200);
    await api('get', `/api/master/jadwal/${j.y}`, 'x').expect(404);
    await api('get', `/api/master/jadwal/${j.y}`, 'staff').expect(200);
  });
  it('absensi: kelas lain ditolak, juga saat menyimpan', async () => {
    await api('get', `/api/akademik/absensi/roster?jadwal_id=${j.y}&tanggal=${LALU}`, 'x').expect(404);
    await api('put', '/api/akademik/absensi', 'x', { jadwal_id: j.y, tanggal: LALU, rows: [{ siswa_id: s.Budi, status: 'hadir' }] }).expect(404);
    await api('put', '/api/akademik/absensi', 'x', { jadwal_id: j.x, tanggal: LALU, rows: [{ siswa_id: s.Budi, status: 'hadir' }] }).expect(400);
    expect(await nama('/api/akademik/absensi', 'x', 'siswa')).toEqual(['Ana']);
    expect((await api('get', `/api/akademik/absensi/laporan?tanggal=${LALU}`, 'x')).body.tidak_masuk.map((x: any) => x.nama)).toEqual(['Ana']);
  });
  it('nilai: daftar dan penyimpanan hanya untuk peserta kelasnya', async () => {
    const simpan = (who: string, n: string, level = inggris.id, k = komponen) => api('put', '/api/akademik/nilai', who, { level_id: level, rows: [{ siswa_id: s[n], komponen_id: k, nilai: 80 }] });
    expect(await nama(`/api/akademik/nilai/roster?level_id=${inggris.id}`, 'x')).toEqual(['Ana', 'Cici']);
    expect(await nama(`/api/akademik/nilai/roster?level_id=${inggris.id}&q=Budi`, 'x')).toEqual([]);
    await api('get', `/api/akademik/nilai/roster?level_id=${inggris.id}`, 'staff').expect(403);
    expect(await nama(`/api/akademik/nilai/roster?level_id=${inggris.id}`, 'principal')).toEqual(['Ana', 'Budi', 'Cici']);
    await simpan('x', 'Budi').expect(400); await simpan('x', 'Ana').expect(204); await simpan('y', 'Budi').expect(204); await simpan('staff', 'Budi').expect(403);
    await simpan('x', 'Ana', coding.id, komponenCoding).expect(403); await simpan('z', 'Ana', coding.id, komponenCoding).expect(204);
    await api('get', `/api/akademik/nilai/roster?level_id=${coding.id}`, 'x').expect(403);
    await api('get', `/api/akademik/komponen/${coding.id}`, 'x').expect(403);
    await api('get', `/api/akademik/komponen/${inggris.id}`, 'x').expect(200);
  });
  it('ujian: peserta dan hasil hanya untuk siswa kelasnya di program ujian itu', async () => {
    expect(await nama(`/api/akademik/ujian/${ujian.inggris}/peserta`, 'x')).toEqual(['Ana']);
    expect(await nama(`/api/akademik/ujian/${ujian.coding}/peserta`, 'x')).toEqual([]);
    expect(await nama(`/api/akademik/ujian/${ujian.inggris}/peserta`, 'principal')).toEqual(['Ana', 'Budi']);
    const hasil = (who: string, u: string, n: string) => api('put', `/api/akademik/ujian/${ujian[u]}/hasil`, who, { rows: [{ siswa_id: s[n], nilai: 70 }] });
    await hasil('x', 'inggris', 'Ana').expect(204); await hasil('x', 'inggris', 'Budi').expect(400); await hasil('x', 'coding', 'Ana').expect(400); await hasil('z', 'coding', 'Ana').expect(204);
  });
  it('raport: hanya program dan level yang ia ajar kepada siswa itu', async () => {
    const ids = async (who: string) => (await nama('/api/raport', who, 'id'));
    expect([await ids('x'), await ids('y'), await ids('z')]).toEqual([[raport.ana], [raport.budi], [raport.anaCoding]]);
    await api('get', `/api/raport/${raport.budi}`, 'x').expect(404);
    await api('patch', `/api/raport/${raport.anaCoding}`, 'x', { catatan: 'Tes' }).expect(404);
    await api('patch', `/api/raport/${raport.ana}`, 'x', { catatan: 'Tes' }).expect(204);
  });
  it('beranda dan pesan: hanya angka dan siswa kelasnya', async () => {
    const d = (await api('get', '/api/dashboard/siswa', 'x').expect(200)).body;
    expect(d.siswa_aktif).toBe(2); expect(d.absensi.total).toBe(1);
    expect(d.per_program.map((x: any) => x.siswa)).toEqual([2]);
    expect(d.nilai_per_level.map((x: any) => [x.level, x.siswa])).toEqual([['Beginner', 1]]);
    expect(d.sering_alpa.map((x: any) => [x.nama, x.alpa])).toEqual([['Ana', 1]]);
    const p = await api('post', '/api/pesan/preview', 'x', { jenis: 'umum', judul: 'Tes', isi: 'Halo', kanal: ['inapp'], target: { tipe: 'semua' } }).expect(200);
    expect(p.body.contoh.map((x: any) => x.nama).sort()).toEqual(['Ana', 'Cici']);
  });
  it('guru pengganti membuka absensi pertemuan yang digantikannya, tidak yang lain', async () => {
    await ctx.db.query(`INSERT INTO pertemuan (jadwal_id, tanggal, guru_pengganti_id, alasan) VALUES ($1,$2,$3,'Sakit')`, [j.y, LALU, g.z]);
    expect(await nama(`/api/akademik/absensi/roster?jadwal_id=${j.y}&tanggal=${LALU}`, 'z')).toEqual(['Budi', 'Cici']);
    await api('get', `/api/akademik/absensi/roster?jadwal_id=${j.y}&tanggal=${geser(-14)}`, 'z').expect(404);
    await api('put', '/api/akademik/absensi', 'z', { jadwal_id: j.y, tanggal: LALU, rows: [{ siswa_id: s.Budi, status: 'izin' }] }).expect(204);
  });
});
