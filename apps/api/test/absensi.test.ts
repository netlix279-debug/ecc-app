import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { addUser, bearer, loginAs, setup } from './helpers';

let app: ReturnType<typeof createApp>;
let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {}, g: Record<string, string> = {}, j: Record<string, string> = {}, s: Record<string, string> = {};
let level = '';
const api = (m: 'get' | 'put', url: string, who: string, body?: object) => {
  const r = (request(app) as any)[m](url).set(bearer(t[who]!));
  return body ? r.send(body) : r;
};
const geser = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const INI = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const LALU = geser(INI, -7), DUA = geser(INI, -14), hari = new Date(INI).getUTCDay() || 7;
const daftar = async (who: string) => (await api('get', '/api/akademik/absensi/pertemuan', who).expect(200)).body as { hari_ini: any[]; belum: any[] };
const roster = async (who: string, tanggal: string, jd = 'x') => (await api('get', `/api/akademik/absensi/roster?jadwal_id=${j[jd]}&tanggal=${tanggal}&pageSize=500`, who).expect(200)).body;
const isi = (who: string, tanggal: string, rows: object[], jd = 'x') => api('put', '/api/akademik/absensi', who, { jadwal_id: j[jd], tanggal, rows });
const tersimpan = async (tanggal: string) => Object.fromEntries((await db.query(`SELECT s.nama, a.status FROM absensi a JOIN siswa s ON s.id = a.siswa_id WHERE a.tanggal = $1`, [tanggal])).map((r: any) => [r.nama, r.status]));

beforeAll(async () => {
  const st = await setup();
  db = st.db; app = createApp({ db });
  const uid: Record<string, string> = {};
  for (const [k, r] of Object.entries({ sa: 'SA', admin: 'Admin', staff: 'Staff', principal: 'Principal', x: 'Guru', y: 'Guru', murid: 'Siswa' } as const)) {
    uid[k] = await addUser(db, { email: `${k}@x.id`, roles: [r] }); t[k] = (await loginAs(app, `${k}@x.id`)).token;
  }
  const [lv] = await db.query(`SELECT l.id, l.program_id FROM levels l JOIN programs p ON p.id = l.program_id WHERE p.code = 'inggris' AND l.nama = 'Beginner'`);
  level = lv.id;
  for (const k of ['x', 'y']) g[k] = (await db.query(`INSERT INTO guru (nama, email, status, user_id) VALUES ($1,$2,'approved',$3) RETURNING id`, [`Guru ${k.toUpperCase()}`, `${k}@x.id`, uid[k]]))[0].id;
  const [r] = await db.query(`INSERT INTO ruang (kode) VALUES ('Z1') RETURNING id`);
  for (const [k, jam] of [['x', '13:00'], ['y', '16:00']] as const)
    j[k] = (await db.query(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,$5,$6::time,$6::time + interval '90 minutes',$7,$8,'approved') RETURNING id`,
      [lv.program_id, lv.id, g[k], r.id, hari, jam, geser(INI, -100), geser(INI, 100)]))[0].id;
  for (const [k, mulai] of [['Ana', -90], ['Budi', -90], ['Citra', -90], ['Baru', -3]] as const) {
    s[k] = (await db.query(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, user_id) VALUES ($1,$2,'2000-01-01',$3,$4) RETURNING id`, [`ECC-${k}`, k, `${k}@x.id`, k === 'Ana' ? uid.murid : null]))[0].id;
    const [e] = await db.query(`INSERT INTO enrollment (siswa_id, program_id, level_id, mulai) VALUES ($1,$2,$3,$4) RETURNING id`, [s[k], lv.program_id, lv.id, geser(INI, mulai)]);
    await db.query('INSERT INTO enrollment_jadwal (enrollment_id, jadwal_id) VALUES ($1,$2)', [e.id, j.x]);
  }
});

describe('daftar pertemuan untuk diisi', () => {
  it('guru hanya kelasnya, staf semua kelas; siswa dan yang belum login ditolak', async () => {
    const x = await daftar('x');
    expect(x.hari_ini.map((k) => [k.jadwal_id, k.siswa, k.terisi])).toEqual([[j.x, 4, false]]);
    expect(x.belum.map((k) => [k.tanggal, k.siswa])).toEqual([[LALU, 3], [DUA, 3]]);
    for (const w of ['staff', 'admin', 'sa', 'principal']) expect((await daftar(w)).hari_ini.map((k) => k.guru)).toEqual(['Guru X', 'Guru Y']);
    await api('get', '/api/akademik/absensi/pertemuan', 'murid').expect(403);
    await request(app).get('/api/akademik/absensi/pertemuan').expect(401);
  });
  it('pengganti menggeser kelas ke guru pengganti; ditiadakan dan libur tidak ditagih', async () => {
    await db.query(`INSERT INTO pertemuan (jadwal_id, tanggal, guru_pengganti_id, alasan) VALUES ($1,$2,$3,'Sakit'), ($1,$4,NULL,'Mati listrik')`, [j.x, LALU, g.y, DUA]);
    expect((await daftar('x')).belum).toEqual([]);
    expect((await daftar('y')).belum.map((k) => [k.tanggal, k.guru, k.menggantikan])).toEqual([[LALU, 'Guru Y', 'Guru X']]);
    expect((await daftar('staff')).belum.map((k) => k.tanggal)).toEqual([LALU]);
    await db.query('DELETE FROM pertemuan');
    await db.query(`INSERT INTO kegiatan (judul, jenis, tanggal_mulai, tanggal_selesai) VALUES ('Libur', 'libur', $1, $1)`, [DUA]);
    expect((await daftar('x')).belum.map((k) => k.tanggal)).toEqual([LALU]);
    expect((await roster('x', DUA)).pertemuan.libur).toBe(true);
    await db.query('DELETE FROM kegiatan');
  });
});

describe('mengisi absensi', () => {
  it('daftar siswa memuat info kelas dan menandai yang terdaftar belakangan', async () => {
    const r = await roster('x', LALU);
    expect(r.items.map((x: any) => [x.nama, x.baru])).toEqual([['Ana', false], ['Baru', true], ['Budi', false], ['Citra', false]]);
    expect(r.kelas).toMatchObject({ level: 'Beginner', ruang: 'Z1', jam_mulai: '13:00', jam_selesai: '14:30' });
    expect((await roster('x', geser(LALU, 1))).pertemuan).toBeNull(); // bukan hari kelas
  });
  it('satu kelas tersimpan sekaligus dan hilang dari daftar belum diisi', async () => {
    await isi('x', LALU, [{ siswa_id: s.Ana, status: 'hadir', bawaan: true }, { siswa_id: s.Budi, status: 'alpa' }, { siswa_id: s.Citra, status: 'hadir', bawaan: true }]).expect(204);
    expect(await tersimpan(LALU)).toEqual({ Ana: 'hadir', Budi: 'alpa', Citra: 'hadir' });
    expect((await daftar('x')).belum.map((k) => k.tanggal)).toEqual([DUA]);
  });
  it('"hadir" bawaan tidak menimpa isian orang lain; pilihan sendiri tetap menimpa', async () => {
    await isi('staff', LALU, [{ siswa_id: s.Budi, status: 'hadir', bawaan: true }, { siswa_id: s.Ana, status: 'sakit' }]).expect(204);
    expect(await tersimpan(LALU)).toEqual({ Ana: 'sakit', Budi: 'alpa', Citra: 'hadir' });
  });
  it('siswa yang terkirim dua kali memakai pilihan terakhir', async () => {
    await isi('x', LALU, [{ siswa_id: s.Ana, status: 'izin' }, { siswa_id: s.Ana, status: 'hadir' }]).expect(204);
    expect((await tersimpan(LALU)).Ana).toBe('hadir');
  });
  it('Admin hanya mengubah; satu baris baru membatalkan semuanya', async () => {
    await isi('admin', LALU, [{ siswa_id: s.Ana, status: 'izin' }, { siswa_id: s.Baru, status: 'hadir' }]).expect(403);
    await isi('admin', DUA, [{ siswa_id: s.Ana, status: 'hadir', bawaan: true }]).expect(403);
    expect((await tersimpan(LALU)).Ana).toBe('hadir');
    await isi('admin', LALU, [{ siswa_id: s.Ana, status: 'izin' }]).expect(204);
  });
  it('menolak isian yang tidak sah', async () => {
    const ok = [{ siswa_id: s.Ana, status: 'hadir' }];
    await isi('x', INI, []).expect(400);
    await isi('x', INI, [{ siswa_id: s.Ana, status: 'bolos' }]).expect(400);
    await isi('x', INI, [{ siswa_id: '00000000-0000-4000-8000-000000000000', status: 'hadir' }]).expect(400);
    await isi('x', geser(INI, 7), ok).expect(400);
    await isi('x', geser(INI, -1), ok).expect(400);
    await isi('x', '2026-02-31', ok).expect(400); // tanggal yang tidak ada
    await api('get', `/api/akademik/absensi/roster?jadwal_id=${j.x}&tanggal=2026-02-31`, 'x').expect(400);
    await isi('y', INI, ok).expect(404);
    for (const w of ['principal', 'murid']) await isi(w, INI, ok).expect(403);
    expect(await tersimpan(INI)).toEqual({});
  });
});

describe('menyimpan nilai', () => {
  it('banyak sel sekaligus; ganda memakai yang terakhir; Admin hanya mengubah; di luar 0-100 ditolak', async () => {
    const k = (await api('put', `/api/akademik/komponen/${level}`, 'staff', { items: [{ nama: 'Tugas', bobot: 40 }, { nama: 'UAS', bobot: 60 }] }).expect(200)).body.items.map((x: any) => x.id);
    const kirim = (who: string, rows: [string, number, number][]) => api('put', '/api/akademik/nilai', who, { level_id: level, rows: rows.map(([n, i, nilai]) => ({ siswa_id: s[n], komponen_id: k[i], nilai })) });
    await kirim('x', [['Ana', 0, 80], ['Ana', 1, 90.5], ['Budi', 0, 0], ['Budi', 0, 70]]).expect(204);
    const r = (await api('get', `/api/akademik/nilai/roster?level_id=${level}`, 'x').expect(200)).body.items;
    expect(r.find((x: any) => x.nama === 'Ana')).toMatchObject({ nilai: { [k[0]]: 80, [k[1]]: 90.5 }, rata: 86.3 });
    expect(r.find((x: any) => x.nama === 'Budi').nilai).toEqual({ [k[0]]: 70 });
    await kirim('admin', [['Ana', 0, 10], ['Budi', 1, 50]]).expect(403);
    await kirim('admin', [['Ana', 0, 85]]).expect(204);
    await kirim('x', [['Ana', 0, 100.5]]).expect(400);
    await kirim('x', [['Ana', 0, -1]]).expect(400);
    await kirim('principal', [['Ana', 0, 85]]).expect(403);
  });
});
