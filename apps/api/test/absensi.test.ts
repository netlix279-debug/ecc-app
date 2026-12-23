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

describe('pilih tanggal', () => {
  const pada = async (who: string, tanggal: string) => (await api('get', `/api/akademik/absensi/pertemuan?tanggal=${tanggal}`, who).expect(200)).body;
  it('hanya kelas pada tanggal itu, dengan rekapnya; hari lain dan masa depan kosong', async () => {
    const [k] = (await pada('x', LALU)).kelas;
    expect(k).toMatchObject({ jadwal_id: j.x, tanggal: LALU, terisi: true, hadir: 1, izin: 1, sakit: 0, alpa: 1, siswa: 3, peserta: 4 });
    expect((await pada('staff', geser(LALU, 1))).kelas).toEqual([]);
    expect((await pada('staff', geser(INI, 7))).kelas).toEqual([]);
    await api('get', '/api/akademik/absensi/pertemuan?tanggal=2026-02-31', 'x').expect(400);
  });
  it('libur dan pertemuan yang ditiadakan tetap tampil dengan keterangannya', async () => {
    await db.query(`INSERT INTO kegiatan (judul, jenis, tanggal_mulai, tanggal_selesai) VALUES ('Cuti bersama', 'libur', $1, $1)`, [DUA]);
    await db.query(`INSERT INTO pertemuan (jadwal_id, tanggal, guru_pengganti_id, alasan) VALUES ($1,$2,NULL,'Banjir')`, [j.y, DUA]);
    const d = await pada('staff', DUA);
    expect(d.libur).toBe('Cuti bersama');
    expect(d.kelas.map((k: any) => [k.guru, k.libur, k.ditiadakan])).toEqual([['Guru X', true, false], ['Guru Y', true, true]]);
    expect(d.belum.map((k: any) => k.tanggal)).toEqual([]);
    await db.query('DELETE FROM kegiatan'); await db.query('DELETE FROM pertemuan');
  });
});

describe('tidak tercatat dua kali', () => {
  it('menyimpan berulang dan bersamaan tetap satu catatan per siswa', async () => {
    const rows = [{ siswa_id: s.Ana, status: 'hadir' }, { siswa_id: s.Budi, status: 'hadir' }];
    await Promise.all([1, 2, 3].map(() => isi('x', DUA, rows).expect(204)));
    expect((await db.query('SELECT count(*)::int AS n FROM absensi WHERE tanggal = $1', [DUA]))[0].n).toBe(2);
    expect((await roster('x', DUA)).diisi.oleh).toBeTruthy();
  });
  it('siswa tanpa jadwal yang sudah diabsen di kelas lain level itu ditolak, dan tidak bisa saling mendahului', async () => {
    const id = (await db.query(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email) VALUES ('ECC-T', 'Tanpa', '2000-01-01', 't@x.id') RETURNING id`))[0].id;
    await db.query(`INSERT INTO enrollment (siswa_id, program_id, level_id, mulai) SELECT $1, program_id, id, $3 FROM levels WHERE id = $2`, [id, level, geser(INI, -90)]);
    const baris = [{ siswa_id: id, status: 'hadir' }];
    const kode = (await Promise.all([isi('x', DUA, baris), isi('y', DUA, baris, 'y')])).map((r: any) => r.status).sort();
    expect(kode).toEqual([204, 409]);
    const jam = [await roster('x', DUA), await roster('y', DUA, 'y')].map((r) => r.items.find((x: any) => x.siswa_id === id).kelas_lain);
    expect(jam.filter(Boolean)).toHaveLength(1);
    // siswa yang memang memilih kedua jadwal boleh diabsen di keduanya
    const [e] = await db.query('SELECT id FROM enrollment WHERE siswa_id = $1', [s.Citra]);
    await db.query('INSERT INTO enrollment_jadwal (enrollment_id, jadwal_id) VALUES ($1,$2)', [e.id, j.y]);
    const citra = [{ siswa_id: s.Citra, status: 'hadir' }];
    await isi('x', DUA, citra).expect(204); await isi('y', DUA, citra, 'y').expect(204);
    await db.query('DELETE FROM siswa WHERE id = $1', [id]); await db.query('DELETE FROM enrollment_jadwal WHERE jadwal_id = $1', [j.y]);
  });
});

describe('notifikasi absensi belum disimpan', () => {
  const jumlah = async (who: string) => (await api('get', '/api/dashboard/antrean', who).expect(200)).body.absensi;
  it('menghitung pertemuan yang sudah selesai; Admin dan Principal tidak; berkurang setelah disimpan', async () => {
    // jam kelas dibuat pasti sudah selesai, lalu pasti belum selesai, supaya tes tidak bergantung jam dijalankan
    const jam = (a: string, b: string) => db.query('UPDATE jadwal SET jam_mulai = $1, jam_selesai = $2 WHERE id = $3', [a, b, j.x]);
    await db.query('DELETE FROM absensi');
    await jam('00:00', '23:59');
    const lalu = await jumlah('x'); // LALU dan DUA
    expect(lalu).toBe(2);
    await db.query('UPDATE jadwal SET tanggal_selesai = $1 WHERE id = $2', [INI, j.x]);
    await db.query(`UPDATE jadwal SET jam_mulai = '00:00', jam_selesai = '00:00:01' WHERE id = $1`, [j.x]);
    expect(await jumlah('x')).toBe(3);
    expect([await jumlah('sa'), await jumlah('staff'), await jumlah('admin'), await jumlah('principal'), await jumlah('y')]).toEqual([3, 3, 0, 0, 0]);
    await isi('x', LALU, [{ siswa_id: s.Ana, status: 'hadir' }]).expect(204);
    expect(await jumlah('x')).toBe(2);
    await db.query(`INSERT INTO pertemuan (jadwal_id, tanggal, guru_pengganti_id, alasan) VALUES ($1,$2,$3,'Sakit')`, [j.x, DUA, g.y]);
    expect([await jumlah('x'), await jumlah('y')]).toEqual([1, 1]);
    await db.query('DELETE FROM pertemuan'); await jam('13:00', '14:30');
    await db.query('UPDATE jadwal SET tanggal_selesai = $1 WHERE id = $2', [geser(INI, 100), j.x]);
  });
});

describe('laporan harian', () => {
  const laporan = async (who: string, tanggal: string) => (await api('get', `/api/akademik/absensi/laporan?tanggal=${tanggal}`, who).expect(200)).body;
  const catat = (nama: string, hari: number, status: string) => db.query(`INSERT INTO absensi (jadwal_id, siswa_id, tanggal, status) VALUES ($1,$2,$3,$4) ON CONFLICT (jadwal_id, siswa_id, tanggal) DO UPDATE SET status = $4`, [j.x, s[nama], geser(INI, hari), status]);
  it('menghitung berturut-turut dan 30 hari terakhir; hadir memutus hitungan', async () => {
    await db.query('DELETE FROM absensi');
    for (const [n, h, st] of [['Ana', -7, 'sakit'], ['Ana', 0, 'alpa'], ['Budi', -21, 'izin'], ['Budi', -14, 'alpa'], ['Budi', -7, 'hadir'], ['Budi', 0, 'sakit'],
      ['Citra', -35, 'alpa'], ['Citra', -28, 'hadir'], ['Citra', 0, 'izin'], ['Baru', 0, 'hadir']] as const) await catat(n, h, st);
    const d = await laporan('staff', INI);
    expect(d.tidak_masuk.map((r: any) => [r.nama, r.status, r.berturut, r.tanggal_absen.length])).toEqual([['Ana', 'alpa', 2, 2], ['Budi', 'sakit', 1, 3], ['Citra', 'izin', 1, 1]]);
    expect(d.kelas.map((k: any) => [k.guru, k.terisi, k.hadir])).toEqual([['Guru X', true, 1], ['Guru Y', false, 0]]);
    // laporan tanggal lampau tidak terpengaruh absensi sesudahnya
    expect((await laporan('staff', LALU)).tidak_masuk.map((r: any) => [r.nama, r.berturut])).toEqual([['Ana', 1]]);
  });
  it('batas 30 hari: hari ke-29 dihitung, hari ke-30 tidak', async () => {
    await db.query('DELETE FROM absensi');
    for (const h of [-30, -29, 0]) await catat('Ana', h, 'alpa');
    expect((await laporan('sa', INI)).tidak_masuk[0].tanggal_absen).toEqual([INI, geser(INI, -29)]);
  });
  it('guru hanya kelasnya; siswa ditolak; tanggal salah 400', async () => {
    expect((await laporan('y', INI)).tidak_masuk).toEqual([]);
    expect((await laporan('x', INI)).tidak_masuk).toHaveLength(1);
    expect((await laporan('principal', INI)).tidak_masuk).toHaveLength(1);
    await api('get', '/api/akademik/absensi/laporan', 'murid').expect(403);
    await api('get', '/api/akademik/absensi/laporan?tanggal=kemarin', 'staff').expect(400);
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
