import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '@ecc/shared';
import { addUser, bearer, loginAs, setup } from './helpers';

/** Batas angka yang bisa diatur (laporan absensi harian, Laporan Principal) dan urutan daftar: yang perlu tindakan di atas. */
let ctx: Awaited<ReturnType<typeof setup>>;
const t: Record<string, string> = {};
let prog = 0;
const api = (m: 'get' | 'put', url: string, who: string, body?: object) => { const r = (request(ctx.app) as any)[m]('/api' + url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const one = async (sql: string, a: unknown[] = []) => (await ctx.db.query<any>(sql, a))[0];
const geser = (n: number) => new Date(Date.now() + 7 * 36e5 + n * 864e5).toISOString().slice(0, 10);

beforeAll(async () => {
  ctx = await setup();
  const { db } = ctx;
  const peran: Record<string, Role> = { sa: 'SA', admin: 'Admin', principal: 'Principal', staff: 'Staff' };
  for (const [k, r] of Object.entries(peran)) { await addUser(db, { email: `${k}@x.id`, roles: [r], name: k }); t[k] = (await loginAs(ctx.app, `${k}@x.id`)).token; }
  prog = (await one(`SELECT id FROM programs WHERE code = 'inggris'`)).id;
  const level = (await one(`INSERT INTO levels (program_id, nama, urutan, status) VALUES ($1,'Level Uji',900,'approved') RETURNING id`, [prog])).id;
  const guru = (await one(`INSERT INTO guru (nama, email, status) VALUES ('Guru Uji','g@x.id','approved') RETURNING id`)).id;
  const ruang = (await one(`INSERT INTO ruang (kode, kapasitas) VALUES ('RU', 10) RETURNING id`)).id;
  const jadwal = (await one(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,1,'10:00','11:00',$5,$6,'approved') RETURNING id`, [prog, level, guru, ruang, geser(-30), geser(200)])).id;
  // enam dari sepuluh kursi terisi
  for (let i = 0; i < 6; i++) {
    const s = (await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email) VALUES ($1,$2,'2000-01-01',$3) RETURNING id`, [`U-${i}`, `Siswa ${i}`, `s${i}@x.id`])).id;
    const e = (await one('INSERT INTO enrollment (siswa_id, program_id, level_id) VALUES ($1,$2,$3) RETURNING id', [s, prog, level])).id;
    await db.query('INSERT INTO enrollment_jadwal (enrollment_id, jadwal_id) VALUES ($1,$2)', [e, jadwal]);
  }
});

describe('batas angka', () => {
  const laporan = async () => (await api('get', '/dashboard/principal', 'principal').expect(200)).body;

  it('memakai angka awal selama belum diatur', async () => {
    const d = await laporan();
    expect(d.batas).toEqual({ hadir_min: 80, tagih_min: 80, pendapatan_turun: 10, kelas_sepi: 50, kelas_penuh: 90 });
    expect([d.kelas.sepi.length, d.kelas.penuh.length]).toEqual([0, 0]);
    expect((await api('get', '/akademik/absensi/laporan', 'staff').expect(200)).body.batas).toEqual({ beruntun: 2, sebulan: 3 });
  });

  it('perubahannya langsung berlaku di laporan, sebagian angka pun boleh', async () => {
    await api('put', '/alert/angka', 'admin', { kelas_sepi: 70, hadir_min: 75, harian_beruntun: 4 }).expect(204);
    let d = await laporan();
    expect(d.batas).toMatchObject({ kelas_sepi: 70, hadir_min: 75, tagih_min: 80 });
    expect([d.kelas.sepi.length, d.kelas.penuh.length]).toEqual([1, 0]);
    expect((await api('get', '/akademik/absensi/laporan', 'staff')).body.batas).toEqual({ beruntun: 4, sebulan: 3 });
    await api('put', '/alert/angka', 'sa', { kelas_sepi: 20, kelas_penuh: 60 }).expect(204);
    d = await laporan();
    expect([d.kelas.sepi.length, d.kelas.penuh.length]).toEqual([0, 1]);
  });

  it('menolak angka di luar batas, sepi yang tidak lebih kecil dari penuh, dan peran lain', async () => {
    await api('put', '/alert/angka', 'admin', { hadir_min: 101 }).expect(400);
    await api('put', '/alert/angka', 'admin', { kelas_sepi: 60 }).expect(400);
    await api('put', '/alert/angka', 'admin', { kelas_penuh: 20 }).expect(400);
    for (const w of ['principal', 'staff']) await api('put', '/alert/angka', w, { hadir_min: 70 }).expect(403);
    expect((await laporan()).batas).toMatchObject({ kelas_sepi: 20, kelas_penuh: 60, hadir_min: 75 });
  });
});

describe('urutan daftar', () => {
  it('tagihan: terbaru di atas; saat menagih, yang paling lama terlambat di atas', async () => {
    const siswa = (await one(`SELECT id FROM siswa WHERE no_induk = 'U-0'`)).id;
    // waktu dibuat diisi sendiri: jam basis data uji hanya sampai milidetik, jadi bisa kembar
    for (const [n, tempo, batal, dibuat] of [['akan', 5, false, -5], ['batal', -90, true, -4], ['lama', -40, false, -3], ['baru', -3, false, -2], ['lunas', -60, false, -1]] as const) {
      const id = (await one(`INSERT INTO tagihan (nomor, siswa_id, jenis, deskripsi, jumlah_kotor, jumlah, jatuh_tempo, batal, created_at) VALUES ($1,$2,'lainnya',$1,1000,1000,$3,$4,$5) RETURNING id`, [n, siswa, geser(tempo), batal, geser(dibuat)])).id;
      if (n === 'lunas') await ctx.db.query(`INSERT INTO pembayaran (tagihan_id, jumlah, metode, tanggal) VALUES ($1,1000,'tunai',$2)`, [id, geser(0)]);
    }
    const nomor = async (q = '') => (await api('get', `/keuangan/tagihan${q}`, 'admin').expect(200)).body.items.map((x: any) => x.nomor);
    expect(await nomor()).toEqual(['lunas', 'baru', 'lama', 'batal', 'akan']);
    expect(await nomor('?status=belum_lunas')).toEqual(['lama', 'baru', 'akan']);
    expect(await nomor('?status=terlambat')).toEqual(['lama', 'baru']);
    const urut = await nomor(`?siswa_id=${siswa}`);
    expect(urut.slice(0, 3)).toEqual(['lama', 'baru', 'akan']);
    expect(urut.slice(3).sort()).toEqual(['batal', 'lunas']);
  });

  it('pengeluaran: terbaru di atas; yang menunggu persetujuan, paling lama di atas', async () => {
    const [u] = await ctx.db.query<{ id: string }>('SELECT id FROM users LIMIT 1');
    for (const [n, h, status] of [['P-1', -3, 'pending'], ['P-2', -2, 'rejected'], ['P-3', -1, 'pending']] as const)
      await ctx.db.query(`INSERT INTO pengeluaran (nomor, kategori, keterangan, jumlah, sumber, status, requested_by, created_at) VALUES ($1,'lainnya',$1,1000,'rekening',$2,$3,$4)`, [n, status, u!.id, geser(h)]);
    const nomor = async (q = '') => (await api('get', `/pengeluaran${q}`, 'admin').expect(200)).body.items.map((x: any) => x.nomor);
    expect(await nomor()).toEqual(['P-3', 'P-2', 'P-1']);
    expect(await nomor('?status=pending')).toEqual(['P-1', 'P-3']);
  });

  it('jadwal menurut hari dan jam, akun menurut nama', async () => {
    // hari sebelumnya, dibuat belakangan: tetap tampil lebih dulu
    await ctx.db.query(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status)
      SELECT program_id, level_id, guru_id, ruang_id, x.hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status FROM jadwal, (VALUES (7), (2), (1)) x(hari) WHERE jadwal.hari <> x.hari`);
    const j = (await api('get', '/master/jadwal?pageSize=500', 'admin').expect(200)).body.items.map((x: any) => `${x.hari} ${x.jam_mulai}`);
    expect(j.length).toBeGreaterThan(1); expect(j).toEqual([...j].sort());
    const n = (await api('get', '/access/users?pageSize=50', 'admin').expect(200)).body.items.map((x: any) => x.name.toLowerCase());
    expect(n).toEqual([...n].sort());
  });

  it('ujian: yang akan datang di atas mulai dari yang terdekat, lalu yang sudah lewat', async () => {
    for (const [n, h] of [['jauh', 40], ['lewat', -5], ['dekat', 2], ['lama', -50]] as const)
      await ctx.db.query(`INSERT INTO ujian (nama, jenis, program_id, tanggal) VALUES ($1,'ujian',$2,$3)`, [n, prog, geser(h)]);
    expect((await api('get', '/akademik/ujian', 'admin').expect(200)).body.items.map((x: any) => x.nama)).toEqual(['dekat', 'jauh', 'lewat', 'lama']);
  });
});
