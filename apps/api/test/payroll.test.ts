import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '@ecc/shared';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app']; let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {}, uid: Record<string, string> = {}, guru: Record<string, string> = {}, pg: Record<string, string> = {}, jadwal: Record<string, string> = {}, siswa: string[] = [];
let prog = 0, level = '';
const api = (m: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, who: string, body?: object) => { const r = (request(app) as any)[m](url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const wib = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const bulan = (n: number) => { const [y, m] = wib().split('-').map(Number) as [number, number]; return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
/** Hari Senin ke-n di bulan itu, supaya jadwalnya selalu jatuh pada hari yang benar. */
const senin = (b: string, n: number) => { const d = new Date(`${b}-01T00:00:00Z`); while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1); d.setUTCDate(d.getUTCDate() + 7 * (n - 1)); return d.toISOString().slice(0, 10); };
const geser = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const M = bulan(-2), N = bulan(-1); // dua bulan yang sudah berakhir
const isiAbsensi = (j: string, tanggal: string) => db.query(`INSERT INTO absensi (jadwal_id, siswa_id, tanggal, status) VALUES ($1,$2,$3,'hadir')`, [jadwal[j], siswa[0], tanggal]);
const one = async <T = any>(sql: string, args: unknown[] = []) => (await db.query<T>(sql, args))[0]!;
const idPayroll = async (b: string) => (await one(`SELECT id FROM payroll WHERE bulan = $1`, [`${b}-01`])).id as string;
const lihat = async (b: string, who = 'hr') => (await api('get', `/api/payroll/${await idPayroll(b)}`, who).expect(200)).body;
const slipOf = async (b: string, k: string) => { const s = (await lihat(b)).slip.find((x: any) => x.pegawai_id === pg[k]); return s && (await api('get', `/api/payroll/slip/${s.id}`, 'hr').expect(200)).body; };
const tarif = (k: string, jenis: string, nominal: number, berlaku = M, program_id: number | null = null) => api('post', `/api/payroll/pegawai/${pg[k]}/tarif`, 'hr', { jenis, nominal, berlaku, program_id });
const ajukan = async (b: string) => { const p = await lihat(b); return api('post', `/api/payroll/${p.id}/ajukan`, 'hr', { total: p.total }); };
const putus = async (b: string, who: string, body: object = { decision: 'approve' }) => api('post', `/api/payroll/${await idPayroll(b)}/putus`, who, body);
const antrean = async (who: string) => (await api('get', '/api/dashboard/antrean', who).expect(200)).body;

beforeAll(async () => {
  ({ app, db } = await setup());
  const akun: Record<string, Role[]> = { sa: ['SA'], admin: ['Admin'], hr: ['HRKeuangan'], principal: ['Principal'], koor: ['KoorProgram'], koorLain: ['KoorProgram'], budi: ['Guru'], ani: ['Guru'], tina: ['Guru'], staff: ['Staff'], front: ['FrontOffice'] };
  for (const [k, roles] of Object.entries(akun)) { uid[k] = await addUser(db, { email: `${k}@x.id`, roles, name: k }); t[k] = (await loginAs(app, `${k}@x.id`)).token; }
  prog = (await one(`SELECT id FROM programs WHERE code = 'inggris'`)).id;
  const bimbel = (await one(`SELECT id FROM programs WHERE code = 'bimbel'`)).id;
  await db.query('INSERT INTO user_program (user_id, program_id) VALUES ($1,$2),($3,$4)', [uid.koor, prog, uid.koorLain, bimbel]);
  t.koor = (await loginAs(app, 'koor@x.id')).token; t.koorLain = (await loginAs(app, 'koorLain@x.id')).token;
  level = (await one(`SELECT id FROM levels WHERE program_id = $1 AND nama = 'Beginner'`, [prog])).id;
  const level2 = (await one(`SELECT id FROM levels WHERE program_id = $1 AND nama = 'Elementary'`, [prog])).id;
  for (const k of ['budi', 'ani', 'tina']) guru[k] = (await one(`INSERT INTO guru (nama, email, user_id, status) VALUES ($1,$2,$3,'approved') RETURNING id`, [k, `${k}@x.id`, uid[k]])).id;
  const ruang = async (kode: string) => (await one(`INSERT INTO ruang (kode, nama, kapasitas) VALUES ($1,$1,10) RETURNING id`, [kode])).id;
  for (const [k, g, lv, a, b] of [['A', 'budi', level, '09:00', '10:30'], ['B', 'ani', level2, '09:00', '10:00'], ['C', 'ani', level, '13:00', '14:30']] as const)
    jadwal[k] = (await one(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,1,$5,$6,$7::date,$7::date + 720,'approved') RETURNING id`, [prog, lv, guru[g], await ruang(`R-${k}`), a, b, `${bulan(-4)}-01`])).id;
  for (let i = 0; i < 4; i++) {
    siswa.push((await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, status) VALUES ($1,$2,'2005-01-01',$1 || '@x.id','active') RETURNING id`, [`S${i}`, `Siswa ${'abcd'[i]}`])).id);
    await db.query(`INSERT INTO enrollment (siswa_id, program_id, level_id, mulai) VALUES ($1,$2,$3,$4)`, [siswa[i], prog, i < 3 ? level : level2, `${bulan(-4)}-01`]);
  }
});

describe('hak akses', () => {
  it('Admin, guru, dan peran lain tidak bisa membuka satu pun bagian Payroll', async () => {
    for (const who of ['admin', 'budi', 'staff', 'front', 'koor']) {
      for (const url of ['/api/payroll', '/api/payroll/pegawai', '/api/payroll/pegawai/calon', '/api/payroll/pengaturan', `/api/payroll/${uid.sa}`, `/api/payroll/slip/${uid.sa}`, `/api/payroll/pegawai/${uid.sa}`]) await api('get', url, who).expect(403);
      await api('post', '/api/payroll', who, { bulan: M }).expect(403);
      await api('post', `/api/payroll/${uid.sa}/putus`, who, { decision: 'approve' }).expect(403);
      await api('post', `/api/payroll/pegawai/${uid.sa}/buka-slip`, who).expect(403);
    }
  });
  it('Principal hanya melihat dan memutuskan, tidak menyiapkan', async () => {
    await api('get', '/api/payroll/pegawai', 'principal').expect(200);
    await api('post', '/api/payroll/pegawai', 'principal', { user_id: uid.budi, mulai: '2020-01-01' }).expect(403);
    await api('put', '/api/payroll/pengaturan', 'principal', {}).expect(403);
  });
});

describe('data gaji', () => {
  it('ditambah HR; NIK dan rekening diperiksa; satu akun satu data', async () => {
    await api('post', '/api/payroll/pegawai', 'hr', { user_id: uid.budi, mulai: '2020-01-01', nik: '123' }).expect(400);
    for (const k of ['budi', 'ani', 'staff', 'principal', 'hr', 'koor']) pg[k] = (await api('post', '/api/payroll/pegawai', 'hr', { user_id: uid[k], mulai: '2020-01-01', nik: '3174 0000 0000 0001', bank: 'BCA', no_rekening: '123-456-7890' }).expect(201)).body.id;
    expect(await one('SELECT nik, no_rekening, guru_id FROM payroll_pegawai WHERE id = $1', [pg.budi])).toEqual({ nik: '3174000000000001', no_rekening: '1234567890', guru_id: guru.budi });
    await api('post', '/api/payroll/pegawai', 'hr', { user_id: uid.budi, mulai: '2020-01-01' }).expect(400);
    await tarif('budi', 'honor_jam', 50_000).expect(204);
    await tarif('ani', 'gaji_pokok', 2_000_000).expect(204); await tarif('ani', 'jatah_jam', 2).expect(204);
    await tarif('ani', 'honor_jam', 40_000).expect(204); await tarif('ani', 'honor_jam', 60_000, M, prog).expect(204);
    await tarif('staff', 'gaji_pokok', 3_000_000).expect(204); await tarif('principal', 'gaji_pokok', 8_000_000).expect(204); await tarif('hr', 'gaji_pokok', 4_000_000).expect(204);
  });
});

describe('daftar data gaji', () => {
  it('memuat semua akun portal yang aktif, dan mengingatkan bila akun nonaktif belum punya tanggal berhenti', async () => {
    const daftar = async (q = '') => (await api('get', `/api/payroll/pegawai?pageSize=100${q}`, 'hr').expect(200)).body;
    const semua = await daftar(), belum = await daftar('&isi=belum');
    expect(semua.total).toBe(11);
    expect(semua.items.find((x: any) => x.nama === 'tina')).toMatchObject({ id: null, user_id: uid.tina, mulai: null, perlu_berhenti: false });
    expect(semua.items.find((x: any) => x.nama === 'budi')).toMatchObject({ id: pg.budi, perlu_berhenti: false });
    expect(belum.items.map((x: any) => x.nama).sort()).toEqual(['admin', 'front', 'koorLain', 'sa', 'tina']);
    expect(belum.total).toBe(semua.belum_ada_data);
    expect((await daftar('&q=bud&isi=belum')).total).toBe(0);
    await db.query(`UPDATE users SET status = 'inactive' WHERE id = $1`, [uid.koor]);
    expect((await antrean('hr')).berhenti_kosong).toBe(1); expect((await antrean('principal')).berhenti_kosong).toBe(0);
    expect((await daftar()).items.find((x: any) => x.id === pg.koor)).toMatchObject({ perlu_berhenti: true });
    await db.query(`UPDATE users SET status = 'active' WHERE id = $1`, [uid.koor]);
    expect((await antrean('hr')).berhenti_kosong).toBe(0);
  });
});

describe('hitungan bulan pertama', () => {
  it('honor dari absensi: pengganti memakai tarifnya sendiri, libur dan ditiadakan tidak dibayar, jatah jam termasuk gaji pokok', async () => {
    await isiAbsensi('A', geser(senin(M, 1), -7 * 5)); // sebelum payroll pertama: tidak dianggap terutang
    for (const n of [1, 2]) await isiAbsensi('A', senin(M, n));
    await db.query(`INSERT INTO pertemuan (jadwal_id, tanggal, guru_pengganti_id, alasan) VALUES ($1,$2,$3,'sakit')`, [jadwal.A, senin(M, 3), guru.ani]);
    await isiAbsensi('A', senin(M, 3));
    await db.query(`INSERT INTO pertemuan (jadwal_id, tanggal, guru_pengganti_id, alasan) VALUES ($1,$2,NULL,'banjir')`, [jadwal.C, senin(M, 1)]);
    for (const n of [2, 3]) await isiAbsensi('C', senin(M, n));
    await db.query(`INSERT INTO kegiatan (judul, jenis, tanggal_mulai, tanggal_selesai) VALUES ('Libur','libur',$1,$1)`, [senin(M, 4)]);
    await isiAbsensi('A', senin(M, 4));
    // jadwal pindah tangan sesudah absensinya diisi: honor pertemuan lama tetap milik guru yang mengajar
    await db.query('UPDATE jadwal SET guru_id = $2, jam_selesai = $3 WHERE id = $1', [jadwal.A, guru.tina, '11:30']);

    await api('post', '/api/payroll', 'hr', { bulan: bulan(1) }).expect(400);
    await api('post', '/api/payroll', 'hr', { bulan: M }).expect(201);
    await api('post', '/api/payroll', 'hr', { bulan: M }).expect(409);
    await api('post', '/api/payroll', 'hr', { bulan: N }).expect(409); // yang sebelumnya belum selesai
    const budi = await slipOf(M, 'budi');
    expect(budi.baris).toMatchObject([{ jenis: 'honor', jumlah: 150_000, hitungan: '2 pertemuan × 1,5 jam × Rp 50.000' }]);
    // ani: 3 pertemuan 1,5 jam (satu sebagai pengganti); 2 jam pertama termasuk gaji pokok, sisanya 2,5 jam memakai tarif khusus programnya
    const ani = await slipOf(M, 'ani');
    expect(ani.tambah).toBe(2_000_000 + 2.5 * 60_000);
    expect(ani.jam.reduce((n: number, x: any) => n + x.menit_jatah, 0)).toBe(120);
    expect(ani.baris.map((x: any) => x.keterangan).join()).toContain('Honor sebagai pengganti');
  });
  it('yang belum beres ditampilkan ke HR, dan guru diingatkan', async () => {
    const p = await lihat(M);
    expect(p.peringatan.belum_absensi.some((x: any) => x.guru === 'ani')).toBe(true);
    expect(p.peringatan.guru_tanpa_data).toEqual([]);
    const kini = (await api('get', '/api/payroll/saya', 'ani').expect(200)).body;
    expect(kini.items).toEqual([]);
    expect(kini.belum_absensi.length).toBeGreaterThan(0);
    expect((await antrean('hr')).payroll_siapkan).toBe(1);
  });
  it('tambahan dan potongan: keterangan wajib, potongan paling banyak 50%', async () => {
    const s = await slipOf(M, 'budi'), url = `/api/payroll/slip/${s.id}/baris`;
    await api('post', url, 'hr', { jenis: 'bonus', jumlah: 50_000, keterangan: '' }).expect(400);
    await api('post', url, 'hr', { jenis: 'bonus', jumlah: 50_000, keterangan: 'Rajin' }).expect(201);
    await api('post', url, 'hr', { jenis: 'koreksi', jumlah: 1000, keterangan: 'Lupa' }).expect(400);
    await api('post', url, 'hr', { jenis: 'potongan', jumlah: 100_001, keterangan: 'Seragam' }).expect(400);
    await api('post', url, 'hr', { jenis: 'potongan', jumlah: 40_000, keterangan: 'Seragam' }).expect(201);
    await api('post', url, 'principal', { jenis: 'bonus', jumlah: 50_000, keterangan: 'Rajin' }).expect(403);
    expect(await slipOf(M, 'budi')).toMatchObject({ tambah: 200_000, kurang: 40_000, bersih: 160_000 });
    const auto = (await slipOf(M, 'budi')).baris.find((x: any) => x.otomatis);
    await api('delete', `${url}/${auto.id}`, 'hr').expect(409);
  });
  it('kasbon dicicil dan perlu kesepakatan tertulis; BPJS memakai persentase dan batas upah', async () => {
    const isi = { jumlah: 250_000, cicilan: 100_000, mulai: M, keterangan: 'Servis motor' };
    await api('post', `/api/payroll/pegawai/${pg.staff}/pinjaman`, 'hr', isi).expect(400);
    await api('post', `/api/payroll/pegawai/${pg.staff}/pinjaman`, 'hr', { ...isi, perjanjian: true }).expect(201);
    await api('put', `/api/payroll/pegawai/${pg.staff}`, 'hr', { mulai: '2020-01-01', bpjs_kesehatan: true, bpjs_jp: true, bpjs_dasar: 20_000_000 }).expect(204);
    const s = await slipOf(M, 'staff');
    expect(s.baris).toMatchObject([
      { jenis: 'gaji_pokok', jumlah: 3_000_000 }, { arah: 'kurang', keterangan: 'BPJS Kesehatan', jumlah: 120_000 }, { arah: 'kurang', keterangan: 'BPJS Jaminan Pensiun', jumlah: 110_863 },
      { arah: 'perusahaan', jumlah: 480_000 }, { arah: 'perusahaan', jumlah: 221_726 }, { jenis: 'cicilan', hitungan: 'Cicilan 1 dari 3, sisa Rp 150.000', jumlah: 100_000 },
    ]);
    // yang keluar = diterima pegawai + iuran kedua pihak; cicilan tetap di ECC. Baris tulisan HR di slip lain tidak hilang karena hitung ulang
    const p = await lihat(M);
    expect(p.total).toBe(p.slip.reduce((n: number, x: any) => n + x.bersih + x.perusahaan, 0) + 120_000 + 110_863);
    expect((await slipOf(M, 'budi')).kurang).toBe(40_000);
  });
});

describe('persetujuan dan terbitnya slip', () => {
  it('diajukan sesuai angka yang dilihat HR; absensi baru di antaranya membuat HR memeriksa lagi', async () => {
    const id = await idPayroll(M), lama = (await lihat(M)).total;
    await db.query('UPDATE jadwal SET guru_id = $2, jam_selesai = $3 WHERE id = $1', [jadwal.A, guru.budi, '10:30']);
    await isiAbsensi('C', senin(M, 4)); // hari libur, tetap tidak dibayar
    await db.query('DELETE FROM kegiatan'); // liburnya dibatalkan
    await api('post', `/api/payroll/${id}/ajukan`, 'hr', { total: lama }).expect(409);
    expect((await lihat(M)).total).toBeGreaterThan(lama);
    expect((await ajukan(M)).status).toBe(204);
    expect((await lihat(M)).status).toBe('diajukan');
    const s = (await lihat(M)).slip[0].id;
    await api('post', `/api/payroll/slip/${s}/baris`, 'hr', { jenis: 'bonus', jumlah: 1000, keterangan: 'Telat' }).expect(409);
  });
  it('HR tidak bisa menyetujui; Principal mengembalikan dengan catatan', async () => {
    expect((await putus(M, 'hr')).status).toBe(403);
    expect((await antrean('principal')).payroll).toBe(1);
    expect((await putus(M, 'principal', { decision: 'reject' })).status).toBe(400);
    expect((await putus(M, 'principal', { decision: 'reject', reason: 'Bonus budi terlalu kecil' })).status).toBe(204);
    expect(await lihat(M)).toMatchObject({ status: 'disiapkan', catatan: 'Bonus budi terlalu kecil' });
    await ajukan(M);
  });
  it('gaji Principal hanya disetujui SA; slip belum terbit sebelum semuanya disetujui', async () => {
    expect((await putus(M, 'principal')).status).toBe(204);
    expect(await lihat(M)).toMatchObject({ status: 'diajukan', tunggu_sa: true });
    expect((await putus(M, 'principal')).status).toBe(403);
    expect((await antrean('principal')).payroll).toBe(0);
    expect((await antrean('budi')).slip).toBe(0);
    await db.query('UPDATE users SET slip_dibuka_at = now() WHERE id = $1', [uid.budi]);
    const s = await slipOf(M, 'budi');
    await api('get', `/api/payroll/saya/${s.id}`, 'budi').expect(404);
    await db.query('UPDATE users SET slip_dibuka_at = NULL WHERE id = $1', [uid.budi]);
    expect((await putus(M, 'sa')).status).toBe(204);
    expect((await lihat(M)).status).toBe('disetujui');
  });
  it('totalnya masuk Pengeluaran sekali, sudah disetujui, tanpa nama; Admin hanya melihat total itu', async () => {
    const total = (await lihat(M)).total;
    const r = (await api('get', '/api/pengeluaran?kategori=gaji', 'admin').expect(200)).body;
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ jumlah: total, status: 'approved', penerima: null, sumber: 'rekening', boleh_batal: false });
    expect(JSON.stringify(r.items[0])).not.toMatch(/budi|ani|staff/);
    await api('post', `/api/pengeluaran/${r.items[0].id}/cancel`, 'sa', { alasan: 'coba' }).expect(409);
    await api('post', '/api/pengeluaran', 'hr', { kategori: 'gaji', jumlah: 1000, sumber: 'rekening', periode: M }).expect(400);
    await api('post', `/api/pengeluaran/${r.items[0].id}/bayar`, 'hr', { jumlah: total }).expect(201);
    expect((await lihat(M)).status_bayar).toBe('paid');
  });
  it('slip terbit tidak bisa diubah, juga langsung di database', async () => {
    const id = await idPayroll(M), s = await slipOf(M, 'budi');
    await api('post', `/api/payroll/slip/${s.id}/baris`, 'sa', { jenis: 'bonus', jumlah: 1000, keterangan: 'Telat' }).expect(409);
    await api('post', `/api/payroll/${id}/hitung`, 'hr').expect(409);
    await api('delete', `/api/payroll/${id}`, 'sa').expect(409);
    await expect(db.query('UPDATE payroll_baris SET jumlah = 1 WHERE slip_id = $1', [s.id])).rejects.toThrow('terbit');
    await tarif('budi', 'honor_jam', 75_000, M).expect(400); // bulan lama tidak bisa diganti
    await tarif('budi', 'honor_jam', 75_000, N).expect(204);
  });
});

describe('kunci slip dan jejaknya', () => {
  const saya = async (who: string) => (await api('get', '/api/payroll/saya', who).expect(200)).body;
  it('terkunci sampai HR memastikan orangnya; hanya slip sendiri yang terbuka', async () => {
    expect((await antrean('budi')).slip).toBe(1);
    expect(await saya('budi')).toMatchObject({ terkunci: true, items: [], ada: true });
    const s = await slipOf(M, 'budi'), ani = await slipOf(M, 'ani');
    await api('get', `/api/payroll/saya/${s.id}`, 'budi').expect(403);
    await api('post', `/api/payroll/pegawai/${pg.budi}/buka-slip`, 'hr').expect(204);
    expect((await saya('budi')).items).toHaveLength(1);
    const r = (await api('get', `/api/payroll/saya/${s.id}`, 'budi').expect(200)).body;
    expect(r.bersih).toBe(s.bersih);
    await api('get', `/api/payroll/saya/${ani.id}`, 'budi').expect(404);
    expect((await antrean('budi')).slip).toBe(0);
  });
  it('password diganti Admin, atau lewat tautan reset, mengunci slip lagi; password yang diganti sendiri tidak', async () => {
    const terkunci = async () => (await saya('budi')).terkunci;
    const baru = (await api('post', '/api/auth/password', 'budi', { current: PASSWORD, next: 'MilikSaya12345' }).expect(200)).body;
    t.budi = baru.accessToken ?? (await loginAs(app, 'budi@x.id', 'MilikSaya12345')).token;
    expect(await terkunci()).toBe(false);
    const { token } = (await api('post', `/api/access/users/${uid.budi}/reset-link`, 'admin')).body;
    expect(token).toBeTruthy();
    expect(await terkunci()).toBe(false); // tautannya saja belum mengubah apa pun
    await request(app).post('/api/auth/reset').send({ token, password: 'DariAdmin12345' }).expect(200);
    t.budi = (await loginAs(app, 'budi@x.id', 'DariAdmin12345')).token;
    expect(await terkunci()).toBe(true);
    await api('post', `/api/payroll/pegawai/${pg.budi}/buka-slip`, 'hr').expect(204);
    await api('patch', `/api/access/users/${uid.budi}`, 'admin', { password: 'Sementara12345' }).expect(204);
    expect((await one('SELECT slip_dibuka_at FROM users WHERE id = $1', [uid.budi])).slip_dibuka_at).toBeNull();
    // password sementaranya masih diketahui Admin, jadi belum boleh dibuka
    await api('post', `/api/payroll/pegawai/${pg.budi}/buka-slip`, 'hr').expect(409);
    t.budi = (await loginAs(app, 'budi@x.id', 'Sementara12345')).token;
    await api('post', '/api/auth/password', 'budi', { current: 'Sementara12345', next: 'MilikSaya12345' }).expect(200);
    t.budi = (await loginAs(app, 'budi@x.id', 'MilikSaya12345')).token;
    await api('post', `/api/payroll/pegawai/${pg.budi}/buka-slip`, 'hr').expect(204);
  });
  it('membuka slip orang lain tercatat, tanpa nominal, dan hanya terlihat Principal dan SA', async () => {
    const log = (await api('get', '/api/audit?q=slip_lihat&pageSize=50', 'principal').expect(200)).body.items;
    expect(log.length).toBeGreaterThan(0);
    for (const who of ['admin']) expect((await api('get', '/api/audit?q=payroll&pageSize=50', who).expect(200)).body.items).toEqual([]);
    const semua = await db.query<{ meta: object }>(`SELECT meta FROM audit_logs WHERE entity = 'payroll'`);
    expect(JSON.stringify(semua)).not.toMatch(/"(jumlah|nominal|total|bersih)"/);
  });
});

describe('petugas ujian dan insentif', () => {
  let ujian = '', petugas: any[] = [];
  const muat = async (who = 'koor') => { petugas = (await api('get', `/api/akademik/ujian/${ujian}/petugas`, who).expect(200)).body.items; return petugas; };
  const tunjuk = (who: string, orang: string, tugas: string, naskah?: number) => api('post', `/api/akademik/ujian/${ujian}/petugas`, who, { user_id: uid[orang], tugas, naskah });
  const punya = (orang: string, tugas: string) => petugas.find((x) => x.user_id === uid[orang] && x.tugas === tugas);

  it('ditunjuk Koordinator Program di programnya; yang mengajar kelas lain atau cuti ditolak', async () => {
    ujian = (await one(`INSERT INTO ujian (nama, jenis, program_id, level_id, tanggal, jam_mulai, jam_selesai) VALUES ('Ujian Beginner','ujian',$1,$2,$3,'09:00','10:30') RETURNING id`, [prog, level, senin(N, 1)])).id;
    for (const s of siswa.slice(0, 3)) await db.query('INSERT INTO ujian_peserta (ujian_id, siswa_id) VALUES ($1,$2)', [ujian, s]);
    await tunjuk('koorLain', 'staff', 'pengawas').expect(404);
    await tunjuk('budi', 'staff', 'pengawas').expect(403);
    await tunjuk('koor', 'ani', 'pengawas').expect(409); // ani mengajar kelas B (Elementary) pada jam itu
    await db.query(`INSERT INTO cuti_pegawai (user_id, tanggal_mulai, tanggal_selesai, alasan, status) VALUES ($1,$2,$2,'sakit','approved')`, [uid.front, senin(N, 1)]);
    await tunjuk('koor', 'front', 'pengawas').expect(409);
    await tunjuk('koor', 'hr', 'pengawas').expect(400); // tidak bisa membuka menu Ujian
    await tunjuk('koor', 'budi', 'pengawas').expect(201); // kelasnya sendiri yang diujikan
    await tunjuk('koor', 'staff', 'pengawas').expect(201);
    await tunjuk('koor', 'staff', 'pengawas').expect(409);
    await tunjuk('koor', 'koor', 'soal', 2).expect(201);
    await tunjuk('koor', 'ani', 'soal').expect(201);
    await tunjuk('koor', 'tina', 'penguji').expect(201);
    const pilihan = (await api('get', `/api/akademik/ujian/${ujian}/petugas/pilihan`, 'koor').expect(200)).body.items;
    expect(pilihan.find((x: any) => x.id === uid.ani).bentrok).toContain('mengajar Elementary');
    expect((await api('get', `/api/akademik/ujian/${ujian}/petugas`, 'koor')).text).not.toMatch(/insentif|nominal|jumlah/);
  });
  it('jam ujian tidak bisa dipindah ke waktu petugasnya mengajar; petugas tidak bisa jadi pengganti pada jam itu', async () => {
    const besok = geser(senin(N, 1), 1);
    await db.query(`INSERT INTO cuti_pegawai (user_id, tanggal_mulai, tanggal_selesai, alasan, status) VALUES ($1,$2,$2,'keluarga','approved')`, [uid.staff, besok]);
    const r = await api('patch', `/api/akademik/ujian/${ujian}`, 'koor', { tanggal: besok });
    expect([r.status, r.text]).toEqual([409, expect.stringContaining('staff sedang cuti')]);
    await api('put', '/api/pertemuan', 'admin', { pertemuan: [{ jadwal_id: jadwal.B, tanggal: senin(N, 1) }], guru_id: guru.tina, alasan: 'tukar jam' }).expect(409);
  });
  it('penguji dari luar kelas bisa mengisi nilai; siapa yang menilai tercatat', async () => {
    const hasil = (who: string, i: number, nilai: number | null) => api('put', `/api/akademik/ujian/${ujian}/hasil`, who, { rows: [{ siswa_id: siswa[i], nilai }] });
    await hasil('staff', 0, 80).expect(403);
    await hasil('tina', 0, 80).expect(204); await hasil('tina', 1, 90).expect(204);
    await api('get', `/api/akademik/ujian/${ujian}/peserta`, 'tina').expect(200);
    await tunjuk('koor', 'budi', 'penguji').expect(201);
    await muat();
    expect(punya('budi', 'penguji').guru_kelas).toBe(true);
    expect([punya('tina', 'penguji').dinilai, punya('budi', 'penguji').dinilai]).toEqual([2, 0]);
    await hasil('sa', 2, 70).expect(204); // pengujinya dua dan pengisinya bukan penguji: koordinator memilih
    expect((await one('SELECT penguji_id FROM ujian_peserta WHERE siswa_id = $1', [siswa[2]])).penguji_id).toBeNull();
    await api('put', `/api/akademik/ujian/${ujian}/peserta/${siswa[2]}/penguji`, 'koor', { petugas_id: punya('budi', 'penguji').id }).expect(204);
    expect((await antrean('koor')).petugas_ujian).toBe(4);
  });
  it('masuk slip bulan berikutnya: per naskah, per siswa, per ujian; mengawas kelas sendiri tidak dibayar dua kali; susulan ikut', async () => {
    await muat();
    for (const [o, tg] of [['budi', 'pengawas'], ['staff', 'pengawas'], ['koor', 'soal']] as const) await api('patch', `/api/akademik/ujian-petugas/${punya(o, tg).id}`, 'koor', { selesai: true }).expect(204);
    // naskah ditandai bulan ini; dimundurkan supaya jatuh di bulan yang dihitung
    await db.query(`UPDATE ujian_petugas SET selesai_at = $2::date + 2 WHERE ujian_id = $1 AND tugas = 'soal' AND selesai_at IS NOT NULL`, [ujian, senin(N, 1)]);
    await isiAbsensi('A', senin(N, 1)); // kelas budi yang diawasinya sendiri
    await isiAbsensi('C', senin(M, 1)); // ditiadakan, tidak dibayar
    await isiAbsensi('B', senin(M, 2)); // baru diisi setelah gajinya terbit
    const atur = (await api('get', '/api/payroll/pengaturan', 'hr').expect(200)).body;
    await api('put', '/api/payroll/pengaturan', 'hr', { ...atur, insentif: { soal: 100_000, penguji: 5_000, pengawas: 50_000 } }).expect(204);
    await api('post', '/api/payroll', 'hr', { bulan: N }).expect(201);
    const baris = async (k: string) => (await slipOf(N, k))?.baris.filter((x: any) => x.jenis === 'insentif' || x.jenis === 'honor') ?? [];
    expect(await baris('koor')).toMatchObject([{ keterangan: 'Pembuat soal Ujian Beginner', hitungan: '2 naskah × Rp 100.000', jumlah: 200_000, tanda: 'Ditunjuk oleh dirinya sendiri' }]);
    expect(await baris('staff')).toMatchObject([{ jumlah: 50_000 }]);
    expect(await baris('budi')).toMatchObject([{ jenis: 'honor', jumlah: 112_500 }, { jenis: 'insentif', hitungan: '1 siswa × Rp 5.000', tanda: 'Menguji siswa kelasnya sendiri' }]); // tarif baru 75.000, tanpa insentif mengawas
    const susulan = (await baris('ani')).find((x: any) => x.keterangan.includes('susulan'));
    expect(susulan).toMatchObject({ jumlah: 60_000 }); // jatah 2 jam bulan itu sudah habis di slip lamanya
    expect((await lihat(N)).peringatan.petugas_tanpa_data).toEqual([{ nama: 'tina', n: 1 }]);
    const staff = await slipOf(N, 'staff');
    expect(staff.baris.find((x: any) => x.jenis === 'cicilan').hitungan).toBe('Cicilan 2 dari 3, sisa Rp 50.000');
  });
  it('tugas yang sudah masuk payroll tidak bisa diubah; satu pertemuan tidak pernah dibayar dua kali', async () => {
    await ajukan(N);
    expect((await lihat(N)).status).toBe('diajukan');
    await muat();
    await api('delete', `/api/akademik/ujian-petugas/${punya('staff', 'pengawas').id}`, 'koor').expect(409);
    await api('put', `/api/akademik/ujian/${ujian}/peserta/${siswa[2]}/penguji`, 'koor', { petugas_id: punya('tina', 'penguji').id }).expect(409);
    await api('patch', `/api/akademik/ujian-petugas/${punya('ani', 'soal').id}`, 'koor', { selesai: true }).expect(204);
    expect((await putus(N, 'sa')).status).toBe(204);
    const ganda = await db.query('SELECT jadwal_id FROM payroll_jam GROUP BY jadwal_id, tanggal HAVING count(*) > 1');
    expect(ganda).toEqual([]);
    expect(await db.query(`SELECT 1 FROM pengeluaran WHERE kategori = 'gaji'`)).toHaveLength(2);
  });
  it('bulan berjalan boleh dibuka tetapi belum bisa diajukan, dan bisa dihapus lalu dibuka lagi', async () => {
    const r = (await api('get', '/api/payroll', 'hr').expect(200)).body;
    expect(r.bisa_dibuka).toBe(bulan(0));
    const id = (await api('post', '/api/payroll', 'hr', { bulan: bulan(0) }).expect(201)).body.id;
    expect((await ajukan(bulan(0))).status).toBe(409);
    await api('delete', `/api/payroll/${id}`, 'hr').expect(204);
    await api('post', '/api/payroll', 'hr', { bulan: bulan(0) }).expect(201);
  });
});
