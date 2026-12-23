import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let app: ReturnType<typeof createApp>;
let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {}, g: Record<string, string> = {};
const geser = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const hariIni = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const HARI = new Date(hariIni).getUTCDay() || 7;
const LALU = geser(hariIni, -7);
const get = (url: string, who?: string) => { const r = request(app).get(url); return who ? r.set(bearer(t[who]!)) : r; };
let jd = '', siswa = '', lv: { id: string; program_id: number };

beforeAll(async () => {
  const s = await setup();
  db = s.db; app = createApp({ db });
  const uid: Record<string, string> = {};
  for (const [k, r] of Object.entries({ sa: 'SA', staff: 'Staff', x: 'Guru', y: 'Guru', murid: 'Siswa' } as const)) {
    uid[k] = await addUser(db, { email: `${k}@x.id`, roles: [r] }); t[k] = (await loginAs(app, `${k}@x.id`)).token;
  }
  lv = (await db.query<typeof lv>(`SELECT l.id, l.program_id FROM levels l JOIN programs p ON p.id = l.program_id WHERE p.code = 'inggris' AND l.nama = 'Beginner'`))[0]!;
  for (const k of ['x', 'y']) g[k] = (await db.query<{ id: string }>(`INSERT INTO guru (nama, email, status, user_id) VALUES ($1,$2,'approved',$3) RETURNING id`, [`Guru ${k}`, `${k}@x.id`, uid[k]]))[0]!.id;
  siswa = (await db.query<{ id: string }>(`INSERT INTO siswa (no_induk, user_id, nama, tgl_lahir, email) VALUES ('ECC-1',$1,'Murid','2000-01-01','murid@x.id') RETURNING id`, [uid.murid]))[0]!.id;
  await db.query(`INSERT INTO enrollment (siswa_id, program_id, level_id, mulai) VALUES ($1,$2,$3,$4)`, [siswa, lv.program_id, lv.id, geser(hariIni, -90)]);
});

describe('persiapan portal', () => {
  it('langkah tercentang sendiri dari datanya; hanya SA dan Admin', async () => {
    await get('/api/dashboard/persiapan', 'staff').expect(403);
    await get('/api/dashboard/persiapan', 'murid').expect(403);
    const a = (await get('/api/dashboard/persiapan', 'sa').expect(200)).body;
    expect(a).toMatchObject({ pembayaran: false, whatsapp: false, ruang: false, jadwal: false, tarif: false, buku: false, guru: true });
    const [r] = await db.query<{ id: string }>(`INSERT INTO ruang (kode) VALUES ('A1') RETURNING id`);
    jd = (await db.query<{ id: string }>(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status)
      VALUES ($1,$2,$3,$4,$5,'13:00','14:30',$6,$7,'approved') RETURNING id`, [lv.program_id, lv.id, g.x, r!.id, HARI, geser(hariIni, -30), geser(hariIni, 100)]))[0]!.id;
    await db.query(`INSERT INTO tarif (program_id, level_id, tipe, harga) VALUES ($1,NULL,'bulanan',400000), ($1,$2,'bulanan',300000)`, [lv.program_id, lv.id]);
    await db.query(`INSERT INTO settings (key, value) VALUES ('info_pembayaran','BCA 1'), ('kontak_wa','6281') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
    expect((await get('/api/dashboard/persiapan', 'sa')).body).toMatchObject({ pembayaran: true, whatsapp: true, ruang: true, jadwal: true, tarif: true, buku: false });
  });
});

describe('halaman depan', () => {
  it('harga mulai dan jadwal tampil tanpa login, tanpa nama guru dan ruang', async () => {
    const r = (await get('/api/public/program').expect(200)).body;
    const p = r.programs.find((x: any) => x.id === lv.program_id);
    expect(p).toMatchObject({ mulai: 300000, paket: false });
    expect(p.jadwal).toEqual([{ program_id: lv.program_id, level_id: lv.id, level: 'Beginner', hari: HARI, jam_mulai: '13:00', jam_selesai: '14:30' }]);
    expect(r.programs.find((x: any) => x.id !== lv.program_id)).toMatchObject({ mulai: null, jadwal: [] });
  });
});

describe('beranda guru', () => {
  const beranda = async (who: string) => (await get('/api/dashboard/guru', who).expect(200)).body;
  it('hanya untuk guru; berisi kelas hari ini dan absensi yang belum diisi', async () => {
    await get('/api/dashboard/guru', 'staff').expect(403);
    const a = await beranda('x');
    expect(a.hari_ini).toMatchObject([{ jadwal_id: jd, tanggal: hariIni, terisi: false, siswa: 1, menggantikan: null }]);
    expect(a.belum.map((x: any) => x.tanggal)).toEqual([LALU, geser(hariIni, -14)]);
    expect(await beranda('y')).toEqual({ hari_ini: [], belum: [] });
  });
  it('yang sudah diisi hilang; yang digantikan pindah ke pengganti; libur tidak dihitung', async () => {
    await request(app).put('/api/akademik/absensi').set(bearer(t.x!)).send({ jadwal_id: jd, tanggal: LALU, rows: [{ siswa_id: siswa, status: 'hadir' }] }).expect(204);
    expect((await beranda('x')).belum.map((x: any) => x.tanggal)).toEqual([geser(hariIni, -14)]);
    await db.query(`INSERT INTO pertemuan (jadwal_id, tanggal, guru_pengganti_id, alasan) VALUES ($1,$2,$3,'Sakit')`, [jd, hariIni, g.y]);
    expect((await beranda('x')).hari_ini).toEqual([]);
    expect((await beranda('y')).hari_ini).toMatchObject([{ jadwal_id: jd, menggantikan: 'Guru x' }]);
    await db.query(`INSERT INTO kegiatan (judul, jenis, tanggal_mulai, tanggal_selesai, audiens) VALUES ('Libur','libur',$1,$1,'siswa')`, [geser(hariIni, -14)]);
    expect((await beranda('x')).belum).toEqual([]);
  });
});

describe('urutan tagihan siswa', () => {
  it('yang belum lunas dulu, mulai dari jatuh tempo paling lama; istilah lama dibaca sebagai Biaya kursus', async () => {
    const ins = (nomor: string, deskripsi: string, tempo: string) => db.query(
      `INSERT INTO tagihan (nomor, siswa_id, jenis, deskripsi, jumlah_kotor, jumlah, jatuh_tempo) VALUES ($1,$2,'registrasi',$3,100,100,$4)`, [nomor, siswa, deskripsi, tempo]);
    await ins('T1', 'Course fee lama', geser(hariIni, -20)); await ins('T2', 'Lunas', geser(hariIni, -40)); await ins('T3', 'Baru', geser(hariIni, 10));
    await db.query(`INSERT INTO pembayaran (tagihan_id, jumlah, metode, tanggal) SELECT id, 100, 'tunai', $1 FROM tagihan WHERE nomor = 'T2'`, [hariIni]);
    const items = (await get('/api/keuangan/tagihan', 'murid').expect(200)).body.items;
    expect(items.map((x: any) => x.nomor)).toEqual(['T1', 'T3', 'T2']);
    expect(items[0].deskripsi).toBe('Biaya kursus lama');
  });
});

describe('batas percobaan login', () => {
  it('hanya login gagal yang dihitung, per akun, dengan pesan yang jelas', async () => {
    const semula = env.LOGIN_RATE_LIMIT_MAX;
    env.LOGIN_RATE_LIMIT_MAX = 3;
    const a = createApp({ db });
    env.LOGIN_RATE_LIMIT_MAX = semula;
    for (let i = 0; i < 6; i++) expect((await loginAs(a, 'staff@x.id')).res.status).toBe(200);
    for (let i = 0; i < 3; i++) expect((await loginAs(a, 'STAFF@x.id', 'salah-salah')).res.status).toBe(401);
    const { res } = await loginAs(a, 'staff@x.id', PASSWORD);
    expect(res.status).toBe(429);
    expect(res.body.error).toEqual({ code: 'TOO_MANY_REQUESTS', message: 'Terlalu banyak percobaan, coba lagi dalam 15 menit.' });
    expect((await loginAs(a, 'x@x.id')).res.status).toBe(200);
  });
});
