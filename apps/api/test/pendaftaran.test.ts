import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app']; let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {};
let prog = 0, coding = 0, lvBeg = '', lvLain = '', lvKosong = '', lvCoding = '', lvPlace = '';
const jd: Record<string, string> = {}; const bk: Record<string, string> = {};
const png = { nama: 'b.png', tipe: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64') };
const api = (m: 'get' | 'post' | 'put' | 'patch', url: string, who: string, body?: object) => { const r = (request(app) as any)[m](url).set(bearer(t[who]!)); return body ? r.send(body) : r; };

let nomor = 0;
const kirim = (programs: object[], extra: object = {}) => {
  const n = ++nomor;
  const email = `p${n}@x.id`;
  return { email, req: request(app).post('/api/public/registrasi').send({ nama: `Murid ${'abcdefghijklmnopqrstuvwxyz'[n % 26]}`, alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email, password: PASSWORD, metode: 'transfer', hp: '081200000000', programs, bukti: png, ...extra }) };
};
async function daftar(programs: object[], extra: object = {}) {
  const k = kirim(programs, extra);
  const r = await k.req;
  expect(r.status).toBe(201);
  const reg = (await api('get', `/api/registrasi?q=${k.email}`, 'front')).body.items[0];
  return { regId: reg.id as string, email: k.email, kode: r.body.kode as string, total: r.body.total as number };
}
const setujui = (id: string, extra: object) => api('post', `/api/registrasi/${id}/decide`, 'admin', { decision: 'approve', ...extra });
const siswaId = async (email: string) => (await api('get', `/api/siswa?q=${email}`, 'admin')).body.items[0].id as string;
const tagihanOf = async (sid: string) => (await api('get', `/api/keuangan/tagihan?siswa_id=${sid}&pageSize=50`, 'front')).body.items as any[];
const beg = (tipe?: string) => ({ program_id: prog, level_id: lvBeg, ...(tipe ? { tipe } : {}) });
const beliDua = () => ({ buku_beli: [bk.Utama, bk.Umum] });
const pilih = (...ids: string[]) => ({ jadwal: [{ program_id: prog, jadwal_ids: ids }] });

beforeAll(async () => {
  ({ app, db } = await setup());
  for (const [k, roles] of Object.entries({ admin: ['Admin'], front: ['FrontOffice'], guru: ['Guru'] })) {
    await addUser(db, { email: `${k}@x.id`, roles: roles as any });
    t[k] = (await loginAs(app, `${k}@x.id`)).token;
  }
  const pr = (await request(app).get('/api/public/info')).body;
  prog = pr.programs.find((p: any) => p.code === 'inggris').id;
  coding = pr.programs.find((p: any) => p.code === 'coding').id;
  const lv = (p: number, n: string) => pr.levels.find((l: any) => l.program_id === p && l.nama === n).id;
  lvBeg = lv(prog, 'Beginner'); lvLain = lv(prog, 'Elementary'); lvKosong = lv(prog, 'Advanced'); lvPlace = lv(prog, 'Placement Test'); lvCoding = lv(coding, 'Dasar');
  await api('put', '/api/registrasi/settings/all', 'admin', { biaya_registrasi: 100000, info_pembayaran: '' }).expect(204);
  for (const [tipe, harga] of [['bulanan', 300000], ['paket4plus', 250000]] as const) await api('put', '/api/keuangan/tarif', 'admin', { program_id: prog, level_id: null, tipe, harga }).expect(204);
  for (const [judul, harga, level] of [['Utama', 50000, lvBeg], ['Latihan', 20000, lvBeg], ['Utama Lain', 70000, lvLain], ['Umum', 10000, null]] as const)
    bk[judul] = (await db.query<{ id: string }>(`INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, program_id, level_id, status) VALUES ($1,'P',$2,1000,10,$3,$4,'approved') RETURNING id`, [judul, harga, prog, level]))[0]!.id;
  const [g] = await db.query<{ id: string }>(`INSERT INTO guru (nama, email, status, user_id) VALUES ('Bu Guru','guru@x.id','approved',(SELECT id FROM users WHERE email='guru@x.id')) RETURNING id`);
  const [besar] = await db.query<{ id: string }>(`INSERT INTO ruang (kode, kapasitas) VALUES ('A1', 30) RETURNING id`);
  const [kecil] = await db.query<{ id: string }>(`INSERT INTO ruang (kode, kapasitas) VALUES ('K1', 1) RETURNING id`);
  for (const [nama, p, l, ruang, hari, mulai, selesai, sampai, status] of [
    ['senin', prog, lvBeg, besar!.id, 1, '09:00', '10:00', '2099-12-31', 'approved'], ['kecil', prog, lvBeg, kecil!.id, 2, '09:00', '10:00', '2099-12-31', 'approved'],
    ['usai', prog, lvBeg, besar!.id, 3, '09:00', '10:00', '2026-01-31', 'approved'], ['draft', prog, lvBeg, besar!.id, 4, '09:00', '10:00', '2099-12-31', 'draft'],
    ['lain', prog, lvLain, besar!.id, 5, '09:00', '10:00', '2099-12-31', 'approved'], ['coding', coding, lvCoding, kecil!.id, 1, '09:30', '10:30', '2099-12-31', 'approved'],
  ] as const)
    jd[nama] = (await db.query<{ id: string }>(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,'2026-01-01',$8,$9) RETURNING id`, [p, l, g!.id, ruang, hari, mulai, selesai, sampai, status]))[0]!.id;
});

describe('jadwal saat persetujuan', () => {
  it('hanya menawarkan jadwal aktif di level yang dipilih; wajib dipilih atau ditunda secara eksplisit', async () => {
    const d = await daftar([beg()]);
    const rk = (await api('get', `/api/registrasi/${d.regId}/ringkasan`, 'admin')).body;
    expect(rk.items[0].jadwal.map((j: any) => j.id)).toEqual([jd.senin, jd.kecil]);
    expect(rk.items[0].jadwal[0]).toMatchObject({ guru: 'Bu Guru', ruang: 'A1', kapasitas: 30, terisi: 0, jam_mulai: '09:00' });
    const r = await setujui(d.regId, {}).expect(400);
    expect(r.body.error.message).toMatch(/Pilih jadwal/);
    for (const k of ['lain', 'usai', 'draft']) await setujui(d.regId, pilih(jd[k]!)).expect(400);
    expect((await api('get', `/api/siswa?q=${d.email}`, 'admin')).body.total).toBe(0); // gagal = tidak ada yang tersimpan
    await setujui(d.regId, pilih(jd.senin!)).expect(204);
    const [n] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM enrollment_jadwal WHERE jadwal_id = $1', [jd.senin]);
    expect(n!.n).toBe(1);
  });

  it('level tanpa jadwal tetap bisa disetujui', async () => {
    const d = await daftar([{ program_id: prog, level_id: lvKosong }]);
    await setujui(d.regId, {}).expect(204);
  });

  it('jadwal penuh ditolak; jadwal dua program yang bentrok ditolak', async () => {
    const a = await daftar([beg()]);
    await setujui(a.regId, pilih(jd.kecil!)).expect(204);
    const b = await daftar([beg()]);
    expect((await setujui(b.regId, pilih(jd.kecil!)).expect(409)).body.error.message).toMatch(/penuh/);
    const c = await daftar([beg(), { program_id: coding, level_id: lvCoding }]);
    const dua = { jadwal: [{ program_id: prog, jadwal_ids: [jd.senin] }, { program_id: coding, jadwal_ids: [jd.coding] }] };
    expect((await setujui(c.regId, dua).expect(409)).body.error.message).toMatch(/bentrok/);
  });

  it('ditunda lalu dipilih di data siswa; absensi hanya memuat peserta jadwal; ganti level melepas jadwal lama', async () => {
    const d = await daftar([beg()]);
    await setujui(d.regId, pilih()).expect(204);
    const sid = await siswaId(d.email);
    const eid = (await api('get', `/api/siswa/${sid}`, 'admin')).body.enrollments[0].id;
    const roster = async (j: string, tanggal: string) => (await api('get', `/api/akademik/absensi/roster?jadwal_id=${j}&tanggal=${tanggal}&pageSize=500`, 'guru')).body.items.map((x: any) => x.siswa_id);
    expect(await roster(jd.kecil!, '2026-06-02')).toContain(sid); // belum punya jadwal: tampil di semua jadwal levelnya
    await api('put', `/api/siswa/enrollments/${eid}/jadwal`, 'guru', { jadwal_ids: [jd.senin] }).expect(403);
    await api('put', `/api/siswa/enrollments/${eid}/jadwal`, 'front', { jadwal_ids: [jd.senin] }).expect(204);
    expect((await api('get', `/api/siswa/enrollments/${eid}/jadwal`, 'front')).body.dipilih).toEqual([jd.senin]);
    expect(await roster(jd.senin!, '2026-06-01')).toContain(sid);
    expect(await roster(jd.kecil!, '2026-06-02')).not.toContain(sid);
    await api('put', '/api/akademik/absensi', 'guru', { jadwal_id: jd.kecil, tanggal: '2026-06-02', rows: [{ siswa_id: sid, status: 'hadir' }] }).expect(400);
    await api('put', '/api/akademik/absensi', 'guru', { jadwal_id: jd.senin, tanggal: '2026-06-01', rows: [{ siswa_id: sid, status: 'hadir' }] }).expect(204);
    await api('post', `/api/keuangan/enrollment/${eid}/level`, 'front', { level_id: lvLain }).expect(200);
    expect(await db.query('SELECT 1 FROM enrollment_jadwal WHERE enrollment_id = $1', [eid])).toEqual([]);
  });
});

describe('pembayaran bundling saat registrasi', () => {
  it('opsi mengikuti tarif; paket yang belum bertarif ditolak', async () => {
    const r = (await request(app).get(`/api/public/biaya?picks=${prog}:${lvBeg}`)).body;
    expect(r.items[0].opsi).toEqual([{ tipe: 'bulanan', bulan: 1, harga: 300000 }, { tipe: 'paket4', bulan: 4, harga: 1000000 }, { tipe: 'paket5', bulan: 5, harga: 1250000 }, { tipe: 'paket6', bulan: 6, harga: 1500000 }]);
    expect((await kirim([beg('paket3')]).req).status).toBe(400);
    expect((await kirim([beg('paket99')]).req).status).toBe(400);
    expect((await kirim([{ program_id: prog, level_id: lvPlace, tipe: 'paket4' }]).req).status).toBe(400);
  });

  it('paket 4 bulan: total, tagihan, dan pembayaran memakai harga paket dan menutup 4 bulan', async () => {
    const d = await daftar([beg('paket4')], beliDua());
    expect(d.total).toBe(100000 + 1000000 + 50000 + 10000);
    const st = (await request(app).post('/api/public/registrasi/status').send({ kode: d.kode, email: d.email })).body;
    expect(st).toMatchObject({ status: 'pending', total: d.total });
    await setujui(d.regId, { ...pilih(), periode: '2027-02' }).expect(204);
    const tg = await tagihanOf(await siswaId(d.email));
    expect(tg.reduce((s, x) => s + x.jumlah, 0)).toBe(d.total);
    expect(tg.every((x) => x.status === 'lunas')).toBe(true);
    const cf = tg.find((x) => x.jenis === 'course_fee');
    expect(cf).toMatchObject({ jumlah: 1000000, periode_mulai: '2027-02-01', periode_bulan: 4 });
    await api('post', '/api/keuangan/tagihan/generate-bulanan', 'front', { periode: '2027-05' }).expect(200);
    expect((await tagihanOf(await siswaId(d.email))).filter((x) => x.jenis === 'course_fee').length).toBe(1);
  });

  it('paket tidak bisa diberi diskon manual; diskon siswa hanya memotong tagihan bulanan', async () => {
    const diskon = [{ program_id: prog, nominal: 50000, alasan: 'Promo' }];
    const a = await daftar([beg('paket4')]);
    expect((await setujui(a.regId, { ...pilih(), diskon }).expect(400)).body.error.message).toMatch(/sudah termasuk diskon/);
    await setujui(a.regId, pilih()).expect(204);
    const cf = (await tagihanOf(await siswaId(a.email))).find((x) => x.jenis === 'course_fee');
    await api('post', `/api/keuangan/tagihan/${cf.id}/diskon`, 'admin', { diskon: 50000, alasan: 'x' }).expect(409);

    const b = await daftar([beg()]);
    await setujui(b.regId, { ...pilih(), periode: '2027-01', diskon, dibayar: 0 }).expect(204);
    const sid = await siswaId(b.email);
    const eid = (await api('get', `/api/siswa/${sid}`, 'admin')).body.enrollments[0].id;
    await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: sid, enrollment_id: eid, tipe: 'paket4', periode: '2027-02' }).expect(201);
    const tg = (await tagihanOf(sid)).filter((x) => x.jenis === 'course_fee');
    expect(tg.find((x) => x.periode_bulan === 1)).toMatchObject({ diskon: 50000, jumlah: 250000 });
    expect(tg.find((x) => x.periode_bulan === 4)).toMatchObject({ diskon: 0, jumlah: 1000000 });
  });

  it('tarif paket dihapus sebelum persetujuan: ditolak, tidak diam-diam tanpa course fee', async () => {
    const d = await daftar([beg('paket4')]);
    await db.query(`DELETE FROM tarif WHERE tipe = 'paket4plus'`);
    expect((await setujui(d.regId, pilih()).expect(400)).body.error.message).toMatch(/Paket 4 bulan/);
    await api('put', '/api/keuangan/tarif', 'admin', { program_id: prog, level_id: null, tipe: 'paket4plus', harga: 250000 }).expect(204);
  });
});

describe('cara bayar dan Placement Test', () => {
  it('cara bayar wajib di web dan portal; bukti tidak', async () => {
    const w = await kirim([beg()], { metode: undefined }).req;
    expect([w.status, w.body.error.details.metode]).toEqual([400, ['Pilih metode pembayaran']]);
    const isi = { nama: 'Murid Kantor', alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email: 'kantor@x.id', hp: '081200000000', programs: [beg()] };
    await api('post', '/api/registrasi', 'front', isi).expect(400);
    await api('post', '/api/registrasi', 'front', { ...isi, metode: 'tunai', dibayar: 100000, jadwal: [{ program_id: prog, jadwal_ids: [] }] }).expect(201);
  });

  it('Placement Test program lain ditolak untuk pendaftar baru; pendaftaran lama tetap bisa disetujui lalu ditetapkan levelnya', async () => {
    const [lama] = await db.query<{ id: string }>(`SELECT id FROM levels WHERE nama = 'Placement Test' AND program_id = $1`, [coding]);
    expect((await request(app).get('/api/public/info')).body.levels.filter((l: any) => l.nama === 'Placement Test').map((l: any) => l.id)).toEqual([lvPlace]);
    expect((await kirim([{ program_id: coding, level_id: lama!.id }]).req).status).toBe(400);
    const d = await daftar([{ program_id: coding, level_id: lvCoding }]);
    await db.query('UPDATE registrasi_program SET level_id = $2 WHERE registrasi_id = $1', [d.regId, lama!.id]);
    await setujui(d.regId, { jadwal: [] }).expect(204);
    const b = (await api('get', `/api/keuangan/siswa/${await siswaId(d.email)}/biaya`, 'front')).body.items[0];
    expect(b.placement).toBe(true);
    expect(b.levels.map((l: any) => l.id)).toContain(lama!.id);
    await api('post', `/api/keuangan/enrollment/${b.id}/level`, 'front', { level_id: lvCoding }).expect(200);
  });
});

describe('buku saat pendaftaran', () => {
  const buku = async (email: string) => (await tagihanOf(await siswaId(email))).filter((x) => x.jenis === 'buku');

  it('buku tanpa pilihan tidak ditagihkan, juga saat ganti level', async () => {
    const d = await daftar([beg()]);
    expect(d.total).toBe(400000);
    await setujui(d.regId, pilih()).expect(204);
    expect(await buku(d.email)).toEqual([]);
    const eid = (await api('get', `/api/siswa/${await siswaId(d.email)}`, 'admin')).body.enrollments[0].id;
    await api('post', `/api/keuangan/enrollment/${eid}/level`, 'front', { level_id: lvLain }).expect(200);
    expect(await buku(d.email)).toEqual([]);
  });

  it('pendaftaran lama tanpa catatan pilihan: buku yang dulu wajib tetap dihitung dibeli', async () => {
    const d = await daftar([beg()]);
    await db.query('DELETE FROM registrasi_buku WHERE registrasi_id = $1', [d.regId]);
    await db.query('UPDATE buku SET wajib = true WHERE id = $1', [bk.Utama]);
    expect((await request(app).post('/api/public/registrasi/status').send({ kode: d.kode, email: d.email })).body.total).toBe(450000);
    await setujui(d.regId, pilih()).expect(204);
    expect((await buku(d.email)).map((x) => x.deskripsi)).toEqual(['Buku: Utama']);
    expect((await daftar([beg()])).total).toBe(400000);
    await db.query('UPDATE buku SET wajib = false');
  });

  it('digratiskan Admin: tagihan Rp 0 dan lunas dengan alasan; tanpa alasan ditolak', async () => {
    const d = await daftar([beg()], { buku_beli: [bk.Utama, bk.Latihan, bk.Umum] });
    const keputusan = { ...pilih(), buku: [{ buku_id: bk.Utama, pilihan: 'gratis' }, { buku_id: bk.Latihan, pilihan: 'tidak' }] };
    await setujui(d.regId, keputusan).expect(400);
    await setujui(d.regId, { ...keputusan, buku_alasan: 'Promo Desember' }).expect(204);
    const b = await buku(d.email);
    expect(b.map((x) => x.deskripsi).sort()).toEqual(['Buku: Umum', 'Buku: Utama']);
    expect(b.find((x) => x.deskripsi === 'Buku: Utama')).toMatchObject({ jumlah_kotor: 50000, diskon: 50000, jumlah: 0, status: 'lunas', diskon_alasan: 'Promo Desember' });
  });

  it('stok berkurang untuk buku dibeli dan gratis, kembali saat dibatalkan; stok habis menolak persetujuan', async () => {
    const stok = async (k: string) => (await db.query<{ stok: number }>('SELECT stok FROM buku WHERE id = $1', [bk[k]]))[0]!.stok;
    await db.query('UPDATE buku SET stok = 1');
    const a = await daftar([beg()], beliDua());
    await setujui(a.regId, { ...pilih(), dibayar: 0, buku: [{ buku_id: bk.Utama, pilihan: 'gratis' }], buku_alasan: 'Promo' }).expect(204);
    expect([await stok('Utama'), await stok('Umum'), await stok('Latihan')]).toEqual([0, 0, 1]);

    const b = await daftar([beg()], beliDua());
    const rk = (await api('get', `/api/registrasi/${b.regId}/ringkasan`, 'admin')).body;
    expect(rk.items[0].buku.find((x: any) => x.id === bk.Utama).stok).toBe(0);
    expect((await request(app).get(`/api/public/biaya?picks=${prog}:${lvBeg}`)).body.items[0].buku[0].stok).toBeUndefined();
    expect((await setujui(b.regId, pilih()).expect(409)).body.error.message).toMatch(/Stok buku habis/);
    expect((await api('get', `/api/siswa?q=${b.email}`, 'admin')).body.total).toBe(0);
    await setujui(b.regId, { ...pilih(), dibayar: 0, buku: [{ buku_id: bk.Utama, pilihan: 'tidak' }, { buku_id: bk.Umum, pilihan: 'tidak' }] }).expect(204);

    for (const t of await buku(a.email)) await api('post', `/api/keuangan/tagihan/${t.id}/batal`, 'admin', { alasan: 'uji' }).expect(204);
    expect([await stok('Utama'), await stok('Umum')]).toEqual([1, 1]);

    const eid = (await api('get', `/api/siswa/${await siswaId(b.email)}`, 'admin')).body.enrollments[0].id;
    await db.query('UPDATE buku SET stok = 0 WHERE id = $1', [bk['Utama Lain']]);
    const g = (await api('post', `/api/keuangan/enrollment/${eid}/level`, 'front', { level_id: lvLain, buku: [{ buku_id: bk['Utama Lain'], pilihan: 'beli' }] }).expect(200)).body;
    expect(g.peringatan.join()).toMatch(/Stok buku Utama Lain habis/);
    expect(await buku(b.email)).toEqual([]);
    await db.query('UPDATE buku SET stok = 100');
  });

  it('pendaftar tidak bisa menggratiskan sendiri, Front Office bisa; buku level lain ditolak saat persetujuan', async () => {
    const d = await daftar([beg()], { buku: [{ buku_id: bk.Utama, pilihan: 'gratis' }] });
    expect(d.total).toBe(400000);
    await setujui(d.regId, { ...pilih(), buku: [{ buku_id: bk['Utama Lain'], pilihan: 'beli' }] }).expect(400);
    await api('post', `/api/registrasi/${d.regId}/decide`, 'front', { decision: 'approve', ...pilih(), buku: [{ buku_id: bk.Utama, pilihan: 'gratis' }], buku_alasan: 'x' }).expect(204);
  });
});
