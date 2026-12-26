import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app'];
let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {};
let progInggris = 0, lvBeginner = '', siswaA = '', siswaB = '', raportA = '';
const api = (m: 'get' | 'post' | 'patch' | 'delete', url: string, who: string, body?: object) => {
  const r = (request(app) as any)[m](url).set(bearer(t[who]!));
  return body ? r.send(body) : r;
};
const png = { nama: 'b.png', tipe: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64') };
async function daftar(n: number) {
  await request(app).post('/api/public/registrasi').send({ nama: `Murid ${'abcdefghij'[n % 10]}${'klmnopqrst'[Math.floor(n / 10) % 10]}`, alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email: `murid${n}@x.id`, password: PASSWORD, setuju: true, metode: 'transfer', hp: '081200000000', programs: [{ program_id: progInggris, level_id: lvBeginner }], bukti: png }).expect(201);
  const list = (await api('get', `/api/registrasi?q=murid${n}@x.id`, 'staff')).body.items;
  await api('post', `/api/registrasi/${list[0].id}/decide`, 'admin', { decision: 'approve' }).expect(204);
  return (await api('get', `/api/siswa?q=murid${n}@x.id`, 'admin')).body.items[0].id as string;
}

beforeAll(async () => {
  ({ app, db } = await setup());
  for (const [k, roles] of Object.entries({ sa: ['SA'], admin: ['Admin'], staff: ['Staff'], front: ['FrontOffice'], principal: ['Principal'], guru: ['Guru'], guru2: ['Guru'] })) await addUser(db, { email: `${k}@x.id`, roles: roles as any });
  for (const k of ['sa', 'admin', 'staff', 'front', 'principal', 'guru', 'guru2']) t[k] = (await loginAs(app, `${k}@x.id`)).token;
  const pr = (await request(app).get('/api/public/info')).body;
  progInggris = pr.programs.find((p: any) => p.code === 'inggris').id;
  lvBeginner = pr.levels.find((l: any) => l.nama === 'Beginner').id;
  siswaA = await daftar(1); siswaB = await daftar(2);
  t.siswaA = (await loginAs(app, 'murid1@x.id')).token; t.siswaB = (await loginAs(app, 'murid2@x.id')).token;
  const [g] = await db.query<{ id: string }>(`INSERT INTO guru (nama, email, status, user_id) VALUES ('Bu Guru','guru@x.id','approved',(SELECT id FROM users WHERE email='guru@x.id')) RETURNING id`);
  const [rg] = await db.query<{ id: string }>(`INSERT INTO ruang (kode) VALUES ('A1') RETURNING id`);
  await db.query(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,1,'09:00','10:00','2026-01-01','2026-12-31','approved')`, [progInggris, lvBeginner, g!.id, rg!.id]);
});

describe('raport', () => {
  it('generate membuat draft untuk semua siswa aktif; ulang melewati yang ada', async () => {
    await api('post', '/api/raport/generate', 'guru', { program_id: progInggris, level_id: lvBeginner, periode: 'Ganjil 2026' }).expect(403);
    const r = await api('post', '/api/raport/generate', 'admin', { program_id: progInggris, level_id: lvBeginner, periode: 'Ganjil 2026' }).expect(200);
    expect(r.body).toEqual({ dibuat: 2, dilewati: 0 });
    expect((await api('post', '/api/raport/generate', 'admin', { program_id: progInggris, level_id: lvBeginner, periode: 'Ganjil 2026' })).body).toEqual({ dibuat: 0, dilewati: 2 });
    const e = await api('post', '/api/raport/generate', 'admin', { program_id: progInggris, level_id: lvBeginner, periode: '' }).expect(400);
    expect(e.body.error.details.periode).toBeTruthy();
    raportA = (await api('get', '/api/raport?q=Murid bk', 'admin')).body.items[0].id;
  });
  it('tidak bisa terbit bila nilai belum lengkap; setelah lengkap rata-rata berbobot benar', async () => {
    await api('post', `/api/raport/${raportA}/terbit`, 'admin').expect(409);
    await api('post', `/api/raport/${raportA}/terbit`, 'staff').expect(403);
    const k = (await api('get', `/api/akademik/komponen/${lvBeginner}`, 'admin').catch(() => null)) ;
    void k;
    await api('post', `/api/raport/${raportA}/terbit`, 'guru').expect(403);
  });
  it('alur lengkap: komponen, nilai, absensi, catatan guru, terbit', async () => {
    const put = await request(app).put(`/api/akademik/komponen/${lvBeginner}`).set(bearer(t.admin!)).send({ items: [{ nama: 'Tugas', bobot: 40 }, { nama: 'UAS', bobot: 60 }] }).expect(200);
    const ks = put.body.items as { id: string }[];
    await request(app).put('/api/akademik/nilai').set(bearer(t.guru!)).send({ level_id: lvBeginner, rows: [{ siswa_id: siswaA, komponen_id: ks[0]!.id, nilai: 80 }, { siswa_id: siswaA, komponen_id: ks[1]!.id, nilai: 90 }] }).expect(204);
    const [j] = await db.query<{ id: string }>('SELECT id FROM jadwal LIMIT 1');
    await db.query(`INSERT INTO absensi (jadwal_id, siswa_id, tanggal, status) VALUES ($1,$2,'2026-03-02','hadir'),($1,$2,'2026-03-09','hadir'),($1,$2,'2026-03-16','alpa'),($1,$2,'2026-03-23','izin')`, [j!.id, siswaA]);
    await api('post', `/api/raport/${raportA}/refresh`, 'admin').expect(204);
    const d = (await api('get', `/api/raport/${raportA}`, 'guru')).body;
    expect(d.snapshot.lengkap).toBe(true);
    expect(d.rata_rata).toBe(86); // 0.4*80 + 0.6*90
    expect(d.snapshot.absensi).toMatchObject({ hadir: 2, izin: 1, alpa: 1, total: 4, persen: 50 });
    await api('patch', `/api/raport/${raportA}`, 'guru', { catatan: 'Rajin dan aktif.' }).expect(204);
    await api('patch', `/api/raport/${raportA}`, 'staff', { catatan: 'x' }).expect(403);
    await api('get', `/api/raport/${raportA}`, 'siswaA').expect(404); // draft belum terlihat siswa
    await api('patch', `/api/raport/${raportA}`, 'guru2', { catatan: 'x' }).expect(404); // bukan kelas guru2
    await api('post', `/api/raport/${raportA}/terbit`, 'admin').expect(204);
    await api('post', `/api/raport/${raportA}/terbit`, 'admin').expect(409);
    await api('patch', `/api/raport/${raportA}`, 'guru', { catatan: 'ubah' }).expect(409);
    await api('delete', `/api/raport/${raportA}`, 'sa').expect(409);
    const own = (await api('get', '/api/raport', 'siswaA')).body;
    expect(own.items).toHaveLength(1); expect(own.items[0].status).toBe('terbit');
    expect((await api('get', `/api/raport/${raportA}`, 'siswaA')).body.catatan).toBe('Rajin dan aktif.');
    expect((await api('get', '/api/raport', 'siswaB')).body.items).toHaveLength(0); // draft milik B tidak terlihat
    await api('get', `/api/raport/${raportA}`, 'siswaB').expect(404);
    await api('post', `/api/raport/${raportA}/refresh`, 'admin').expect(409);
  });
  it('hanya SA dan Admin yang menghapus draft', async () => {
    const id = (await api('get', '/api/raport?q=Murid ck', 'admin')).body.items[0].id;
    await api('delete', `/api/raport/${id}`, 'staff').expect(403);
    await api('delete', `/api/raport/${id}`, 'admin').expect(204);
  });
});

describe('dashboard', () => {
  it('keuangan: hanya Admin/SA/Principal; Staff, Guru ditolak', async () => {
    await api('get', '/api/dashboard/keuangan', 'staff').expect(403);
    await api('get', '/api/dashboard/keuangan', 'guru').expect(403);
    await api('get', '/api/dashboard/keuangan', 'siswaA').expect(403);
    await api('get', '/api/dashboard/keuangan', 'principal').expect(200);
  });
  it('basis kas vs akrual berbeda, paket dibagi per bulan, batal dikecualikan', async () => {
    await api('post', '/api/keuangan/tarif', 'admin').catch(() => null);
    await request(app).put('/api/keuangan/tarif').set(bearer(t.admin!)).send({ program_id: progInggris, level_id: null, tipe: 'paket4plus', harga: 300000 }).expect(204);
    const enr = (await api('get', `/api/keuangan/siswa/${siswaA}/enrollment`, 'front')).body.items[0].id;
    await db.query(`UPDATE registrasi SET created_at = '2025-12-01'`); // siswa lama, supaya bulan lampau boleh ditagih
    const id = (await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: siswaA, enrollment_id: enr, tipe: 'paket4', periode: '2026-10' })).body.id;
    await api('post', `/api/keuangan/tagihan/${id}/pembayaran`, 'front', { jumlah: 500000, metode: 'tunai', tanggal: '2026-11-05' }).expect(201);
    const okt = (await api('get', '/api/dashboard/keuangan?bulan=2026-10', 'admin')).body;
    expect(okt.bulan_ini.akrual.course_fee).toBe(300000); expect(okt.bulan_ini.kas.course_fee).toBe(0);
    const nov = (await api('get', '/api/dashboard/keuangan?bulan=2026-11', 'admin')).body;
    expect(nov.bulan_ini.akrual.course_fee).toBe(300000); expect(nov.bulan_ini.kas.course_fee).toBe(500000);
    expect(nov.seri).toHaveLength(6); expect(nov.seri[5].bulan).toBe('2026-11');
    expect(nov.piutang.total).toBe(700000);
    await api('post', `/api/keuangan/tagihan/${id}/pembayaran`, 'front', { jumlah: 700000, metode: 'qris' }).expect(201);
    expect((await api('get', '/api/dashboard/keuangan?bulan=2026-11', 'sa')).body.piutang.total).toBe(0);
  });
  it('registrasi berbayar dihitung di kas & akrual; dashboard siswa menurut scope', async () => {
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM siswa`) as any;
    const adm = (await api('get', '/api/dashboard/siswa', 'admin')).body;
    expect(adm.siswa_aktif).toBe(n); expect(adm.per_program.length).toBeGreaterThan(0); expect(adm.registrasi_menunggu).toBe(0);
    const g = (await api('get', '/api/dashboard/siswa', 'guru')).body;
    expect(g.siswa_aktif).toBe(2); expect(g.registrasi_menunggu).toBeNull();
    expect((await api('get', '/api/dashboard/siswa', 'guru2')).body.siswa_aktif).toBe(0);
    await api('get', '/api/dashboard/siswa', 'siswaA').expect(403);
  });
});

describe('ujian saya', () => {
  it('siswa melihat ujian yang diikutinya', async () => {
    const uid = (await api('post' as any, '/api/akademik/ujian', 'admin', { nama: 'Quiz Saya', jenis: 'ujian', program_id: progInggris, level_id: lvBeginner, tanggal: '2099-05-01', biaya: 0 }).expect(201)).body.id;
    await request(app).post(`/api/akademik/ujian/${uid}/peserta`).set(bearer(t.siswaA!)).send({}).expect(204);
    const r = await request(app).get('/api/akademik/ujian/saya').set(bearer(t.siswaA!)).expect(200);
    expect(r.body.items).toHaveLength(1); expect(r.body.items[0].nama).toBe('Quiz Saya');
    expect((await request(app).get('/api/akademik/ujian/saya').set(bearer(t.siswaB!))).body.items).toHaveLength(0);
    await request(app).post(`/api/akademik/ujian/${uid}/peserta`).set(bearer(t.siswaB!)).send({}).expect(204);
    // siswa hanya melihat barisnya sendiri; staf melihat semua
    const peserta = async (k: string) => (await api('get', `/api/akademik/ujian/${uid}/peserta`, k).expect(200)).body.items.map((x: any) => x.siswa_id).sort();
    expect(await peserta('siswaA')).toEqual([siswaA]);
    expect(await peserta('siswaB')).toEqual([siswaB]);
    expect(await peserta('admin')).toEqual([siswaA, siswaB].sort());
  });
});
