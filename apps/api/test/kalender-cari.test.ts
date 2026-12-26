import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { addUser, bearer, loginAs, setup } from './helpers';

let app: ReturnType<typeof createApp>;
let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {};
const id: Record<string, string> = {};
const api = (m: 'get' | 'post' | 'patch' | 'delete', url: string, who: string, body?: object) => {
  const r = (request(app) as any)[m](url).set(bearer(t[who]!));
  return body ? r.send(body) : r;
};
const JAN = 'dari=2027-01-01&sampai=2027-01-31';
const kal = async (who: string, q = JAN) => (await api('get', `/api/kalender?${q}`, who).expect(200)).body.items as any[];
const isi = (x: object = {}) => ({ judul: 'Libur semester', jenis: 'libur', tanggal_mulai: '2027-01-11', tanggal_selesai: '2027-01-17', audiens: 'siswa', ...x });
const cari = async (who: string, q: string) => Object.fromEntries(((await api('get', `/api/cari?q=${encodeURIComponent(q)}`, who).expect(200)).body.kelompok as any[]).map((k) => [k.jenis, k.items]));

beforeAll(async () => {
  const s = await setup();
  db = s.db; app = createApp({ db });
  const roles = { sa: 'SA', admin: 'Admin', staff: 'Staff', principal: 'Principal', hr: 'HRKeuangan', guru: 'Guru', gurub: 'Guru', siswaa: 'Siswa', siswab: 'Siswa' } as const;
  for (const [k, r] of Object.entries(roles)) { id[k] = await addUser(db, { email: `${k}@x.id`, roles: [r], name: `Akun ${k}` }); t[k] = (await loginAs(app, `${k}@x.id`)).token; }
  const [lvA] = await db.query(`SELECT l.id, l.program_id FROM levels l JOIN programs p ON p.id = l.program_id WHERE p.code = 'inggris' AND l.nama = 'Beginner'`);
  const [lvB] = await db.query(`INSERT INTO levels (program_id, nama, status) SELECT id, 'Zeta', 'approved' FROM programs WHERE code = 'coding' RETURNING id, program_id`);
  const [ruang] = await db.query(`INSERT INTO ruang (kode) VALUES ('A1') RETURNING id`);
  // hari 1 = Senin: 4, 11, 18, 25 Januari 2027
  for (const [g, lv, s2, nama] of [['guru', lvA, 'siswaa', 'Melati'], ['gurub', lvB, 'siswab', 'Mawar']] as const) {
    const [gr] = await db.query(`INSERT INTO guru (nama, email, status, user_id) VALUES ($1,$2,'approved',$3) RETURNING id`, [`Pengajar ${nama}`, `${g}@x.id`, id[g]]);
    await db.query(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,1,$5,$6,'2027-01-01','2027-06-30','approved')`,
      [lv.program_id, lv.id, gr.id, ruang.id, g === 'guru' ? '09:00' : '13:00', g === 'guru' ? '10:00' : '14:00']);
    const [sw] = await db.query(`INSERT INTO siswa (no_induk, user_id, nama, tgl_lahir, email) VALUES ($1,$2,$3,'2000-01-01',$4) RETURNING id`, [`ECC-${nama}`, id[s2], `Murid ${nama}`, `${s2}@x.id`]);
    await db.query(`INSERT INTO enrollment (siswa_id, program_id, level_id, mulai) VALUES ($1,$2,$3,'2026-12-01')`, [sw.id, lv.program_id, lv.id]);
    await db.query(`INSERT INTO tagihan (nomor, siswa_id, jenis, deskripsi, jumlah_kotor, jumlah, jatuh_tempo) VALUES ($1,$2,'buku',$3,1000,1000,'2027-01-10')`, [`INV-${nama}`, sw.id, `Buku ${nama}`]);
  }
});

describe('kalender: waktu libur', () => {
  let libur = '';
  it('hanya SA, Admin, dan Staff yang mengatur; isian diperiksa', async () => {
    for (const w of ['guru', 'principal', 'siswaa']) await api('post', '/api/kalender/kegiatan', w, isi()).expect(403);
    await request(app).post('/api/kalender/kegiatan').send(isi()).expect(401);
    expect((await api('post', '/api/kalender/kegiatan', 'staff', isi({ tanggal_selesai: '2027-01-10' })).expect(400)).body.error.details.tanggal_selesai).toBeTruthy();
    expect((await api('post', '/api/kalender/kegiatan', 'staff', isi({ tanggal_mulai: '2027-02-30' })).expect(400)).body.error.details.tanggal_mulai).toBeTruthy();
    expect((await api('post', '/api/kalender/kegiatan', 'staff', isi({ audiens: 'staf' })).expect(400)).body.error.details.audiens).toBeTruthy();
    libur = (await api('post', '/api/kalender/kegiatan', 'staff', isi()).expect(201)).body.id;
  });
  it('siswa dan guru melihat kelasnya sendiri: masuk, atau libur pada tanggal libur', async () => {
    for (const w of ['siswaa', 'guru']) {
      const items = await kal(w);
      const kelas = items.filter((x) => x.tipe === 'kelas');
      expect(kelas.map((x) => [x.tanggal, x.libur])).toEqual([['2027-01-04', null], ['2027-01-11', 'Libur semester'], ['2027-01-18', null], ['2027-01-25', null]]);
      expect(kelas.every((x) => x.keterangan.includes('Melati'))).toBe(true);
      expect(items.some((x) => x.tipe === 'libur' && x.id === libur)).toBe(true);
    }
    expect((await kal('admin')).filter((x) => x.tipe === 'kelas')).toHaveLength(8);
  });
  it('siswa yang sudah punya jadwal hanya melihat jadwal itu, bukan semua jadwal levelnya', async () => {
    const [{ id: baru }] = await db.query(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status)
      SELECT program_id, level_id, guru_id, ruang_id, 3, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, 'approved' FROM jadwal WHERE guru_id = (SELECT id FROM guru WHERE user_id = $1) RETURNING id`, [id.guru]);
    const hari = async () => [...new Set((await kal('siswaa')).filter((x) => x.tipe === 'kelas').map((x) => new Date(x.tanggal).getUTCDay()))].sort();
    expect(await hari()).toEqual([1, 3]);
    // dua baris jadwal (Senin dan Rabu) dengan level, guru, dan jam yang sama = satu kelas
    const kelas = (await kal('admin')).filter((x) => x.tipe === 'kelas');
    expect(new Set(kelas.map((x) => x.kunci)).size).toBe(2);
    expect(kelas.find((x) => x.guru === 'Pengajar Melati')).toMatchObject({ level: 'Beginner', ruang: 'A1', jam: '09:00-10:00', program: { kode: 'inggris' } });
    await db.query(`INSERT INTO enrollment_jadwal (enrollment_id, jadwal_id) SELECT e.id, $1 FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE s.user_id = $2`, [baru, id.siswaa]);
    expect(await hari()).toEqual([3]);
    await db.query('DELETE FROM jadwal WHERE id = $1', [baru]);
  });
  it('audiens: siswa atau staf; entri lama untuk publik tetap terlihat siswa dan bisa diubah', async () => {
    await api('post', '/api/kalender/kegiatan', 'admin', isi({ judul: 'Rapat guru', jenis: 'kegiatan', audiens: 'staf' })).expect(201);
    await api('post', '/api/kalender/kegiatan', 'admin', isi({ judul: 'Open house', jenis: 'kegiatan', audiens: 'publik' })).expect(400);
    const [lama] = await db.query(`INSERT INTO kegiatan (judul, jenis, tanggal_mulai, tanggal_selesai, audiens) VALUES ('Open day', 'kegiatan', '2027-01-20', '2027-01-20', 'publik') RETURNING id`);
    await api('patch', `/api/kalender/kegiatan/${lama.id}`, 'admin', { judul: 'Open house' }).expect(204);
    const judul = (x: any[]) => x.filter((i) => i.tipe !== 'kelas').map((i) => i.judul).sort();
    expect(judul(await kal('siswaa'))).toEqual(['Libur semester', 'Open house']);
    expect(judul(await kal('guru'))).toEqual(['Libur semester', 'Open house', 'Rapat guru']);
  });
  it('disembunyikan: kelas kembali masuk; hanya SA dan Admin yang menghapus', async () => {
    await api('patch', `/api/kalender/kegiatan/${libur}`, 'guru', { aktif: false }).expect(403);
    await api('patch', `/api/kalender/kegiatan/${libur}`, 'admin', { aktif: false }).expect(204);
    const s = await kal('siswaa');
    expect(s.some((x) => x.id === libur)).toBe(false);
    expect(s.filter((x) => x.libur)).toEqual([]);
    expect((await kal('admin')).find((x) => x.id === libur).aktif).toBe(false);
    await api('delete', `/api/kalender/kegiatan/${libur}`, 'staff').expect(403);
    await api('delete', `/api/kalender/kegiatan/${libur}`, 'admin').expect(204);
    await api('delete', `/api/kalender/kegiatan/${libur}`, 'sa').expect(404);
  });
  it('HR & Keuangan membaca kelas dan ujian semua program, tanpa alasan guru berhalangan dan tanpa bisa mengubah', async () => {
    await db.query(`INSERT INTO pertemuan (jadwal_id, tanggal, guru_pengganti_id, alasan)
      SELECT j.id, '2027-01-18', (SELECT id FROM guru WHERE nama = 'Pengajar Mawar'), 'Rahasia sakit' FROM jadwal j JOIN guru g ON g.id = j.guru_id WHERE g.nama = 'Pengajar Melati'`);
    await db.query(`INSERT INTO ujian (nama, jenis, program_id, tanggal) SELECT 'Ujian ' || code, 'ujian', id, '2027-01-20' FROM programs WHERE code IN ('inggris', 'coding')`);
    const res = (await api('get', `/api/kalender?${JAN}`, 'hr').expect(200)).body;
    const kelas = res.items.filter((x: any) => x.tipe === 'kelas');
    expect(kelas).toHaveLength(8);
    expect(kelas.find((x: any) => x.pengecualian === 'diganti').catatan).toBe('Digantikan Pengajar Mawar');
    expect(res.items.filter((x: any) => x.tipe === 'ujian').map((x: any) => x.judul).sort()).toEqual(['Ujian coding', 'Ujian inggris']);
    expect(JSON.stringify(res)).not.toMatch(/Rahasia|Murid/);
    expect([res.canWrite, res.canDelete]).toEqual([false, false]);
    await api('post', '/api/kalender/kegiatan', 'hr', isi()).expect(403);
    await api('get', '/api/master/jadwal', 'hr').expect(403);
    expect((await kal('guru')).filter((x) => x.tipe === 'ujian').map((x) => x.judul)).toEqual(['Ujian inggris']); // guru tetap hanya kelasnya
  });
  it('rentang dibatasi', async () => {
    await api('get', '/api/kalender?dari=2027-01-01&sampai=2027-12-31', 'sa').expect(400);
    await api('get', '/api/kalender', 'sa').expect(400);
  });
});

describe('pencarian mengikuti hak akses', () => {
  it('butuh login dan minimal 2 huruf', async () => {
    await request(app).get('/api/cari?q=melati').expect(401);
    await api('get', '/api/cari?q=a', 'sa').expect(400);
  });
  it('nama siswa yang salah ketik tetap ditemukan, dengan batas data yang sama', async () => {
    expect((await cari('admin', 'melaty')).siswa.map((x: any) => x.judul)).toEqual(['Murid Melati']);
    expect((await cari('admin', 'murit melaty')).siswa.map((x: any) => x.judul)).toEqual(['Murid Melati']);
    expect((await cari('admin', 'zzzzzz')).siswa ?? []).toEqual([]);
    expect((await cari('gurub', 'melaty')).siswa ?? []).toEqual([]);
    expect((await cari('siswaa', 'melaty')).siswa ?? []).toEqual([]);
  });
  it('Admin/SA menemukan siswa, guru, jadwal, dan tagihan; akun juga', async () => {
    const r = await cari('admin', 'melati');
    expect(r.siswa[0].judul).toBe('Murid Melati'); expect(r.guru).toHaveLength(1); expect(r.jadwal).toHaveLength(1); expect(r.tagihan[0].kunci).toBe('INV-Melati');
    expect((await cari('sa', 'siswab@x')).access).toHaveLength(1);
    expect((await cari('admin', 'siswab@x')).access).toHaveLength(1);
    const j = await api('get', `/api/master/jadwal?q=${encodeURIComponent(r.jadwal[0].kunci)}`, 'admin').expect(200);
    expect(j.body.items.map((x: any) => x.id)).toEqual([r.jadwal[0].id]); // kunci membuka baris yang sama di halamannya
  });
  it('Guru hanya siswa dan jadwal kelasnya, tanpa tagihan, pendaftaran, atau akun', async () => {
    const a = await cari('guru', 'melati'), b = await cari('guru', 'mawar');
    expect(a.siswa).toHaveLength(1); expect(a.jadwal).toHaveLength(1);
    expect(b.siswa).toBeUndefined(); expect(b.jadwal).toBeUndefined();
    for (const x of [a, b]) for (const k of ['tagihan', 'registrasi', 'access']) expect(x[k]).toBeUndefined();
  });
  it('Staff dan Principal tidak melihat akun; Principal melihat pendaftaran, Guru tidak', async () => {
    await db.query(`INSERT INTO registrasi (kode, nama, tgl_lahir, email) VALUES ('REG-UJI', 'Calon Melati', '2000-01-01', 'calon@x.id')`);
    expect((await cari('staff', 'melati')).registrasi).toHaveLength(1);
    expect((await cari('principal', 'melati')).registrasi).toHaveLength(1);
    expect((await cari('guru', 'melati')).registrasi).toBeUndefined();
    for (const w of ['staff', 'principal']) expect((await cari(w, 'akun')).access).toBeUndefined();
  });
  it('Siswa hanya menemukan tagihannya sendiri, tidak pernah data siswa atau guru', async () => {
    expect((await cari('siswaa', 'buku')).tagihan.map((x: any) => x.kunci)).toEqual(['INV-Melati']);
    const r = await cari('siswaa', 'mawar');
    expect(Object.keys(r)).toEqual([]);
    expect(Object.keys(await cari('siswaa', 'melati'))).toEqual(['tagihan']);
  });
  it('karakter % dianggap teks biasa', async () => {
    expect(await cari('sa', '%%')).toEqual({});
  });
  it('pencarian dan kalender tidak terbuka untuk pengunjung yang belum login', async () => {
    await request(app).get('/api/public/cari?q=zeta').expect(404);
    await request(app).get(`/api/public/kalender?${JAN}`).expect(404);
    await request(app).get(`/api/kalender?${JAN}`).expect(401);
  });
});
