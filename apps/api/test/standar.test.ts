import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '@ecc/shared';
import { STANDAR, isiStandar } from '../src/scripts/standar-2026';
import { seedDummy } from '../src/scripts/dummy';
import { addUser, bearer, loginAs, setup } from './helpers';

let ctx: Awaited<ReturnType<typeof setup>>;
const t: Record<string, string> = {}, lv: Record<string, { id: string; program_id: number }> = {};
const api = (m: 'get' | 'post' | 'put' | 'patch', url: string, body?: object, siapa = 'admin') => request(ctx.app)[m](url).set(bearer(t[siapa]!)).send(body);
const jumlah = async (tabel: string) => (await ctx.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${tabel}`))[0]!.n;
const kini = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 7);
let sebelum: Record<string, number>, namaLama: { id: string; nama: string }[];
const TETAP = ['siswa', 'enrollment', 'registrasi', 'registrasi_program', 'jadwal', 'absensi', 'nilai', 'raport', 'tagihan', 'pembayaran', 'ujian'];

beforeAll(async () => {
  ctx = await setup();
  await seedDummy(ctx.db, { password: 'Dummy#12345' });
  for (const [k, role] of [['admin', 'Admin'], ['front', 'FrontOffice'], ['sa', 'SA']] as [string, Role][]) { await addUser(ctx.db, { email: `${k}@s.id`, roles: [role] }); t[k] = (await loginAs(ctx.app, `${k}@s.id`)).token; }
  sebelum = Object.fromEntries(await Promise.all(TETAP.map(async (x) => [x, await jumlah(x)])));
  namaLama = await ctx.db.query('SELECT id, nama FROM levels');
});

describe('mengisi dokumen harga 2026-2027', () => {
  it('mengganti level, tarif, dan buku tanpa menghapus data siswa', async () => {
    const bukuDitagih = await ctx.db.query('SELECT id FROM tagihan WHERE buku_id IS NOT NULL');
    const h = (await ctx.db.transaction((tx) => isiStandar(tx)))!;
    expect(h).toMatchObject({ level_diganti_nama: 5 + 12 + 3, level_baru: 13 + 1 + 1, buku_baru: 36 + 13 + 1 });
    for (const x of TETAP) expect(await jumlah(x), x).toBe(sebelum[x]);
    expect((await ctx.db.query('SELECT id FROM tagihan WHERE buku_id IS NOT NULL')).length).toBe(bukuDitagih.length);
    const aktif = await ctx.db.query<{ code: string; nama: string; id: string; program_id: number }>(`SELECT p.code, l.nama, l.id, l.program_id FROM levels l JOIN programs p ON p.id = l.program_id WHERE l.status = 'approved' ORDER BY p.id, l.urutan`);
    for (const l of aktif) lv[l.nama] = l;
    for (const [kode, daftar] of Object.entries(STANDAR)) expect(aktif.filter((x) => x.code === kode && !['Placement Test', 'Private'].includes(x.nama)).map((x) => x.nama)).toEqual(daftar.map((x) => x.nama));
    expect(aktif.find((x) => x.nama === 'Private')!.code).toBe('inggris'); // bukan dari dokumen, jadi tidak dihapus
    expect(namaLama.find((x) => x.id === lv['SMP 9']!.id)!.nama).toBe('SMP Kelas 3');
  });
  it('harga paket sama dengan dokumen, registrasi 95.000, dan buku per judul tanpa harga', async () => {
    const harga = async (nama: string) => Object.fromEntries((await ctx.db.query<{ tipe: string; harga: number }>('SELECT tipe, harga::float8 AS harga FROM tarif WHERE level_id = $1', [lv[nama]!.id])).map((x) => [x.tipe, x.harga]));
    expect(await harga('Kinder')).toEqual({ bulanan: 185000, paket23: 180000, paket4plus: 175000, ujian: 85000 });
    expect(await harga('SMA 12')).toEqual({ bulanan: 310000, paket23: 300000, paket4plus: 290000, ujian: 55000 });
    const opsi = (await request(ctx.app).get(`/api/public/biaya?picks=${lv.Kinder!.program_id}:${lv.Kinder!.id}`)).body.items[0].opsi;
    expect(opsi.map((o: any) => [o.bulan, o.harga])).toEqual([[1, 185000], [2, 360000], [3, 540000], [4, 700000], [5, 875000], [6, 1050000]]);
    expect((await request(ctx.app).get(`/api/public/biaya?picks=${lv.Private!.program_id}:${lv.Private!.id}`)).body.items[0]).toMatchObject({ privat: 1200000, opsi: [], coding_gratis: null });
    // pertemuan Coding gratis disebut hanya untuk 14 level yang mendapatkannya
    const info = (await request(ctx.app).get('/api/public/info')).body;
    expect(info.coding_gratis).toEqual({ level: 'Coding Level 1', pertemuan: 5 });
    expect(info.levels.filter((x: any) => x.dapat_coding)).toHaveLength(14);
    expect((await request(ctx.app).get(`/api/public/biaya?picks=${lv.Kinder!.program_id}:${lv.Kinder!.id}`)).body.items[0]).toMatchObject({ privat: null, coding_gratis: info.coding_gratis });
    expect(await harga('Kelas UTBK')).toEqual({ bulanan: 410000 });
    expect(await harga('Coding Level 2')).toEqual({ bulanan: 135000, ujian: 65000 });
    expect((await request(ctx.app).get('/api/public/info')).body.biaya_registrasi).toBe(95000);
    for (const l of Object.values(STANDAR).flat()) {
      const b = await ctx.db.query<{ judul: string; harga_jual: null }>(`SELECT judul, harga_jual FROM buku WHERE level_id = $1 AND status = 'approved'`, [lv[l.nama]!.id]);
      expect(b.map((x) => x.judul).sort(), l.nama).toEqual([...(l.buku ?? [])].sort());
      expect(b.every((x) => x.harga_jual === null)).toBe(true);
    }
  });
  it('buku tanpa harga tidak bisa dipilih atau ditagih, dan bisa ditagih setelah harganya diisi', async () => {
    const l = lv['Beginner Writing']!;
    const biaya = async () => (await request(ctx.app).get(`/api/public/biaya?picks=${l.program_id}:${l.id}`).expect(200)).body.items[0];
    expect(await biaya()).toMatchObject({ buku: [], buku_tanpa_harga: ['Stream 1'] });
    const [b] = await ctx.db.query<{ id: string }>(`SELECT id FROM buku WHERE judul = 'Stream 1' AND status = 'approved'`);
    const [s] = await ctx.db.query<{ id: string }>(`SELECT id FROM siswa WHERE status = 'active' LIMIT 1`);
    const ubah = async (isi: object) => {
      await api('patch', `/api/master/buku/${b!.id}`, isi).expect(202);
      const [r] = await ctx.db.query<{ id: string }>(`SELECT id FROM approval_requests WHERE entity_id = $1 AND status = 'pending'`, [b!.id]);
      await api('post', `/api/approvals/${r!.id}/decide`, { decision: 'approve' }, 'sa').expect(204);
    };
    await ctx.db.query('UPDATE buku SET stok = 5 WHERE id = $1', [b!.id]);
    const jual = () => api('post', '/api/keuangan/tagihan', { jenis: 'buku', siswa_id: s!.id, items: [{ buku_id: b!.id, qty: 1 }] }, 'front');
    const tolak = await jual();
    expect(tolak.status).toBe(409);
    expect(tolak.body.error.message).toContain('belum diisi');
    await ubah({ harga_jual: 115000 });
    expect(await biaya()).toMatchObject({ buku: [{ harga: 115000 }], buku_tanpa_harga: [] });
    await jual().expect(201);
    await api('patch', `/api/master/buku/${b!.id}`, { harga_jual: null }).expect(400);
  });
  it('hanya bisa sekali, supaya perubahan sesudahnya tidak tertimpa', async () => {
    expect(await ctx.db.transaction((tx) => isiStandar(tx))).toBeNull();
  });
});

describe('Coding gratis 5 pertemuan', () => {
  let eid: string, sid: string;
  const biaya = async (...nama: string[]) => (await request(ctx.app).get(`/api/public/biaya?picks=${nama.map((n) => `${lv[n]!.program_id}:${lv[n]!.id}`).join(',')}`).expect(200)).body.items;
  it('ringkasan biaya: gratis hanya bersama level yang mendapatkannya, bukunya tidak ikut gratis', async () => {
    const [, coding] = await biaya('SD 1', 'Coding Level 1');
    expect(coding).toMatchObject({ pertemuan_gratis: 5, course_fee: 0, opsi: [{ tipe: 'bulanan', bulan: 1, harga: 0 }] });
    expect((await biaya('Coding Level 1'))[0]).toMatchObject({ pertemuan_gratis: null, course_fee: 135000 });
    expect((await biaya('Basic One', 'Coding Level 1'))[1].course_fee).toBe(135000);
    expect((await biaya('Kinder', 'Coding Level 2'))[1].course_fee).toBe(135000);
  });
  it('pendaftaran: Coding tidak ditagih sampai lanjut berbayar', async () => {
    const pick = (n: string) => ({ program_id: lv[n]!.program_id, level_id: lv[n]!.id });
    const d = await api('post', '/api/registrasi', { nama: 'Anak Gratis', kelas_sekolah: 'Lainnya', tgl_lahir: '2016-05-05', jenis_kelamin: 'L', alamat: 'Jl. A 1', hp: null, email: 'anak@s.id', sekolah: 'SD', wali_nama: 'Wali Anak', wali_hp: '081234567890', wali_hubungan: 'Orang tua', metode: 'tunai', setuju: true, programs: [{ ...pick('SD 1'), tipe: 'paket3' }, pick('Coding Level 1')] }).expect(201);
    const j = [lv['SD 1']!, lv['Coding Level 1']!].map((x) => ({ program_id: x.program_id, jadwal_ids: [] }));
    await api('post', `/api/registrasi/${d.body.id}/decide`, { decision: 'approve', waive: true, dibayar: 0, jadwal: j, periode: kini }, 'sa').expect(204);
    sid = (await ctx.db.query<{ id: string }>(`SELECT id FROM siswa WHERE email = 'anak@s.id'`))[0]!.id;
    const cf = await ctx.db.query<{ jumlah: number; periode_bulan: number }>(`SELECT jumlah::float8 AS jumlah, periode_bulan FROM tagihan WHERE siswa_id = $1 AND jenis = 'course_fee'`, [sid]);
    expect(cf).toEqual([{ jumlah: 248000 * 3, periode_bulan: 3 }]);
    eid = (await ctx.db.query<{ id: string }>('SELECT id FROM enrollment WHERE siswa_id = $1 AND program_id = $2', [sid, lv['Coding Level 1']!.program_id]))[0]!.id;
    await api('post', '/api/keuangan/tagihan/generate', { periode: kini });
    expect(await ctx.db.query(`SELECT 1 FROM tagihan WHERE enrollment_id = $1`, [eid])).toEqual([]);
    await api('post', '/api/keuangan/tagihan', { jenis: 'course_fee', siswa_id: sid, enrollment_id: eid, tipe: 'bulanan', periode: kini }).expect(409);
  });
  it('setelah 5 pertemuan berlangsung masuk daftar pekerjaan, lalu bisa dilanjutkan berbayar sekali', async () => {
    const [g] = await ctx.db.query<{ id: string }>(`SELECT id FROM jadwal WHERE program_id = $1 LIMIT 1`, [lv['Coding Level 1']!.program_id]);
    const antrean = async () => (await api('get', '/api/dashboard/antrean', undefined, 'front').expect(200)).body.gratis_habis;
    // dihitung dari keterdaftaran: satu kelas seminggu, tanpa absensi sama sekali
    await ctx.db.query(`UPDATE jadwal SET hari = extract(isodow FROM now() AT TIME ZONE 'Asia/Jakarta'), jam_mulai = '00:00', jam_selesai = '00:01', tanggal_mulai = '2020-01-01', tanggal_selesai = '2099-12-31' WHERE id = $1`, [g!.id]);
    const sejak = (hari: number) => ctx.db.query(`UPDATE enrollment SET mulai = (now() AT TIME ZONE 'Asia/Jakarta')::date - $2::int WHERE id = $1`, [eid, hari]);
    await sejak(21);
    expect(await antrean()).toBe(0);
    await sejak(28);
    expect(await antrean()).toBe(1);
    expect((await api('get', '/api/siswa?status=gratis_habis')).body.items.map((x: any) => x.id)).toEqual([sid]);
    const b = (await api('get', `/api/keuangan/siswa/${sid}/biaya`)).body.items.find((x: any) => x.id === eid);
    expect(b).toMatchObject({ masa_gratis: true, pertemuan_gratis: 5, hadir: 5, bayar_per_bulan: 0 });
    await api('post', `/api/keuangan/enrollment/${eid}/berbayar`, { periode: kini }, 'front').expect(201);
    expect((await ctx.db.query<{ j: number }>(`SELECT jumlah::float8 AS j FROM tagihan WHERE enrollment_id = $1`, [eid]))[0]!.j).toBe(135000);
    await api('post', `/api/keuangan/enrollment/${eid}/berbayar`, { periode: kini }, 'front').expect(409);
    expect(await antrean()).toBe(0);
  });
  it('siswa lama mendapat jatah saat menambah Coding, dan hanya sekali', async () => {
    const [s] = await ctx.db.query<{ id: string }>(`SELECT s.id FROM siswa s JOIN enrollment e ON e.siswa_id = s.id AND e.status = 'active' WHERE e.level_id = $1 AND NOT EXISTS (SELECT 1 FROM enrollment c WHERE c.siswa_id = s.id AND c.program_id = $2) LIMIT 1`, [lv['Kinder']!.id, lv['Coding Level 1']!.program_id]);
    const tambah = () => api('post', `/api/siswa/${s!.id}/enrollments`, { program_id: lv['Coding Level 1']!.program_id, level_id: lv['Coding Level 1']!.id }).expect(201);
    const a = await tambah();
    expect(a.body.pertemuan_gratis).toBe(5);
    await api('patch', `/api/siswa/enrollments/${a.body.id}`, { status: 'berhenti' }).expect(204);
    expect((await tambah()).body.pertemuan_gratis).toBeNull();
  });
  it('naik level mengakhiri jatah gratis dan menagih level barunya', async () => {
    const [e] = await ctx.db.query<{ id: string; siswa_id: string }>(`INSERT INTO enrollment (siswa_id, program_id, level_id, pertemuan_gratis) SELECT s.id, $1, $2, 5 FROM siswa s WHERE s.status = 'active' AND NOT EXISTS (SELECT 1 FROM enrollment c WHERE c.siswa_id = s.id AND c.program_id = $1) LIMIT 1 RETURNING id, siswa_id`, [lv['Coding Level 1']!.program_id, lv['Coding Level 1']!.id]);
    await api('post', `/api/keuangan/enrollment/${e!.id}/level`, { level_id: lv['Coding Level 3']!.id }).expect(200);
    expect((await ctx.db.query<{ j: number }>(`SELECT jumlah::float8 AS j FROM tagihan WHERE enrollment_id = $1`, [e!.id])).map((x) => x.j)).toEqual([145000]);
  });
  it('try out Coding bisa dibuat', async () => {
    await api('post', '/api/akademik/ujian', { nama: 'Try Out Coding 2', jenis: 'tryout', program_id: lv['Coding Level 2']!.program_id, level_id: lv['Coding Level 2']!.id, tanggal: `${kini}-28`, jam_mulai: '09:00', jam_selesai: '10:00', biaya: 65000 }).expect(201);
  });
});
