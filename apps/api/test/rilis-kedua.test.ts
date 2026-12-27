import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { peranAlert, type Role } from '@ecc/shared';
import { addUser, bearer, loginAs, setup } from './helpers';

/**
 * Ujian per kelas, persetujuan data, alert, dashboard koordinator, dan unduhan.
 * Level A punya dua kelas: kelas gi (Senin dan Kamis pola dua baris jadwal) berisi Ana dan Budi, kelas g2 berisi Cici. Level B sesudahnya (urutan) berisi Dodi.
 */
let ctx: Awaited<ReturnType<typeof setup>>;
const t: Record<string, string> = {}, uid: Record<string, string> = {}, s: Record<string, string> = {}, j: Record<string, string> = {}, buku: Record<string, string> = {};
let prog = 0, bimbel = 0, A = '', B = '', X = '';
const api = (m: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, who: string, body?: object) => { const r = (request(ctx.app) as any)[m]('/api' + url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const one = async (sql: string, a: unknown[] = []) => (await ctx.db.query<any>(sql, a))[0];
const geser = (n: number) => new Date(Date.now() + 7 * 36e5 + n * 864e5).toISOString().slice(0, 10);
const alert = async (who: string, jenis?: string) => ((await api('get', '/alert', who).expect(200)).body.items as any[]).filter((x) => !jenis || x.jenis === jenis);
const isiUjian = (x: object = {}) => ({ nama: 'Ujian Kelas', jenis: 'ujian', program_id: prog, level_id: A, tanggal: geser(20), jam_mulai: '19:00', jam_selesai: '20:00', ...x });
const buatUjian = async (x: object = {}) => (await api('post', '/akademik/ujian', 'kp', isiUjian(x)).expect(201)).body.id as string;

beforeAll(async () => {
  ctx = await setup();
  const { db } = ctx;
  prog = (await one(`SELECT id FROM programs WHERE code = 'inggris'`)).id; bimbel = (await one(`SELECT id FROM programs WHERE code = 'bimbel'`)).id;
  await db.query(`UPDATE levels SET status = 'inactive' WHERE program_id = $1`, [prog]);
  const level = async (n: string, u: number, p = prog) => (await one(`INSERT INTO levels (program_id, nama, urutan, status) VALUES ($1,$2,$3,'approved') RETURNING id`, [p, n, u])).id as string;
  A = await level('Level A', 101); B = await level('Level B', 102); X = await level('Level X', 900, bimbel);
  const peran: Record<string, Role> = { sa: 'SA', admin: 'Admin', principal: 'Principal', kp: 'KoorProgram', kpb: 'KoorProgram', kl: 'KoorLevel', front: 'FrontOffice', hr: 'HRKeuangan', staff: 'Staff', gi: 'Guru', g2: 'Guru', ana: 'Siswa', budi: 'Siswa', cici: 'Siswa', dodi: 'Siswa' };
  for (const [k, r] of Object.entries(peran)) uid[k] = await addUser(db, { email: `${k}@x.id`, roles: [r], name: k });
  await db.query('INSERT INTO user_program (user_id, program_id) VALUES ($1,$2),($3,$4)', [uid.kp, prog, uid.kpb, bimbel]);
  await db.query('INSERT INTO user_level (user_id, level_id) VALUES ($1,$2)', [uid.kl, A]);
  await Promise.all(Object.keys(peran).map(async (k) => { t[k] = (await loginAs(ctx.app, `${k}@x.id`)).token; }));
  const ruang = (await one(`INSERT INTO ruang (kode) VALUES ('R1') RETURNING id`)).id;
  for (const [k, gu, lv, geserHari, jam] of [['gi1', 'gi', A, -7, '13:00'], ['gi2', 'gi', A, -4, '13:00'], ['g2', 'g2', A, -7, '15:00'], ['b', 'g2', B, -5, '10:00']] as const) {
    const g = (await one(`INSERT INTO guru (nama, email, status, user_id, program_ids) VALUES ($1,$2,'approved',$3,$4) ON CONFLICT DO NOTHING RETURNING id`, [`Guru ${gu}`, `${gu}@x.id`, uid[gu], [prog]]).catch(() => null)) ?? await one('SELECT id FROM guru WHERE user_id = $1', [uid[gu]]);
    j[k] = (await one(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,$5,$6::time,$6::time + interval '1 hour',$7,$8,'approved') RETURNING id`,
      [prog, lv, g.id, ruang, new Date(geser(geserHari)).getUTCDay() || 7, jam, geser(-100), geser(200)])).id;
  }
  for (const [n, lv, ks] of [['ana', A, ['gi1', 'gi2']], ['budi', A, ['gi1', 'gi2']], ['cici', A, ['g2']], ['dodi', B, ['b']]] as const) {
    s[n] = (await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, hp, user_id, created_at) VALUES ($1,$2,'2000-01-01',$3,'0812345678',$4, now() - interval '400 days') RETURNING id`, [`E-${n}`, n, `${n}@x.id`, uid[n]])).id;
    const e = (await one('INSERT INTO enrollment (siswa_id, program_id, level_id, mulai) VALUES ($1,$2,$3,$4) RETURNING id', [s[n], prog, lv, geser(-90)])).id;
    for (const k of ks) await db.query('INSERT INTO enrollment_jadwal (enrollment_id, jadwal_id) VALUES ($1,$2)', [e, j[k]]);
  }
  for (const [k, lv, p, stok] of [['a', A, prog, 50], ['b', B, prog, 1], ['x', X, bimbel, 50]] as const)
    buku[k] = (await one(`INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, status, program_id, level_id) VALUES ($1,'Uji',50000,30000,$2,'approved',$3,$4) RETURNING id`, [`Buku ${k}`, stok, p, lv])).id;
});

describe('ujian untuk kelas tertentu', () => {
  let id = '';
  it('kelas ditampilkan per guru dan jam, dua hari jadi satu; hanya untuk yang mengelola program itu', async () => {
    const k = (await api('get', `/akademik/ujian-kelas?level_id=${A}`, 'kp').expect(200)).body.items;
    expect(k.map((x: any) => [x.guru, x.jadwal_ids.length, x.siswa])).toEqual([['Guru g2', 1, 1], ['Guru gi', 2, 2]]);
    await api('get', `/akademik/ujian-kelas?level_id=${A}`, 'kpb').expect(404);
    for (const w of ['kl', 'gi', 'front']) await api('get', `/akademik/ujian-kelas?level_id=${A}`, w).expect(403);
    await api('get', `/akademik/ujian-kelas?level_id=${A}`, 'ana').expect(404);
  });
  it('kelas dari level lain, tanpa level, atau tidak ada ditolak dengan pesan di isian kelas', async () => {
    for (const x of [{ jadwal_ids: [j.b] }, { level_id: null, jadwal_ids: [j.gi1] }, { jadwal_ids: ['00000000-0000-4000-8000-000000000000'] }])
      expect((await api('post', '/akademik/ujian', 'kp', isiUjian(x)).expect(400)).body.error.details.jadwal_ids).toBeTruthy();
  });
  it('peserta, guru, siswa, dan kalender mengikuti kelasnya', async () => {
    id = await buatUjian({ jadwal_ids: [j.gi1, j.gi2] });
    const calon = async () => (await api('get', `/akademik/ujian/${id}/calon`, 'kp').expect(200)).body.items.map((x: any) => x.nama);
    expect(await calon()).toEqual(['ana', 'budi']);
    await api('get', `/akademik/ujian/${id}/calon`, 'kpb').expect(404);
    await api('post', `/akademik/ujian/${id}/peserta`, 'kp', { siswa_ids: [s.ana, s.cici] }).expect(400);
    const lihat = async (w: string) => (await api('get', '/akademik/ujian', w).expect(200)).body.items.some((x: any) => x.id === id);
    const kal = async (w: string) => (await api('get', `/kalender?dari=${geser(15)}&sampai=${geser(25)}`, w).expect(200)).body.items.some((x: any) => x.id === `ujian:${id}`);
    // daftar ujian terbuka untuk semua guru; kalendernya hanya kelas sendiri
    expect(await Promise.all(['ana', 'cici', 'dodi', 'gi', 'g2', 'kl', 'kpb'].map(lihat))).toEqual([true, false, false, true, true, true, false]);
    expect(await Promise.all(['ana', 'cici', 'dodi', 'gi', 'g2', 'kl', 'kpb'].map(kal))).toEqual([true, false, false, true, false, true, false]);
    await api('post', `/akademik/ujian/${id}/peserta`, 'kp', { siswa_ids: [s.ana, s.budi] }).expect((r: any) => expect(r.status).toBeLessThan(300));
    expect(await calon()).toEqual([]);
  });
  it('mengubah kelas tersimpan; mengganti level mengembalikan ke semua kelas; peserta lama tetap melihat', async () => {
    const u = async () => (await api('get', '/akademik/ujian', 'kp')).body.items.find((x: any) => x.id === id);
    expect((await u()).kelas).toBe('Guru gi 13:00');
    await api('patch', `/akademik/ujian/${id}`, 'kp', { jadwal_ids: [j.g2] }).expect(204);
    expect((await u()).jadwal_ids).toEqual([j.g2]);
    expect((await api('get', '/akademik/ujian', 'ana')).body.items.some((x: any) => x.id === id)).toBe(true);
    await api('patch', `/akademik/ujian/${id}`, 'kp', { nama: 'Ujian Kelas Baru' }).expect(204);
    expect((await u()).jadwal_ids).toEqual([j.g2]);
    await api('patch', `/akademik/ujian/${id}`, 'kp', { level_id: B }).expect(204);
    expect((await u())).toMatchObject({ jadwal_ids: [], kelas: null });
    await api('patch', `/akademik/ujian/${id}`, 'kp', { aktif: false }).expect(204);
  });
  it('ruang hanya dikecualikan untuk kelas yang diujikan', async () => {
    const ruang = (await one(`SELECT id FROM ruang WHERE kode = 'R1'`)).id;
    const x = { tanggal: geser(21), jam_mulai: '13:00', jam_selesai: '14:00', ruang_id: ruang };
    await api('post', '/akademik/ujian', 'kp', isiUjian({ ...x, jadwal_ids: [j.g2] })).expect(409);
    const u = await buatUjian({ ...x, jadwal_ids: [j.gi1] });
    await api('patch', `/akademik/ujian/${u}`, 'kp', { jadwal_ids: [j.g2] }).expect(409);
    await api('patch', `/akademik/ujian/${u}`, 'kp', { aktif: false }).expect(204);
  });
});

describe('data pendaftaran dan persetujuan', () => {
  const isi = (email: string, x: object = {}) => ({ nama: 'Pendaftar Baru', alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email, hp: '081200000000', programs: [{ program_id: prog, level_id: A }], metode: 'tunai', ...x });
  it('persetujuan wajib di portal dan web, dan tercatat caranya', async () => {
    expect((await api('post', '/registrasi', 'front', isi('p1@x.id')).expect(400)).body.error.details.setuju).toBeTruthy();
    const { id } = (await api('post', '/registrasi', 'front', isi('p1@x.id', { setuju: true, asal_info: 'Media sosial', tujuan_kursus: '' })).expect(201)).body;
    expect((await api('get', `/registrasi/${id}`, 'front').expect(200)).body.item).toMatchObject({ setuju_cara: 'lisan', setuju_petugas: 'front', setuju_nama: 'Pendaftar Baru', setuju_promosi: false, asal_info: 'Media sosial', tujuan_kursus: null });
    const web = (x: object) => request(ctx.app).post('/api/public/registrasi').send(isi('p2@x.id', { password: 'kopi-pagi-hujan', tgl_lahir: geser(-3650), wali_nama: 'Ibu Wali', wali_hp: '081211112222', wali_hubungan: 'Orang tua', ...x }));
    await web({}).expect(400);
    await web({ setuju: true, asal_info: 'Ngarang' }).expect(400);
    const w = (await web({ setuju: true, setuju_promosi: true, kelas_sekolah: '5 SD', sekolah: 'SDN 1' }).expect(201)).body;
    const r = await one('SELECT id FROM registrasi WHERE kode = $1', [w.kode]);
    expect((await api('get', `/registrasi/${r.id}`, 'front')).body.item).toMatchObject({ setuju_cara: 'formulir', setuju_petugas: null, setuju_nama: 'Ibu Wali', setuju_promosi: true, kelas_sekolah: '5 SD' });
    await api('post', `/registrasi/${r.id}/decide`, 'admin', { decision: 'approve', waive: true, jadwal: [{ program_id: prog, jadwal_ids: [] }], buku: [] }).expect(204);
    expect(await one(`SELECT kelas_sekolah, setuju_promosi, setuju_promosi_at IS NOT NULL AS dicatat FROM siswa WHERE email = 'p2@x.id'`)).toEqual({ kelas_sekolah: '5 SD', setuju_promosi: true, dicatat: true });
    await ctx.db.query(`UPDATE siswa SET status = 'inactive' WHERE email = 'p2@x.id'`);
  });
  it('siswa mengatur izin promosinya sendiri, tidak milik siswa lain; data lain tetap lewat pengajuan', async () => {
    await api('put', `/siswa/${s.ana}/promosi`, 'ana', { setuju: true }).expect(204);
    expect((await api('get', '/siswa-perubahan/saya', 'ana')).body.siswa.setuju_promosi).toBe(true);
    await api('put', `/siswa/${s.budi}/promosi`, 'ana', { setuju: true }).expect(404);
    for (const w of ['gi', 'kl', 'principal']) await api('put', `/siswa/${s.ana}/promosi`, w, { setuju: false }).expect(403);
    await api('put', `/siswa/${s.ana}/promosi`, 'staff', { setuju: false }).expect(204);
    await api('patch', `/siswa/${s.ana}`, 'staff', { alamat: 'Jl. Baru', tujuan_kursus: 'Pekerjaan' }).expect(204);
    await api('patch', `/siswa/${s.ana}`, 'staff', { setuju_promosi: true }).expect(400);
    await api('post', '/siswa-perubahan', 'ana', { kelas_sekolah: '2 SMA' }).expect(201);
  });
});

describe('unduhan', () => {
  it('siswa: hanya SA dan Admin, tanpa kontak, dan tercatat', async () => {
    for (const w of ['principal', 'kp', 'kl', 'gi', 'front', 'staff', 'hr', 'ana']) await api('get', '/siswa/unduh', w).expect(403);
    const d = (await api('get', '/siswa/unduh?status=active&q=ana', 'admin').expect(200)).body.items;
    expect(d).toEqual([{ no_induk: 'E-ana', nama: 'ana', status: 'active', program_aktif: expect.stringContaining('Level A') }]);
    expect(await one(`SELECT actor_id, meta->>'baris' AS n FROM audit_logs WHERE action = 'unduh_siswa'`)).toEqual({ actor_id: uid.admin, n: '1' });
    expect((await api('get', '/siswa?pageSize=500', 'front')).body.pageSize).toBe(50);
  });
  it('tagihan: koordinator hanya programnya, Front Office tidak', async () => {
    await ctx.db.query(`INSERT INTO tagihan (nomor, siswa_id, jenis, program_id, deskripsi, jumlah_kotor, jumlah, jatuh_tempo) VALUES ('U-1',$1,'lainnya',$2,'Ing',1000,1000,$4),('U-2',$1,'lainnya',$3,'Bim',1000,1000,$4)`, [s.dodi, prog, bimbel, geser(3)]);
    for (const w of ['front', 'staff', 'kl', 'gi', 'dodi']) await api('get', '/keuangan/tagihan/unduh', w).expect(403);
    const no = async (w: string) => (await api('get', '/keuangan/tagihan/unduh?jenis=lainnya', w).expect(200)).body.items.map((x: any) => x.nomor).sort();
    expect(await no('hr')).toEqual(['U-1', 'U-2']); expect(await no('kp')).toEqual(['U-1']); expect(await no('kpb')).toEqual(['U-2']);
    await api('post', '/dashboard/principal/unduh', 'admin', { bulan: geser(0).slice(0, 7), cara: 'csv' }).expect(204);
    await api('post', '/dashboard/principal/unduh', 'kp', { bulan: geser(0).slice(0, 7), cara: 'csv' }).expect(403);
  });
});

describe('alert', () => {
  it('buku level berikutnya yang kurang untuk ujian; siswa yang sudah membeli tidak dihitung; try out dan ujian jauh tidak', async () => {
    expect(await alert('kp', 'buku_ujian')).toEqual([]);
    expect((await alert('kp', 'stok_buku')).map((x) => x.teks)).toEqual(['Stok buku tinggal 1: Buku b.']);
    const id = await buatUjian({ jadwal_ids: [j.gi1, j.gi2] });
    const [x, ...lain] = await alert('kp', 'buku_ujian');
    expect(lain).toEqual([]); expect(x.teks).toContain('Buku kurang 1: Buku b, stok 1 untuk 2 siswa');
    expect(await alert('kp', 'stok_buku')).toEqual([]); // buku yang sama tidak muncul dua kali
    expect(await alert('kpb', 'buku_ujian')).toEqual([]); expect(await alert('admin', 'buku_ujian')).toHaveLength(1);
    await ctx.db.query(`INSERT INTO tagihan (nomor, siswa_id, jenis, buku_id, qty, deskripsi, jumlah_kotor, jumlah, jatuh_tempo) VALUES ('U-B',$1,'buku',$2,1,'Buku b',50000,50000,$3)`, [s.ana, buku.b, geser(5)]);
    expect(await alert('kp', 'buku_ujian')).toEqual([]);
    await api('patch', `/akademik/ujian/${id}`, 'kp', { jadwal_ids: [] }).expect(204); // semua kelas: budi dan cici
    expect((await alert('kp', 'buku_ujian'))[0].teks).toContain('untuk 2 siswa');
    await api('patch', `/akademik/ujian/${id}`, 'kp', { tanggal: geser(40) }).expect(204);
    expect(await alert('kp', 'buku_ujian')).toEqual([]);
    await api('patch', `/akademik/ujian/${id}`, 'kp', { tanggal: geser(3) }).expect(204);
    expect((await alert('kp', 'ujian_siap')).map((y) => y.teks)).toEqual([expect.stringContaining('belum ada peserta dan ruangnya')]);
    await api('patch', `/akademik/ujian/${id}`, 'kp', { aktif: false }).expect(204);
    expect(await alert('kp', 'ujian_siap')).toEqual([]);
  });
  it('siswa sering tidak masuk hanya untuk level yang dipegang, dan hilang setelah masuk', async () => {
    const absen = (n: string, k: string, tgl: number, st: string) => ctx.db.query('INSERT INTO absensi (jadwal_id, siswa_id, tanggal, status) VALUES ($1,$2,$3,$4)', [j[k], s[n], geser(tgl), st]);
    for (const [n, k] of [['ana', 'gi1'], ['budi', 'gi1'], ['dodi', 'b']] as const) { await absen(n, k, k === 'b' ? -12 : -14, 'sakit'); await absen(n, k, k === 'b' ? -5 : -7, 'alpa'); }
    await absen('budi', 'gi2', -4, 'hadir');
    expect((await alert('kl')).map((x) => x.teks)).toEqual(['ana (Bahasa Inggris Level A) tidak masuk 2 kali berturut-turut.']);
    expect(await alert('kp', 'siswa_absen')).toEqual([]); // bukan penerimanya
    const d = async () => (await api('get', '/dashboard/koordinator', 'kp').expect(200)).body.absen;
    expect(await d()).toEqual({ batas: 3, items: [] });
    await absen('ana', 'gi2', -4, 'izin');
    expect((await d()).items.map((x: any) => [x.nama, x.berturut])).toEqual([['ana', 3]]);
    await api('put', '/alert/angka', 'kp', { absen_beruntun: 2, nilai_turun: 1 }).expect(403);
    await api('put', '/alert/angka', 'admin', { absen_beruntun: 1, nilai_turun: 1 }).expect(400);
    await api('put', '/alert/angka', 'admin', { absen_beruntun: 2, nilai_turun: 1 }).expect(204);
    expect((await d()).items.map((x: any) => x.nama)).toEqual(['ana', 'dodi']);
    expect((await api('get', '/dashboard/koordinator', 'kl')).body.absen.items.map((x: any) => x.nama)).toEqual(['ana']);
  });
  it('jadwal berakhir digabung per kelas dan hilang bila sudah ada lanjutannya', async () => {
    await ctx.db.query('UPDATE jadwal SET tanggal_selesai = $1 WHERE id = ANY($2::uuid[])', [geser(10), [j.gi1, j.gi2]]);
    expect(await alert('kp', 'jadwal_berakhir')).toHaveLength(1); expect(await alert('staff', 'jadwal_berakhir')).toHaveLength(1); expect(await alert('kpb', 'jadwal_berakhir')).toEqual([]);
    await ctx.db.query('UPDATE jadwal SET tanggal_selesai = $1 WHERE id = $2', [geser(200), j.gi2]);
    expect(await alert('kp', 'jadwal_berakhir')).toEqual([]);
    await ctx.db.query('UPDATE jadwal SET tanggal_selesai = $1 WHERE id = $2', [geser(200), j.gi1]);
  });
  it('level tanpa koordinator ke SA dan Admin; kiriman lama ke Front Office, merah', async () => {
    const teks = (await alert('admin', 'tanpa_koordinator')).map((x) => x.teks).join('\n');
    expect(teks).toContain('18 level belum punya Koordinator Level: Bahasa Inggris 1, Bimbel 14, Coding 3.'); expect(teks).toContain('Program Coding belum punya Koordinator Program.'); expect(teks).not.toContain('Program Bimbel');
    expect(await alert('front')).toEqual([]);
    await ctx.db.query(`UPDATE registrasi SET created_at = now() - interval '3 days' WHERE email = 'p1@x.id'`);
    expect(await alert('front')).toEqual([expect.objectContaining({ penting: true, teks: '1 pendaftaran menunggu lebih dari 2 hari.' })]);
    for (const w of ['principal', 'hr', 'gi']) expect(await alert(w)).toEqual([]);
    await api('get', '/alert', 'ana').expect(403);
  });
  it('aturan diatur SA dan Admin; angka dan peran diperiksa', async () => {
    for (const w of ['principal', 'kp', 'kl', 'front', 'staff']) { await api('get', '/alert/aturan', w).expect(403); await api('post', '/alert/aturan', w, { jenis: 'stok_buku', batas: 9, peran: ['Admin'] }).expect(403); }
    const buat = (x: object) => api('post', '/alert/aturan', 'admin', { jenis: 'stok_buku', batas: 60, peran: ['Principal'], ...x });
    await buat({ batas: null }).expect(400); await buat({ batas: 0 }).expect(400); await buat({ peran: [] }).expect(400); await buat({ jenis: 'ngarang' }).expect(400);
    await buat({ jenis: 'menunggu_lama', batas: 2, peran: ['Guru'] }).expect(400); // guru tidak boleh melihat pendaftaran
    expect(await alert('principal')).toEqual([]);
    const { id } = (await buat({}).expect(201)).body;
    expect((await alert('principal')).length).toBeGreaterThanOrEqual(3);
    await api('patch', `/alert/aturan/${id}`, 'admin', { aktif: false }).expect(204); expect(await alert('principal')).toEqual([]);
    await api('patch', `/alert/aturan/${id}`, 'sa', { aktif: true, batas: 1 }).expect(204); expect(await alert('principal')).toEqual([]);
    await api('delete', `/alert/aturan/${id}`, 'admin').expect(204); await api('delete', `/alert/aturan/${id}`, 'admin').expect(404);
    expect(peranAlert('menunggu_lama')).not.toContain('Guru'); expect(peranAlert('tanpa_koordinator')).toEqual(['SA', 'Admin']);
  });
});

describe('dashboard koordinator', () => {
  it('jumlah siswa yang belum lunas tanpa nominal, sebatas program atau level', async () => {
    const [cf] = await ctx.db.query<any>(`INSERT INTO tagihan (nomor, siswa_id, jenis, program_id, deskripsi, jumlah_kotor, jumlah, jatuh_tempo) VALUES ('C-1',$1,'course_fee',$3,'CF',300000,300000,$4),('C-2',$2,'course_fee',$3,'CF',300000,300000,$4) RETURNING id`, [s.ana, s.budi, prog, geser(-1)]);
    await ctx.db.query(`INSERT INTO pembayaran (tagihan_id, jumlah, metode, tanggal) VALUES ($1,300000,'tunai',$2)`, [cf.id, geser(0)]);
    const r = (await api('get', '/dashboard/koordinator', 'kp').expect(200)).body;
    expect(r.belum_bayar.map((x: any) => [x.level, x.course_fee, x.buku])).toEqual([['Level A', { belum: 1, dari: 2 }, { belum: 1, dari: 1 }], ['Level B', { belum: 0, dari: 0 }, { belum: 0, dari: 0 }]]);
    expect(JSON.stringify(r)).not.toContain('300000');
    expect((await api('get', '/dashboard/koordinator', 'kl')).body.belum_bayar.map((x: any) => x.level)).toEqual(['Level A']);
    expect((await api('get', '/dashboard/koordinator', 'kpb')).body.belum_bayar).toEqual([]);
    for (const w of ['admin', 'front', 'staff', 'gi', 'hr', 'ana']) await api('get', '/dashboard/koordinator', w).expect(403);
  });
  it('nilai turun dibanding tahun lalu, atau 3 bulan sebelumnya bila belum ada', async () => {
    const k = (await one(`INSERT INTO komponen_nilai (level_id, nama, bobot, urutan) VALUES ($1,'Ulangan harian',100,1) RETURNING id`, [A])).id;
    await api('put', '/akademik/nilai', 'admin', { level_id: A, rows: [{ siswa_id: s.ana, komponen_id: k, nilai: 70 }] }).expect(204);
    await api('put', '/akademik/nilai', 'admin', { level_id: A, rows: [{ siswa_id: s.ana, komponen_id: k, nilai: 72 }] }).expect(204);
    const nilai = async (w = 'kp') => (await api('get', '/dashboard/koordinator', w).expect(200)).body.nilai;
    expect(await nilai()).toEqual({ batas: 1, turun: [], dibandingkan: 0, tanpa_pembanding: 1 });
    const lama = (mundur: string, n: number) => ctx.db.query(`INSERT INTO nilai_bulanan (siswa_id, komponen_id, bulan, nilai) VALUES ($1,$2,(date_trunc('month', now() AT TIME ZONE 'Asia/Jakarta') - $3::interval)::date,$4)`, [s.ana, k, mundur, n]);
    await lama('4 months', 80);
    expect((await nilai()).turun).toEqual([expect.objectContaining({ nama: 'Ulangan harian', ini: 72, banding: 80, dasar: 'sebelumnya', selisih: -8 })]);
    await lama('12 months', 75);
    expect((await nilai('kl')).turun).toEqual([expect.objectContaining({ banding: 75, dasar: 'tahun_lalu', selisih: -3 })]);
    await api('put', '/alert/angka', 'admin', { absen_beruntun: 3, nilai_turun: 5 }).expect(204);
    expect((await nilai())).toMatchObject({ turun: [], dibandingkan: 1 });
    expect((await nilai('kpb')).dibandingkan).toBe(0);
  });
});
