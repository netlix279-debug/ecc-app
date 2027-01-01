import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prosesCodingBerbayar } from '../src/modules/keuangan/coding';
import { addUser, bearer, loginAs, setup } from './helpers';

let app: ReturnType<typeof createApp>;
let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {};
let coding = 0, level = '', jadwal = '';
const siswa: Record<string, string> = {};
const get = (url: string, who: string) => request(app).get(url).set(bearer(t[who]!));
const berbayar = async (nama: string) => (await db.query<{ b: string | null }>('SELECT berbayar_sejak AS b FROM enrollment WHERE siswa_id = $1', [siswa[nama]]))[0]!.b;

beforeAll(async () => {
  const s = await setup();
  db = s.db; app = createApp({ db });
  for (const [k, roles] of Object.entries({ admin: ['Admin'], front: ['FrontOffice'], staff: ['Staff'], guru: ['Guru'], koor: ['KoorProgram'], keu: ['HRKeuangan'] })) await addUser(db, { email: `${k}@x.id`, roles: roles as any });
  for (const k of ['admin', 'front', 'staff', 'guru', 'koor', 'keu']) t[k] = (await loginAs(app, `${k}@x.id`)).token;
  coding = (await db.query<{ id: number }>(`SELECT id FROM programs WHERE code = 'coding'`))[0]!.id;
  level = (await db.query<{ id: string }>(`INSERT INTO levels (program_id, nama, urutan, pertemuan_gratis, status) VALUES ($1,'Uji Coding',99,5,'approved') RETURNING id`, [coding]))[0]!.id;
  await db.query(`INSERT INTO tarif (program_id, level_id, tipe, harga) VALUES ($1,$2,'bulanan',200000)`, [coding, level]);
  const [g] = await db.query<{ id: string }>(`INSERT INTO guru (nama, email, status, user_id) VALUES ('Bu Guru','guru@x.id','approved',(SELECT id FROM users WHERE email='guru@x.id')) RETURNING id`);
  const [r] = await db.query<{ id: string }>(`INSERT INTO ruang (kode) VALUES ('Z1') RETURNING id`);
  // kelas tiap hari ini, sehingga jumlah pertemuan selesai = umur pendaftaran
  jadwal = (await db.query<{ id: string }>(
    `INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status)
     VALUES ($1,$2,$3,$4,extract(isodow FROM now() AT TIME ZONE 'Asia/Jakarta'),'00:00','00:01','2020-01-01','2099-12-31','approved') RETURNING id`, [coding, level, g!.id, r!.id]))[0]!.id;
  // lama: 5 minggu sejak mulai (6 pertemuan); baru: 3 minggu (4 pertemuan)
  for (const [nama, hari] of [['Lama', 35], ['Baru', 21]] as const) {
    siswa[nama] = (await db.query<{ id: string }>(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, created_at) VALUES ($1,$2,'2012-01-01', $1 || '@x.id', now() - make_interval(days => $3)) RETURNING id`, [`U-${nama}`, nama, hari]))[0]!.id;
    const [e] = await db.query<{ id: string }>(`INSERT INTO enrollment (siswa_id, program_id, level_id, pertemuan_gratis, mulai) VALUES ($1,$2,$3,5,(now() AT TIME ZONE 'Asia/Jakarta')::date - $4::int) RETURNING id`, [siswa[nama], coding, level, hari]);
    await db.query('INSERT INTO enrollment_jadwal (enrollment_id, jadwal_id) VALUES ($1,$2)', [e!.id, jadwal]);
  }
  await db.query('INSERT INTO user_program (user_id, program_id) VALUES ((SELECT id FROM users WHERE email=$1), $2)', ['koor@x.id', coding]);
});

describe('Coding berbayar otomatis setelah pertemuan ke-5', () => {
  it('dihitung dari keterdaftaran, tanpa absensi; sekali saja', async () => {
    expect(await prosesCodingBerbayar(db)).toBe(1);
    expect(await berbayar('Lama')).not.toBeNull();
    expect(await berbayar('Baru')).toBeNull();
    const tg = await db.query<{ jumlah: number }>(`SELECT jumlah::int AS jumlah FROM tagihan WHERE siswa_id = $1 AND NOT batal`, [siswa.Lama]);
    expect(tg).toEqual([{ jumlah: 200000 }]);
    expect(await prosesCodingBerbayar(db)).toBe(0);
  });
});

describe('Beranda: kelas hari ini dan punya tagihan', () => {
  const daftar = async (who: string) => (await get('/api/dashboard/ringkasan', who).expect(200)).body.siswa_bertagihan;
  it('Front Office dan Koordinator Program melihat nominal; Guru dan Staff tidak; Admin bukan sasaran', async () => {
    for (const w of ['front', 'koor']) expect((await daftar(w)).map((x: any) => [x.nama, x.sisa])).toEqual([['Lama', 200000]]);
    for (const w of ['guru', 'staff']) expect((await daftar(w)).map((x: any) => [x.nama, x.sisa])).toEqual([['Lama', null]]);
    expect(await daftar('admin')).toBeNull();
  });
});

describe('laporan jumlah siswa', () => {
  it('hanya peran yang boleh membaca tagihan', async () => {
    for (const w of ['guru', 'staff']) await get('/api/dashboard/jumlah-siswa', w).expect(403);
    for (const w of ['admin', 'front', 'koor', 'keu']) await get('/api/dashboard/jumlah-siswa', w).expect(200);
  });
  it('per program, level, kelas, dan daftar yang bisa dicari', async () => {
    const b = (await get('/api/dashboard/jumlah-siswa', 'admin').expect(200)).body;
    expect(b.total).toBe(2);
    expect(b.program.map((x: any) => x.siswa)).toEqual([2]);
    expect(b.level.map((x: any) => [x.level, x.siswa])).toEqual([['Uji Coding', 2]]);
    expect(b.kelas.map((x: any) => [x.guru, x.siswa])).toEqual([['Bu Guru', 2]]);
    const d = (await get(`/api/dashboard/jumlah-siswa/daftar?q=lam&kelas_id=${b.kelas[0].kelas_id}`, 'admin').expect(200)).body;
    expect(d.total).toBe(1); expect(d.items[0].nama).toBe('Lama'); expect(d.items[0].waktu).toContain('00:00');
  });
});
