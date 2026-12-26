import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { addUser, bearer, loginAs, setup } from './helpers';

let app: ReturnType<typeof createApp>;
let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {}, g: Record<string, string> = {}, j: Record<string, string> = {};
let siswa = '';
const api = (m: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, who: string, body?: object) => {
  const r = (request(app) as any)[m](url).set(bearer(t[who]!));
  return body ? r.send(body) : r;
};
// hari terdekat (1 = Senin) sebelum/sesudah hari ini, supaya tes tidak bergantung tanggal dijalankan
const geser = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const hariIni = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const isodow = (iso: string) => new Date(iso).getUTCDay() || 7;
const SENIN = geser(hariIni, 8 - isodow(hariIni)), KAMIS = geser(SENIN, 3), SENIN2 = geser(SENIN, 7), LALU = geser(SENIN, -14);
const ganti = (who: string, jd: string, tanggal: string | string[], guru: string | null, x: object = {}) =>
  api('put', '/api/pertemuan', who, { pertemuan: [tanggal].flat().map((d) => ({ jadwal_id: j[jd], tanggal: d })), guru_id: guru && g[guru], alasan: 'Sakit', ...x });
const kelas = async (who: string, d: string) => ((await api('get', `/api/kalender?dari=${d}&sampai=${d}`, who).expect(200)).body.items as any[]).filter((x) => x.tipe === 'kelas');

beforeAll(async () => {
  const s = await setup();
  db = s.db; app = createApp({ db });
  const uid: Record<string, string> = {};
  for (const [k, r] of Object.entries({ sa: 'SA', admin: 'Admin', staff: 'Staff', principal: 'Principal', x: 'Guru', y: 'Guru', z: 'Guru', murid: 'Siswa' } as const)) {
    uid[k] = await addUser(db, { email: `${k}@x.id`, roles: [r] }); t[k] = (await loginAs(app, `${k}@x.id`)).token;
  }
  const [lv] = await db.query(`SELECT l.id, l.program_id FROM levels l JOIN programs p ON p.id = l.program_id WHERE p.code = 'inggris' AND l.nama = 'Beginner'`);
  const [lv2] = await db.query(`INSERT INTO levels (program_id, nama, status) SELECT id, 'Zeta', 'approved' FROM programs WHERE code = 'coding' RETURNING id, program_id`);
  for (const k of ['x', 'y', 'z']) g[k] = (await db.query(`INSERT INTO guru (nama, email, status, user_id) VALUES ($1,$2,'approved',$3) RETURNING id`, [`Guru ${k.toUpperCase()}`, `${k}@x.id`, uid[k]]))[0].id;
  const jadwal = async (k: string, level: any, guru: string, ruang: string, hari: number, a: string, b: string) => {
    const [r] = await db.query(`INSERT INTO ruang (kode) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id`, [ruang + k]);
    j[k] = (await db.query(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'approved') RETURNING id`,
      [level.program_id, level.id, g[guru], r.id, hari, a, b, geser(hariIni, -100), geser(hariIni, 200)]))[0].id;
  };
  await jadwal('xSen', lv, 'x', 'A', 1, '13:00', '14:30');
  await jadwal('xKam', lv, 'x', 'A', 4, '13:00', '14:30');
  await jadwal('zSen', lv2, 'z', 'B', 1, '14:00', '15:30');
  siswa = (await db.query(`INSERT INTO siswa (no_induk, user_id, nama, tgl_lahir, email) VALUES ('ECC-1',$1,'Murid','2000-01-01','murid@x.id') RETURNING id`, [uid.murid]))[0].id;
  await db.query(`INSERT INTO enrollment (siswa_id, program_id, level_id, mulai) VALUES ($1,$2,$3,$4)`, [siswa, lv.program_id, lv.id, geser(hariIni, -90)]);
});

describe('guru pengganti', () => {
  it('hanya SA, Admin, dan Staff yang mengatur; langsung berlaku tanpa approval', async () => {
    for (const w of ['x', 'principal', 'murid']) { await ganti(w, 'xSen', SENIN, 'y').expect(403); await api('get', `/api/pertemuan?jadwal_id=${j.xSen}&tanggal=${SENIN}`, w).expect(403); }
    for (const w of ['staff', 'admin', 'sa']) await ganti(w, 'xSen', SENIN, 'y').expect(204);
    expect((await db.query('SELECT 1 FROM pertemuan')).length).toBe(1);
    expect((await db.query('SELECT 1 FROM approval_requests')).length).toBe(0);
    expect((await db.query(`SELECT 1 FROM audit_logs WHERE action = 'pertemuan_ganti_guru'`)).length).toBe(3);
  });
  it('formulir: pertemuan sekelas berurutan dan guru yang bentrok ditandai', async () => {
    const r = (await api('get', `/api/pertemuan?jadwal_id=${j.xSen}&tanggal=${SENIN}`, 'staff').expect(200)).body;
    expect(r.items.slice(0, 3).map((x: any) => [x.tanggal, x.status])).toEqual([[SENIN, 'diganti'], [KAMIS, null], [SENIN2, null]]);
    const z = r.guru.find((x: any) => x.id === g.z);
    expect(z.bentrok).toContain(`${j.xSen}:${SENIN}`); expect(z.bentrok).not.toContain(`${j.xKam}:${KAMIS}`);
    expect(r.guru.some((x: any) => x.id === g.x)).toBe(false);
  });
  it('menolak bentrok, guru yang sama, tanggal bukan pertemuan, dan alasan kosong; gagal satu = batal semua', async () => {
    expect((await ganti('staff', 'xSen', SENIN2, 'z').expect(409)).body.error.details.guru_id[0]).toContain('Bentrok');
    await ganti('staff', 'xSen', SENIN2, 'x').expect(400);
    await ganti('staff', 'xSen', [SENIN2, KAMIS], 'y').expect(400);
    await ganti('staff', 'xSen', SENIN2, 'y', { alasan: '' }).expect(400);
    expect((await db.query('SELECT 1 FROM pertemuan')).length).toBe(1);
    // Guru Y sudah menggantikan pukul 13:00-14:30, jadi tidak bisa juga menggantikan kelas Z pukul 14:00
    await ganti('staff', 'zSen', SENIN, 'y').expect(409);
    // Guru X sedang digantikan, jadi bebas pada jam itu; tetapi setelah itu tidak bisa dikembalikan
    await ganti('staff', 'zSen', SENIN, 'x').expect(204);
    await api('delete', `/api/pertemuan/${j.xSen}/${SENIN}`, 'staff').expect(409);
    await api('delete', `/api/pertemuan/${j.zSen}/${SENIN}`, 'staff').expect(204);
  });
  it('kalender: tiap orang melihat keterangannya, alasan hanya untuk staf, minggu berikutnya kembali normal', async () => {
    const c = async (w: string) => (await kelas(w, SENIN)).find((x) => x.jadwal_id === j.xSen)?.catatan;
    expect(await c('murid')).toBe('Guru pengganti: Guru Y');
    expect(await c('x')).toBe('Digantikan Guru Y');
    expect(await c('y')).toBe('Menggantikan Guru X');
    expect(await c('staff')).toBe('Digantikan Guru Y. Alasan: Sakit');
    expect(await c('principal')).toBe('Digantikan Guru Y');
    expect((await kelas('murid', SENIN2))[0].catatan).toBeNull();
    expect(await kelas('y', SENIN2)).toEqual([]);
  });
  it('ditiadakan: tidak masuk di kalender, absensi terkunci, bisa dikembalikan', async () => {
    const lalu = geser(LALU, -7);
    await ganti('staff', 'xSen', lalu, null).expect(204);
    const [k] = await kelas('murid', lalu);
    expect(k.libur).toBe('pertemuan ditiadakan'); expect(k.catatan).toBeNull();
    const isi = { jadwal_id: j.xSen, tanggal: lalu, rows: [{ siswa_id: siswa, status: 'hadir' }] };
    await api('put', '/api/akademik/absensi', 'x', isi).expect(409);
    await api('delete', `/api/pertemuan/${j.xSen}/${lalu}`, 'staff').expect(204);
    await api('put', '/api/akademik/absensi', 'x', isi).expect(204);
    await ganti('staff', 'xSen', lalu, null).expect(409); // absensi sudah ada
  });
  it('ditiadakan dan absensi yang disimpan bersamaan: hanya satu yang berlaku', async () => {
    for (const n of [-21, -28, -35]) {
      const d = geser(LALU, n);
      const isi = { jadwal_id: j.xSen, tanggal: d, rows: [{ siswa_id: siswa, status: 'hadir' }] };
      const rs = await Promise.all([ganti('staff', 'xSen', d, null), api('put', '/api/akademik/absensi', 'x', isi)]);
      expect(rs.map((r) => r.status).sort()).toEqual([204, 409]);
    }
  });
  it('absensi diisi guru pengganti, hanya untuk tanggal itu; nilai tetap guru asli', async () => {
    await ganti('staff', 'xSen', LALU, 'y').expect(204);
    const isi = (tanggal: string) => ({ jadwal_id: j.xSen, tanggal, rows: [{ siswa_id: siswa, status: 'izin' }] });
    expect((await api('put', '/api/akademik/absensi', 'x', isi(LALU)).expect(403)).body.error.message).toContain('Guru Y');
    await api('put', '/api/akademik/absensi', 'z', isi(LALU)).expect(404);
    await api('put', '/api/akademik/absensi', 'y', isi(geser(LALU, -14))).expect(404);
    expect((await api('get', `/api/akademik/absensi/roster?jadwal_id=${j.xSen}&tanggal=${LALU}`, 'y').expect(200)).body.items).toHaveLength(1);
    await api('put', '/api/akademik/absensi', 'y', isi(LALU)).expect(204);
    const rw = (await api('get', `/api/akademik/absensi?tanggal=${LALU}`, 'y').expect(200)).body.items;
    expect(rw.map((r: any) => [r.guru, r.menggantikan])).toEqual([['Guru Y', 'Guru X']]);
    expect((await api('get', '/api/pertemuan/saya', 'y').expect(200)).body.items.map((x: any) => x.tanggal)).toEqual([LALU]);
    const [lv] = await db.query('SELECT level_id FROM jadwal WHERE id = $1', [j.xSen]);
    await api('get', `/api/akademik/nilai/roster?level_id=${lv.level_id}`, 'y').expect(403);
    await api('get', `/api/akademik/nilai/roster?level_id=${lv.level_id}`, 'x').expect(200);
    await api('delete', `/api/pertemuan/${j.xSen}/${LALU}`, 'staff').expect(409);
  });
  it('libur tidak bisa diatur; jadwal baru dan penonaktifan guru memperhitungkan penunjukan', async () => {
    await db.query(`INSERT INTO kegiatan (judul, jenis, tanggal_mulai, tanggal_selesai) VALUES ('Libur', 'libur', $1, $1)`, [KAMIS]);
    await ganti('staff', 'xKam', KAMIS, 'y').expect(409);
    const [jd] = await db.query(`SELECT program_id, level_id, ruang_id, tanggal_mulai::text AS tanggal_mulai, tanggal_selesai::text AS tanggal_selesai FROM jadwal WHERE id = $1`, [j.zSen]);
    const r = await api('post', '/api/master/jadwal', 'staff', { ...jd, guru_id: g.y, hari: 1, jam_mulai: '12:30', jam_selesai: '13:30' }).expect(409);
    expect(r.body.error.message).toContain('guru pengganti');
    // jam kelas digeser menabrak jadwal lain milik pengganti
    await db.query(`UPDATE jadwal SET guru_id = $2, jam_mulai = '08:00', jam_selesai = '09:00' WHERE id = $1`, [j.zSen, g.y]);
    expect((await api('patch', `/api/master/jadwal/${j.xSen}`, 'staff', { jam_mulai: '08:30', jam_selesai: '10:00' }).expect(409)).body.error.message).toContain('jam baru');
    await db.query(`UPDATE jadwal SET guru_id = $2 WHERE id = $1`, [j.zSen, g.z]);
    expect((await api('post', `/api/master/guru/${g.y}/deactivate`, 'admin').expect(409)).body.error.message).toContain('guru pengganti');
  });
});
