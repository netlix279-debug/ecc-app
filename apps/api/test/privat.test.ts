import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '@ecc/shared';
import { jamBelumDibayar } from '../src/modules/payroll/service';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app']; let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {}, uid: Record<string, string> = {}, guru: Record<string, string> = {}, ruang: Record<string, string> = {};
let prog = 0, coding = 0, level = '', level2 = '', priv = '', place = '', biasa = '', privat = '', andi = '', eAndi = '';
const api = (m: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, who: string, body?: object) => { const r = (request(app) as any)[m](url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const one = async <T = any>(sql: string, args: unknown[] = []) => (await db.query<T>(sql, args))[0]!;
const wib = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const hari = (n: number) => new Date(Date.parse(wib()) + n * 864e5).toISOString().slice(0, 10);
const isodow = (iso: string) => new Date(iso).getUTCDay() || 7;
// kelas privat jatuh pada hari yang sama dengan 7 hari yang lalu, jadi pertemuannya: -7, 0, 7, ...
const LALU = hari(-7);
const jadwalBaru = async (o: { hari: string; mulai: string; selesai: string; guru: string; ruang: string; privat: boolean; level?: string }) => (await one(
  `INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status, privat) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'approved',$10) RETURNING id`,
  [prog, o.level ?? (o.privat ? priv : level), guru[o.guru], ruang[o.ruang], isodow(o.hari), o.mulai, o.selesai, hari(-60), hari(120), o.privat])).id as string;
const daftar = (email: string, tipe: string, extra: object = {}) => ({ nama: 'Murid Privat', alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', hp: '081234567890', email, metode: 'tunai', password: PASSWORD, programs: [{ program_id: prog, level_id: tipe === 'privat8' ? priv : level, tipe }], setuju: true, ...extra });
/** Mendaftar dan menyetujui; hasilnya siswa dan enrollment-nya. */
async function terima(email: string, body: object) {
  await request(app).post('/api/public/registrasi').send(daftar(email, 'privat8')).expect(201);
  const reg = (await one('SELECT id FROM registrasi WHERE email = $1', [email])).id;
  await api('post', `/api/registrasi/${reg}/decide`, 'front', { decision: 'approve', metode: 'tunai', ...body }).expect(204);
  const s = await one('SELECT s.id, e.id AS eid FROM siswa s JOIN enrollment e ON e.siswa_id = s.id WHERE s.email = $1', [email]);
  t[email] = (await loginAs(app, email)).token;
  return s as { id: string; eid: string };
}
const biaya = async (sid: string) => (await api('get', `/api/keuangan/siswa/${sid}/biaya`, 'front').expect(200)).body.items[0];
const milik = async (who: string) => (await api('get', '/api/keuangan/privat', who).expect(200)).body.items[0];
const antrean = async (who = 'front') => (await api('get', '/api/dashboard/antrean', who).expect(200)).body.privat_habis;
const absen = (j: string, sid: string, tanggal: string, status: string) => db.query('INSERT INTO absensi (jadwal_id, siswa_id, tanggal, status) VALUES ($1,$2,$3,$4)', [j, sid, tanggal, status]);
const roster = async (j: string, tanggal: string) => (await api('get', `/api/akademik/absensi/roster?jadwal_id=${j}&tanggal=${tanggal}`, 'admin').expect(200)).body;
const kalender = async (who: string, dari: string, sampai = dari) => (await api('get', `/api/kalender?dari=${dari}&sampai=${sampai}`, who).expect(200)).body.items.filter((x: any) => x.tipe === 'kelas');
const ulang = (tanggal: string, o: object = {}) => ({ jadwal_id: privat, tanggal, tanggal_baru: hari(3), jam_mulai: '18:00', jam_selesai: '19:30', guru_id: guru.budi, ruang_id: ruang.R1, alasan: 'Siswa sakit', ...o });

beforeAll(async () => {
  ({ app, db } = await setup());
  const akun: Record<string, Role[]> = { admin: ['Admin'], front: ['FrontOffice'], staff: ['Staff'], budi: ['Guru'], ani: ['Guru'], koor: ['KoorProgram'], koorLain: ['KoorProgram'] };
  for (const [k, roles] of Object.entries(akun)) uid[k] = await addUser(db, { email: `${k}@x.id`, roles, name: k });
  prog = (await one(`SELECT id FROM programs WHERE code = 'inggris'`)).id; coding = (await one(`SELECT id FROM programs WHERE code = 'coding'`)).id;
  await db.query('INSERT INTO user_program (user_id, program_id) VALUES ($1,$2),($3,$4)', [uid.koor, prog, uid.koorLain, coding]);
  for (const k of Object.keys(akun)) t[k] = (await loginAs(app, `${k}@x.id`)).token;
  const lv = async (n: string) => (await one('SELECT id FROM levels WHERE program_id = $1 AND nama = $2', [prog, n])).id;
  level = await lv('Beginner'); level2 = await lv('Elementary'); place = await lv('Placement Test'); priv = await lv('Private');
  for (const k of ['budi', 'ani']) guru[k] = (await one(`INSERT INTO guru (nama, email, user_id, status) VALUES ($1,$2,$3,'approved') RETURNING id`, [k, `${k}@x.id`, uid[k]])).id;
  for (const k of ['R1', 'R2']) ruang[k] = (await one('INSERT INTO ruang (kode, kapasitas) VALUES ($1,10) RETURNING id', [k])).id;
  await db.query(`INSERT INTO settings (key, value) VALUES ('biaya_registrasi','95000') ON CONFLICT (key) DO UPDATE SET value = '95000'`);
  biasa = await jadwalBaru({ hari: LALU, mulai: '08:00', selesai: '09:30', guru: 'ani', ruang: 'R2', privat: false });
  privat = await jadwalBaru({ hari: LALU, mulai: '15:00', selesai: '16:30', guru: 'budi', ruang: 'R1', privat: true });
  await api('put', '/api/keuangan/tarif', 'admin', { program_id: prog, level_id: null, tipe: 'bulanan', harga: 300000 }).expect(204);
});

describe('pendaftaran kelas privat', () => {
  it('hanya bisa dipilih bila tarif privatnya ada, dan jadwal privat tidak tampil di formulir', async () => {
    const info = async () => (await request(app).get('/api/public/info').expect(200)).body.levels;
    expect((await info()).some((l: any) => l.privat)).toBe(false);
    expect((await info()).some((l: any) => l.id === priv)).toBe(false);
    await request(app).post('/api/public/registrasi').send(daftar('x@x.id', 'privat8')).expect(400);
    await api('put', '/api/keuangan/tarif', 'admin', { program_id: prog, level_id: null, tipe: 'privat8', harga: 1200000 }).expect(204);
    const l = await info();
    expect(l.filter((x: any) => x.privat).map((x: any) => [x.id, x.nama])).toEqual([[priv, 'Private']]);
    // level biasa tidak bisa didaftarkan privat, walau tarif privat programnya ada
    await request(app).post('/api/public/registrasi').send(daftar('x@x.id', 'privat8', { programs: [{ program_id: prog, level_id: level, tipe: 'privat8' }] })).expect(400);
    const b = (await request(app).get(`/api/public/biaya?picks=${prog}:${priv}`).expect(200)).body.items[0];
    expect(b).toMatchObject({ tipe: 'privat8', opsi: [], privat: 1200000, course_fee: null });
    await request(app).post('/api/public/registrasi').send(daftar('x@x.id', 'privat8', { programs: [{ program_id: prog, level_id: place, tipe: 'privat8' }] })).expect(400);
    const p = (await request(app).get('/api/public/program').expect(200)).body.programs.find((x: any) => x.id === prog);
    expect(p.jadwal.map((j: any) => j.jam_mulai)).toEqual(['08:00']);
  });
  it('level privat selalu per paket, walau formulir mengirim bulanan', async () => {
    const out = await request(app).post('/api/public/registrasi').send(daftar('y@x.id', 'bulanan', { programs: [{ program_id: prog, level_id: priv, tipe: 'bulanan' }] })).expect(201);
    expect(out.body.total).toBe(1295000);
    expect(await one(`SELECT rp.tipe FROM registrasi_program rp JOIN registrasi r ON r.id = rp.registrasi_id WHERE r.email = 'y@x.id'`)).toEqual({ tipe: 'privat8' });
  });
  it('disetujui: registrasi dan satu paket ditagih di muka, hanya jadwal privat yang bisa dipilih', async () => {
    const out = await request(app).post('/api/public/registrasi').send(daftar('andi@x.id', 'privat8')).expect(201);
    expect(out.body.total).toBe(1295000);
    const reg = (await one(`SELECT id FROM registrasi WHERE email = 'andi@x.id'`)).id;
    const r = (await api('get', `/api/registrasi/${reg}/ringkasan`, 'front').expect(200)).body.items[0];
    expect(r.jadwal).toMatchObject([{ id: privat, kapasitas: 2, terisi: 0 }]);
    const setuju = (o: object) => api('post', `/api/registrasi/${reg}/decide`, 'front', { decision: 'approve', metode: 'tunai', dibayar: 1295000, ...o });
    await setuju({ jadwal: [{ program_id: prog, jadwal_ids: [biasa] }] }).expect(400);
    await setuju({ jadwal: [{ program_id: prog, jadwal_ids: [privat] }] }).expect(204);
    const s = await one(`SELECT s.id, e.id AS eid, e.privat FROM siswa s JOIN enrollment e ON e.siswa_id = s.id WHERE s.email = 'andi@x.id'`);
    expect(s.privat).toBe(true);
    andi = s.id; eAndi = s.eid; t.andi = (await loginAs(app, 'andi@x.id')).token;
    await db.query('UPDATE enrollment SET mulai = $2 WHERE id = $1', [eAndi, hari(-60)]);
    expect(await db.query(`SELECT jenis, jumlah::float8 AS jumlah, pertemuan, periode_mulai FROM tagihan WHERE siswa_id = $1 ORDER BY jumlah`, [andi]))
      .toEqual([{ jenis: 'registrasi', jumlah: 95000, pertemuan: null, periode_mulai: null }, { jenis: 'course_fee', jumlah: 1200000, pertemuan: 8, periode_mulai: null }]);
    expect(await milik('andi')).toMatchObject({ dibeli: 8, terpakai: 0, sisa: 8, belum_lunas: null, bisa_beli: false });
  });
  it('paling banyak dua siswa per jadwal privat', async () => {
    const jadwal = { dibayar: 1295000, jadwal: [{ program_id: prog, jadwal_ids: [privat] }] };
    const bela = await terima('bela@x.id', jadwal);
    await request(app).post('/api/public/registrasi').send(daftar('caca@x.id', 'privat8')).expect(201);
    const reg = (await one(`SELECT id FROM registrasi WHERE email = 'caca@x.id'`)).id;
    await api('post', `/api/registrasi/${reg}/decide`, 'front', { decision: 'approve', metode: 'tunai', ...jadwal }).expect(409);
    await api('post', `/api/registrasi/${reg}/decide`, 'front', { decision: 'reject', reason: 'Penuh' }).expect(204);
    await api('put', `/api/siswa/enrollments/${bela.eid}/jadwal`, 'staff', { jadwal_ids: [] }).expect(204);
  });
});

describe('siswa privat terpisah dari kelas biasa', () => {
  it('siswa tanpa pilihan jadwal: yang biasa hanya masuk kelas biasa, yang privat tidak masuk kelas mana pun', async () => {
    const s = await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, status) VALUES ('B1','Biasa','2000-01-01','biasa@x.id','active') RETURNING id`);
    await db.query('INSERT INTO enrollment (siswa_id, program_id, level_id, mulai) VALUES ($1,$2,$3,$4)', [s.id, prog, level, hari(-60)]);
    expect((await roster(biasa, LALU)).items.map((x: any) => x.nama)).toEqual(['Biasa']);
    const p = await roster(privat, LALU);
    expect(p.items).toMatchObject([{ siswa_id: andi, sisa_privat: 8 }]);
    expect(p.kelas.level).toBe('Private');
  });
  it('tidak ikut tagihan bulanan dan tidak bisa ditagih per bulan atau diberi diskon', async () => {
    await api('post', '/api/keuangan/tagihan/generate-bulanan', 'admin', { periode: wib().slice(0, 7) }).expect(200);
    expect(await db.query(`SELECT 1 FROM tagihan WHERE enrollment_id = $1 AND periode_mulai IS NOT NULL`, [eAndi])).toEqual([]);
    await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: andi, enrollment_id: eAndi, tipe: 'bulanan', periode: wib().slice(0, 7) }).expect(409);
    const paket = (await one('SELECT id FROM tagihan WHERE enrollment_id = $1', [eAndi])).id;
    await api('post', `/api/keuangan/tagihan/${paket}/diskon`, 'admin', { diskon: 1000, alasan: 'coba' }).expect(409);
  });
  it('pendapatannya masuk laporan bulan ini, dan paketnya tampil di kartu bayaran', async () => {
    await addUser(db, { email: 'sa@x.id', roles: ['SA'] }); t.sa = (await loginAs(app, 'sa@x.id')).token;
    expect((await api('get', '/api/dashboard/keuangan', 'sa').expect(200)).body.bulan_ini.akrual.course_fee).toBeGreaterThanOrEqual(2400000);
    const k = (await api('get', '/api/keuangan/kartu', 'andi').expect(200)).body;
    expect(k.program).toEqual([]);
    expect(k.lainnya.map((x: any) => x.deskripsi)).toContain('Bahasa Inggris Private, 8 pertemuan');
  });
  it('jadwal yang sudah diikuti siswa tidak bisa diubah menjadi kelas biasa', async () => {
    await api('patch', `/api/master/jadwal/${privat}`, 'admin', { level_id: level }).expect(409);
  });
  it('jadwal di level Private otomatis privat; jadwal privat baru di level biasa ditolak', async () => {
    const isi = { program_id: prog, guru_id: guru.ani, ruang_id: ruang.R1, hari: 7, jam_mulai: '06:00', jam_selesai: '07:00', tanggal_mulai: hari(200), tanggal_selesai: hari(230), catatan: null };
    await api('post', '/api/master/jadwal?submit=1', 'admin', { ...isi, level_id: level, privat: true }).expect(400);
    const id = (await api('post', '/api/master/jadwal', 'admin', { ...isi, level_id: priv }).expect(201)).body.id;
    expect((await one('SELECT privat FROM jadwal WHERE id = $1', [id])).privat).toBe(true);
    await api('patch', `/api/master/jadwal/${id}`, 'admin', { level_id: level });
    expect((await one('SELECT privat FROM jadwal WHERE id = $1', [id])).privat).toBe(false);
    await db.query('DELETE FROM jadwal WHERE id = $1', [id]);
  });
});

describe('sisa pertemuan', () => {
  it('hanya hadir yang mengurangi; pengingat muncul saat sisa 2, dan hilang setelah paket berikutnya dibeli', async () => {
    for (const [n, s] of [[-56, 'hadir'], [-49, 'izin'], [-42, 'alpa'], [-35, 'sakit'], [-28, 'hadir'], [-27, 'hadir'], [-26, 'hadir'], [-25, 'hadir']] as const) await absen(privat, andi, hari(n), s);
    expect(await milik('andi')).toMatchObject({ terpakai: 5, sisa: 3, bisa_beli: false });
    expect(await antrean()).toBe(0);
    await api('post', `/api/keuangan/privat/${eAndi}/beli`, 'andi').expect(409);
    await absen(privat, andi, hari(-24), 'hadir');
    expect(await milik('andi')).toMatchObject({ sisa: 2, bisa_beli: true, harga: 1200000 });
    expect([await antrean(), await antrean('koor'), await antrean('koorLain'), await antrean('budi')]).toEqual([1, 1, 0, 0]);
    expect((await api('get', '/api/siswa?status=privat_habis', 'front').expect(200)).body.items.map((x: any) => x.id)).toEqual([andi]);
  });
  it('siswa membeli sendiri, sekali saja; siswa lain dan staf tidak bisa memakai tombol itu', async () => {
    await api('post', `/api/keuangan/privat/${eAndi}/beli`, 'bela@x.id').expect(404);
    await api('post', `/api/keuangan/privat/${eAndi}/beli`, 'front').expect(403);
    await api('post', `/api/keuangan/privat/${eAndi}/beli`, 'andi').expect(201);
    await api('post', `/api/keuangan/privat/${eAndi}/beli`, 'andi').expect(409);
    expect(await milik('andi')).toMatchObject({ dibeli: 16, sisa: 10, belum_lunas: 1200000, bisa_beli: false });
    expect(await antrean()).toBe(0);
    // staf juga tidak bisa menagih paket ketiga selama yang kedua belum lunas
    await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: andi, enrollment_id: eAndi, tipe: 'privat8' }).expect(409);
    expect(await biaya(andi)).toMatchObject({ privat: true, privat_dibeli: 16, privat_terpakai: 6, privat_sisa: 10, privat_belum_lunas: 1200000, tarif_privat: 1200000 });
  });
});

describe('jadwal ulang', () => {
  it('hanya untuk kelas privat, hanya oleh pengatur jadwal programnya, dan bentrok ditolak', async () => {
    await api('post', '/api/pertemuan/jadwal-ulang', 'budi', ulang(hari(7))).expect(403);
    await api('post', '/api/pertemuan/jadwal-ulang', 'koorLain', ulang(hari(7))).expect(404);
    await api('post', '/api/pertemuan/jadwal-ulang', 'staff', ulang(hari(7), { jadwal_id: biasa })).expect(409);
    // hari kelas biasa milik ani di R2 jam 08.00
    const e = async (o: object) => (await api('post', '/api/pertemuan/jadwal-ulang', 'staff', ulang(hari(7), { tanggal_baru: hari(14), jam_mulai: '08:30', jam_selesai: '10:00', ...o })).expect(409)).body.error.details;
    expect(Object.keys(await e({ guru_id: guru.ani }))).toEqual(['guru_id']);
    expect(Object.keys(await e({ ruang_id: ruang.R2 }))).toEqual(['ruang_id']);
    // menimpa pertemuan kelas yang sama minggu depannya
    await api('post', '/api/pertemuan/jadwal-ulang', 'staff', ulang(hari(7), { tanggal_baru: hari(14), jam_mulai: '15:00', jam_selesai: '16:30' })).expect(409);
    await db.query(`INSERT INTO kegiatan (judul, jenis, tanggal_mulai, tanggal_selesai, audiens) VALUES ('Libur uji','libur',$1,$1,'siswa')`, [hari(4)]);
    await api('post', '/api/pertemuan/jadwal-ulang', 'staff', ulang(hari(7), { tanggal_baru: hari(4) })).expect(409);
  });
  it('absensi belum diisi: pertemuan lama ditiadakan, penggantinya tampil di kalender siswa dan guru', async () => {
    await api('post', '/api/pertemuan/jadwal-ulang', 'staff', ulang(hari(7))).expect(201);
    await api('post', '/api/pertemuan/jadwal-ulang', 'staff', ulang(hari(7), { tanggal_baru: hari(5) })).expect(409);
    for (const who of ['andi', 'budi']) {
      const lama = (await kalender(who, hari(7))).find((x: any) => x.jadwal_id === privat);
      expect(lama).toMatchObject({ dipindah: hari(3), pengecualian: 'ditiadakan', privat: true }); expect(lama.libur).toContain('dipindah ke');
      expect((await kalender(who, hari(3)))).toMatchObject([{ jam: '18:00-19:30', pengganti_dari: hari(7), libur: null }]);
    }
    // pengganti tidak masuk menu Jadwal dan tidak bisa dipilih siswa lain, tetapi guru dan ruangnya terpakai
    expect((await api('get', '/api/master/jadwal?pageSize=500', 'admin')).body.items).toHaveLength(2);
    expect((await api('get', `/api/siswa/enrollments/${eAndi}/jadwal`, 'staff')).body.opsi).toHaveLength(1);
    await api('post', '/api/master/jadwal?submit=1', 'admin', { program_id: prog, level_id: level2, guru_id: guru.budi, ruang_id: ruang.R2, hari: isodow(hari(3)), jam_mulai: '18:00', jam_selesai: '19:00', tanggal_mulai: wib(), tanggal_selesai: hari(30), catatan: null }).expect(409);
    // mengganti pilihan jadwal tidak menghapus pertemuan pengganti
    await api('put', `/api/siswa/enrollments/${eAndi}/jadwal`, 'staff', { jadwal_ids: [privat] }).expect(204);
    expect(await kalender('andi', hari(3))).toHaveLength(1);
  });
  it('bisa dibatalkan selama absensi penggantinya belum diisi', async () => {
    await api('delete', `/api/pertemuan/${privat}/${hari(7)}`, 'staff').expect(204);
    expect(await kalender('andi', hari(3))).toEqual([]);
    expect((await kalender('andi', hari(7))).find((x: any) => x.jadwal_id === privat)).toMatchObject({ dipindah: null, libur: null });
  });
  it('absensi sudah diisi: hanya yang tidak hadir yang mendapat pengganti, dan sisanya berkurang saat ia hadir', async () => {
    const bela = await one(`SELECT s.id, e.id AS eid FROM siswa s JOIN enrollment e ON e.siswa_id = s.id WHERE s.email = 'bela@x.id'`);
    await db.query('UPDATE enrollment SET mulai = $2 WHERE id = $1', [bela.eid, hari(-60)]);
    await api('put', `/api/siswa/enrollments/${bela.eid}/jadwal`, 'staff', { jadwal_ids: [privat] }).expect(204);
    await api('put', '/api/akademik/absensi', 'budi', { jadwal_id: privat, tanggal: LALU, rows: [{ siswa_id: andi, status: 'hadir' }, { siswa_id: bela.id, status: 'sakit' }] }).expect(204);
    const id = (await api('post', '/api/pertemuan/jadwal-ulang', 'staff', ulang(LALU, { tanggal_baru: hari(-2) })).expect(201)).body.id;
    const r = await roster(id, hari(-2));
    expect(r.items).toMatchObject([{ siswa_id: bela.id, sisa_privat: 8 }]);
    await api('put', '/api/akademik/absensi', 'budi', { jadwal_id: id, tanggal: hari(-2), rows: [{ siswa_id: bela.id, status: 'hadir' }] }).expect(204);
    expect(await milik('bela@x.id')).toMatchObject({ terpakai: 1, sisa: 7 });
    expect(await milik('andi')).toMatchObject({ terpakai: 7 });
    await api('delete', `/api/pertemuan/${privat}/${LALU}`, 'staff').expect(409);
    // semua yang hadir: tidak ada yang perlu diganti
    await api('post', '/api/pertemuan/jadwal-ulang', 'staff', ulang(hari(-2), { jadwal_id: id, tanggal_baru: hari(-1) })).expect(409);
  });
  it('honor guru: pertemuan yang diajar dibayar, termasuk penggantinya; yang tidak dihadiri siapa pun tidak', async () => {
    const jam = (await jamBelumDibayar(db, hari(-60), wib())).filter((x) => x.guru_id === guru.budi).map((x) => x.tanggal);
    expect(jam).toEqual(expect.arrayContaining([hari(-56), LALU, hari(-2)]));
    for (const n of [-49, -42, -35]) expect(jam).not.toContain(hari(n));
  });
});

describe('pindah ke level Private dan sebaliknya', () => {
  it('paket pertama ditagih, jadwal lama dilepas, dan paket lama tidak ditagih lagi saat kembali', async () => {
    const e = await one(`SELECT e.id, s.id AS sid FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE s.email = 'biasa@x.id'`);
    const paket = () => db.query('SELECT 1 FROM tagihan WHERE enrollment_id = $1 AND pertemuan IS NOT NULL AND NOT batal', [e.id]);
    const tandanya = async () => (await one('SELECT privat FROM enrollment WHERE id = $1', [e.id])).privat;
    await api('put', `/api/siswa/enrollments/${e.id}/jadwal`, 'staff', { jadwal_ids: [biasa] }).expect(204);
    const ubah = (level_id: string, who = 'front') => api('post', `/api/keuangan/enrollment/${e.id}/level`, who, { level_id });
    await ubah(priv, 'koorLain').expect(404);
    expect((await ubah(priv).expect(200)).body.tagihan_baru).toBe(1);
    expect(await tandanya()).toBe(true);
    expect(await paket()).toHaveLength(1);
    expect(await db.query('SELECT 1 FROM enrollment_jadwal WHERE enrollment_id = $1', [e.id])).toEqual([]);
    expect((await roster(biasa, LALU)).items).toEqual([]);
    expect((await ubah(level).expect(200)).body.tagihan_baru).toBe(0);
    expect(await tandanya()).toBe(false);
    expect((await roster(biasa, LALU)).items).toHaveLength(1);
    expect((await ubah(priv).expect(200)).body.tagihan_baru).toBe(0);
    expect(await paket()).toHaveLength(1);
    // level Private keluar lewat ganti level, bukan tombol kelas biasa
    await api('post', `/api/keuangan/enrollment/${e.id}/privat`, 'front', { privat: false }).expect(409);
  });
  it('siswa privat lama di level biasa tetap privat, dan bisa dikembalikan ke kelas biasa', async () => {
    const e = await one(`SELECT e.id FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE s.email = 'biasa@x.id'`);
    await db.query('UPDATE enrollment SET level_id = $2 WHERE id = $1', [e.id, level]);
    await db.query('UPDATE enrollment SET privat = true WHERE id = $1', [e.id]);
    expect((await one('SELECT privat FROM enrollment WHERE id = $1', [e.id])).privat).toBe(true);
    await api('post', `/api/keuangan/enrollment/${e.id}/privat`, 'front', { privat: true }).expect(400);
    await api('post', `/api/keuangan/enrollment/${e.id}/privat`, 'front', { privat: false }).expect(204);
    expect((await one('SELECT privat FROM enrollment WHERE id = $1', [e.id])).privat).toBe(false);
  });
  it('alamat wajib minimal 5 karakter saat mendaftar', async () => {
    for (const alamat of [undefined, '', ' Jl ', 'Jl 1'])
      expect(Object.keys((await request(app).post('/api/public/registrasi').send(daftar('z@x.id', 'bulanan', { alamat })).expect(400)).body.error.details)).toEqual(['alamat']);
    await request(app).post('/api/public/registrasi').send(daftar('z@x.id', 'bulanan', { alamat: 'Jl. 1' })).expect(201);
  });
});
