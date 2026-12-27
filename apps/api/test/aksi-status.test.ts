import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '@ecc/shared';
import { honorBerubah } from '../src/modules/payroll/berubah';
import { addUser, bearer, loginAs, setup } from './helpers';

/** Aksi yang ditolak atau berakibat lain pada status tertentu. Aturannya di docs/decisions.md bagian "Perbaikan uji aksi per status". */
let ctx: Awaited<ReturnType<typeof setup>>;
const t: Record<string, string> = {}, uid: Record<string, string> = {};
let ing = 0, coding = 0, level = '', n = 0;
const api = (m: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, who: string, body?: object) => { const r = (request(ctx.app) as any)[m]('/api' + url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const one = async (sql: string, a: unknown[] = []) => (await ctx.db.query<any>(sql, a))[0];
const get = async (url: string, who = 'admin') => (await api('get', url, who).expect(200)).body;
const wib = (x = 0) => new Date(Date.now() + 7 * 36e5 + x * 864e5).toISOString().slice(0, 10);
const bulan = (x: number) => { const [y, m] = wib().split('-').map(Number) as [number, number]; return new Date(Date.UTC(y, m - 1 + x, 1)).toISOString().slice(0, 10); };
const PERAN: Record<string, Role> = { sa: 'SA', admin: 'Admin', principal: 'Principal', hr: 'HRKeuangan', front: 'FrontOffice', guru: 'Guru', guru2: 'Guru' };

const siswa = async () => { n++; return (await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, status) VALUES ($1,$2,'2010-01-01',$1 || '@s.id','active') RETURNING id`, [`U${n}`, `Siswa ${n}`])).id as string; };
const enrol = async (s: string) => (await one(`INSERT INTO enrollment (siswa_id, program_id, level_id, mulai) VALUES ($1,$2,$3,$4) RETURNING id`, [s, ing, level, bulan(-3)])).id as string;
const lain = async (s: string, jumlah = 100000) => (await api('post', '/keuangan/tagihan', 'admin', { jenis: 'lainnya', siswa_id: s, keterangan: 'Seragam', jumlah, jatuh_tempo: '2099-01-01' }).expect(201)).body.id as string;
const kursus = async (s: string, e: string, mulai: string) => (await one(`INSERT INTO tagihan (nomor, siswa_id, enrollment_id, jenis, deskripsi, jumlah_kotor, diskon, jumlah, periode_mulai, periode_bulan, jatuh_tempo) VALUES ('U-' || gen_random_uuid(),$1,$2,'course_fee','Biaya kursus',300000,0,300000,$3,1,$3) RETURNING id`, [s, e, mulai])).id as string;
const bayar = (id: string, jumlah: number, metode = 'transfer') => api('post', `/keuangan/tagihan/${id}/pembayaran`, 'front', { jumlah, metode });
const kabar = (id: string) => ctx.db.query(`INSERT INTO pembayaran_klaim (tagihan_id, jumlah, metode, tanggal, status) VALUES ($1, 50000, 'transfer', current_date, 'pending')`, [id]);
const lihat = (id: string) => get(`/keuangan/tagihan/${id}`);
const koreksi = (x: object) => api('post', '/keuangan/koreksi', 'admin', { alasan: 'Uji koreksi', cara: 'transfer', ...x });
const berlaku = async (x: object) => { const { id } = (await koreksi(x).expect(201)).body; await api('post', `/keuangan/koreksi/${id}/decide`, 'sa', { decision: 'approve' }).expect(204); };
const keluar = async (x: object = {}) => { const { id } = (await api('post', '/pengeluaran', 'admin', { kategori: 'operasional', jumlah: 50000, sumber: 'rekening', keterangan: 'Uji keluar', ...x }).expect(201)).body; await api('post', `/pengeluaran/${id}/decide`, 'principal', { decision: 'approve' }).expect(204); return id as string; };
const barisKembali = async (tabel: 'pembayaran' | 'pengeluaran_bayar', induk: string) => (await one(`SELECT id FROM ${tabel} WHERE ${tabel === 'pembayaran' ? 'tagihan_id' : 'pengeluaran_id'} = $1 AND jumlah < 0 ORDER BY created_at DESC LIMIT 1`, [induk])).id as string;

beforeAll(async () => {
  ctx = await setup();
  for (const [k, r] of Object.entries(PERAN)) { uid[k] = await addUser(ctx.db, { email: `${k}@x.id`, roles: [r], name: k }); t[k] = (await loginAs(ctx.app, `${k}@x.id`)).token; }
  ing = (await one(`SELECT id FROM programs WHERE code = 'inggris'`)).id; coding = (await one(`SELECT id FROM programs WHERE code = 'coding'`)).id;
  level = (await one(`SELECT id FROM levels WHERE program_id = $1 AND nama = 'Beginner'`, [ing])).id;
});

describe('tagihan', () => {
  it('kabar bayar yang menunggu menahan pembayaran, diskon, ubah, dan batal', async () => {
    const id = await lain(await siswa()); await kabar(id);
    await bayar(id, 1000).expect(409);
    await api('post', `/keuangan/tagihan/${id}/diskon`, 'admin', { diskon: 1000, alasan: 'Uji' }).expect(409);
    await api('patch', `/keuangan/tagihan/${id}`, 'admin', { jumlah_kotor: 5000, alasan: 'Uji ubah' }).expect(409);
    await api('post', `/keuangan/tagihan/${id}/batal`, 'admin', { alasan: 'Uji batal' }).expect(409);
  });
  it('menaikkan nominal tagihan gratis perlu ditegaskan', async () => {
    const id = await lain(await siswa());
    await api('post', `/keuangan/tagihan/${id}/diskon`, 'admin', { diskon: 100000, alasan: 'Beasiswa' }).expect(204);
    const r = await api('patch', `/keuangan/tagihan/${id}`, 'admin', { jumlah_kotor: 150000, alasan: 'Harga baru' }).expect(409);
    expect(r.body.error.details.jadi_ditagih[0]).toContain('50.000');
    await api('patch', `/keuangan/tagihan/${id}`, 'admin', { jumlah_kotor: 150000, alasan: 'Harga baru', jadi_ditagih: true }).expect(204);
    expect((await lihat(id)).sisa).toBe(50000);
  });
  it('sisa ditutup setelah sebagian uang kembali, dan dibuka lagi bila uang kembalinya salah catat', async () => {
    const id = await lain(await siswa());
    await bayar(id, 60000).expect(201);
    await api('post', `/keuangan/tagihan/${id}/tutup-sisa`, 'admin', { alasan: 'Belum ada uang kembali' }).expect(409);
    await bayar(id, 40000).expect(201);
    const asal = (await one('SELECT id FROM pembayaran WHERE tagihan_id = $1 AND jumlah = 60000', [id])).id;
    await berlaku({ pembayaran_id: asal, jenis: 'uang_kembali', jumlah: 25000 });
    await api('post', `/keuangan/tagihan/${id}/tutup-sisa`, 'front', { alasan: 'Bukan haknya' }).expect(403);
    await api('post', `/keuangan/tagihan/${id}/tutup-sisa`, 'admin', { alasan: 'Batal ikut' }).expect(204);
    expect(await lihat(id)).toMatchObject({ sisa: 0, jumlah: 75000, diskon: 25000, status: 'lunas' });
    const balik = await barisKembali('pembayaran', id);
    await koreksi({ pembayaran_id: balik, jenis: 'salah_catat', jumlah: 10000 }).expect(400);
    await berlaku({ pembayaran_id: balik, jenis: 'salah_catat', jumlah: 0 });
    const d = await lihat(id);
    expect(d).toMatchObject({ sisa: 0, jumlah: 100000, diskon: 0, dibayar: 100000, diskon_alasan: null });
    expect(d.pembayaran.find((x: any) => x.id === balik).dibatalkan).toBe(true);
    await koreksi({ pembayaran_id: balik, jenis: 'salah_catat', jumlah: 0 }).expect(409);
    // baris pemulihannya bukan pembayaran baru: tanpa kwitansi, tidak bisa dikoreksi atau dikembalikan lagi
    const pulih = d.pembayaran.find((x: any) => x.pemulihan);
    expect(pulih.jumlah).toBe(25000);
    await koreksi({ pembayaran_id: pulih.id, jenis: 'uang_kembali', jumlah: 25000 }).expect(404);
    expect((await get(`/keuangan/kwitansi?q=${d.nomor}`)).items.map((x: any) => x.jumlah).sort()).toEqual([40000, 60000]);
    await koreksi({ pembayaran_id: asal, jenis: 'uang_kembali', jumlah: 60000 }).expect(201); // uangnya utuh lagi
  });
  it('uang kembali yang salah catat tidak bisa dibatalkan setelah tagihannya dibayar lagi', async () => {
    const id = await lain(await siswa()); await bayar(id, 100000).expect(201);
    const asal = (await one('SELECT id FROM pembayaran WHERE tagihan_id = $1', [id])).id;
    await berlaku({ pembayaran_id: asal, jenis: 'uang_kembali', jumlah: 100000 });
    await bayar(id, 100000).expect(201);
    await koreksi({ pembayaran_id: await barisKembali('pembayaran', id), jenis: 'salah_catat', jumlah: 0 }).expect(409);
  });
  it('berhenti atau nonaktif: tagihan bulan mendatang bisa ikut dibatalkan, yang berjalan tetap', async () => {
    const s = await siswa(), e = await enrol(s);
    const [kini, depan, lunas, menunggu] = [await kursus(s, e, bulan(0)), await kursus(s, e, bulan(1)), await kursus(s, e, bulan(2)), await kursus(s, e, bulan(3))];
    await bayar(lunas, 1000).expect(201); await kabar(menunggu);
    expect(await get(`/siswa/${s}/tagihan-mendatang?enrollment_id=${e}`)).toEqual({ n: 1, total: 300000 });
    await api('patch', `/siswa/enrollments/${e}`, 'admin', { status: 'berhenti', batalkan_tagihan: true }).expect(204);
    expect(await Promise.all([kini, depan, lunas, menunggu].map(async (x) => (await one('SELECT batal FROM tagihan WHERE id = $1', [x])).batal))).toEqual([false, true, false, false]);
    const s2 = await siswa(), e2 = await enrol(s2), a = await kursus(s2, e2, bulan(1));
    await api('post', `/siswa/${s2}/status`, 'admin', { status: 'inactive', batalkan_tagihan: true }).expect((r: any) => { if (r.status >= 300) throw new Error(JSON.stringify(r.body)); });
    expect((await one('SELECT batal FROM tagihan WHERE id = $1', [a])).batal).toBe(true);
  });
});

describe('ujian', () => {
  const buat = async (biaya: number) => (await api('post', '/akademik/ujian', 'admin', { nama: `Ujian ${++n}`, jenis: 'ujian', program_id: ing, level_id: level, tanggal: wib(n + 5), jam_mulai: '09:00', jam_selesai: '10:00', biaya, aktif: true }).expect(201)).body.id as string;
  const ikut = async (u: string) => { const s = await siswa(); await enrol(s); await api('post', `/akademik/ujian/${u}/peserta`, 'admin', { siswa_ids: [s] }).expect((r: any) => { if (r.status >= 300) throw new Error(JSON.stringify(r.body)); }); return { s, tg: (await one('SELECT id FROM tagihan WHERE siswa_id = $1 AND ujian_id = $2', [s, u])).id as string }; };
  const tg = (id: string) => one('SELECT batal, jumlah::float8 AS jumlah, diskon::float8 AS diskon FROM tagihan WHERE id = $1', [id]);
  it('peserta yang sudah membayar tidak bisa dikeluarkan sebelum uangnya kembali', async () => {
    const u = await buat(100000), a = await ikut(u), b = await ikut(u);
    await bayar(a.tg, 100000).expect(201);
    await api('delete', `/akademik/ujian/${u}/peserta/${a.s}`, 'admin').expect(409);
    expect(await one('SELECT 1 AS ada FROM ujian_peserta WHERE ujian_id = $1 AND siswa_id = $2', [u, a.s])).toBeTruthy();
    await berlaku({ pembayaran_id: (await one('SELECT id FROM pembayaran WHERE tagihan_id = $1', [a.tg])).id, jenis: 'uang_kembali', jumlah: 100000 });
    await api('delete', `/akademik/ujian/${u}/peserta/${a.s}`, 'admin').expect(204);
    await api('delete', `/akademik/ujian/${u}/peserta/${b.s}`, 'admin').expect(204);
    expect((await tg(a.tg)).batal && (await tg(b.tg)).batal).toBe(true);
  });
  it('biaya dan status yang berubah menanyakan tagihan yang belum dibayar; program terkunci', async () => {
    const u = await buat(100000), a = await ikut(u), lunas = await ikut(u), gratis = await ikut(u);
    await bayar(lunas.tg, 100000).expect(201);
    await api('post', `/keuangan/tagihan/${gratis.tg}/diskon`, 'admin', { diskon: 100000, alasan: 'Beasiswa' }).expect(204);
    const ubah = (x: object) => api('patch', `/akademik/ujian/${u}`, 'admin', x);
    await ubah({ program_id: coding, level_id: null, jenis: 'tryout' }).expect(409);
    expect((await ubah({ biaya: 120000 }).expect(409)).body.error.details.tagihan).toBeTruthy();
    await ubah({ biaya: 120000, tagihan: 'ikut' }).expect(204);
    expect(await tg(a.tg)).toEqual({ batal: false, jumlah: 120000, diskon: 0 });
    expect(await tg(gratis.tg)).toEqual({ batal: false, jumlah: 0, diskon: 120000 });
    expect(await tg(lunas.tg)).toEqual({ batal: false, jumlah: 100000, diskon: 0 });
    await ubah({ aktif: false }).expect(409);
    await ubah({ aktif: false, tagihan: 'ikut' }).expect(204);
    expect((await tg(a.tg)).batal).toBe(true); expect((await tg(lunas.tg)).batal).toBe(false);
    await ubah({ aktif: true }).expect(204);
    expect((await tg(a.tg)).batal).toBe(false);
    await ubah({ nama: 'Nama baru' }).expect(204); // tidak menyentuh uang, jadi tidak ditanya
  });
  it('tanggal terkunci selama ada nilai', async () => {
    const u = await buat(0), s = await siswa(); await enrol(s);
    const ubah = (x: object) => api('patch', `/akademik/ujian/${u}`, 'admin', x);
    await ctx.db.query('INSERT INTO ujian_peserta (ujian_id, siswa_id) VALUES ($1,$2)', [u, s]);
    await ubah({ tanggal: wib(5) }).expect(204);
    await ctx.db.query('UPDATE ujian_peserta SET nilai = 80 WHERE ujian_id = $1', [u]);
    expect((await ubah({ tanggal: wib(6) }).expect(409)).body.error.details.tanggal).toBeTruthy();
    await ubah({ tanggal: wib(5), nama: 'Tanggal tetap' }).expect(204);
    await ctx.db.query('UPDATE ujian_peserta SET nilai = NULL WHERE ujian_id = $1', [u]);
    await ubah({ tanggal: wib(6) }).expect(204);
  });
});

describe('siswa dan program yang tidak aktif', () => {
  it('siswa nonaktif: hanya menghentikan program yang boleh, dan bisa diubah lagi setelah diaktifkan', async () => {
    const s = await siswa(), e = await enrol(s), lv2 = (await one(`SELECT id FROM levels WHERE program_id = $1 AND id <> $2 AND status = 'approved' AND NOT privat ORDER BY urutan DESC LIMIT 1`, [ing, level])).id;
    const lvCoding = (await one(`SELECT id FROM levels WHERE program_id = $1 AND status = 'approved' LIMIT 1`, [coding])).id;
    const status = (x: string) => api('post', `/siswa/${s}/status`, 'admin', { status: x }).expect(204);
    await status('inactive');
    const tolak = async (r: any) => expect((await r.expect(409)).body.error.message).toContain('nonaktif');
    await tolak(api('patch', `/siswa/enrollments/${e}`, 'admin', { level_id: lv2 }));
    await tolak(api('patch', `/siswa/enrollments/${e}`, 'admin', { gratis: true, alasan: 'Uji' }));
    await tolak(api('put', `/siswa/enrollments/${e}/jadwal`, 'admin', { jadwal_ids: [] }));
    await tolak(api('post', `/siswa/${s}/enrollments`, 'admin', { program_id: coding, level_id: lvCoding }));
    await tolak(api('put', `/keuangan/enrollment/${e}/biaya`, 'admin', { diskon: 0 }));
    await tolak(api('post', `/keuangan/enrollment/${e}/level`, 'admin', { level_id: lv2 }));
    await status('active');
    await api('patch', `/siswa/enrollments/${e}`, 'admin', { gratis: true, alasan: 'Uji' }).expect(204);
    await status('inactive');
    await api('patch', `/siswa/enrollments/${e}`, 'admin', { status: 'berhenti' }).expect(204);
    await tolak(api('patch', `/siswa/enrollments/${e}`, 'admin', { status: 'active' }));
  });
  it('program yang sudah berhenti tidak bisa diubah level atau gratisnya', async () => {
    const e = await enrol(await siswa());
    await api('patch', `/siswa/enrollments/${e}`, 'admin', { status: 'berhenti' }).expect(204);
    await api('patch', `/siswa/enrollments/${e}`, 'admin', { gratis: true, alasan: 'Uji' }).expect(409);
    await api('put', `/keuangan/enrollment/${e}/biaya`, 'admin', { diskon: 0 }).expect(404);
    await api('patch', `/siswa/enrollments/${e}`, 'admin', { status: 'active' }).expect(204);
  });
  it('cuti yang dibatalkan dua kali mendapat pesan yang benar', async () => {
    const c = (await one(`INSERT INTO cuti_siswa (siswa_id, bulan_mulai, lama, tanggal_mulai, status, alasan) VALUES ($1, $2, 1, $2, 'pending', 'Uji') RETURNING id`, [await siswa(), bulan(1)])).id;
    await api('post', `/cuti/siswa/${c}/batal`, 'admin').expect(204);
    expect((await api('post', `/cuti/siswa/${c}/batal`, 'admin').expect(409)).body.error.message).toBe('Cuti ini sudah dibatalkan.');
  });
});

describe('uang keluar', () => {
  const gaji = async (jumlah = 1_000_000) => (await one(`INSERT INTO pengeluaran (nomor, periode, kategori, keterangan, jumlah, sumber, status, requested_by, decided_by, decided_at) VALUES ('G-' || gen_random_uuid(),date_trunc('month', now())::date,'gaji','Gaji uji',$1,'rekening','approved',$2,$3,now()) RETURNING id`, [jumlah, uid.hr, uid.principal])).id as string;
  const keluarkan = (id: string, jumlah: number, x: object = {}) => api('post', `/pengeluaran/${id}/bayar`, 'hr', { jumlah, ...x });
  const status = async (id: string) => (await one('SELECT status FROM pengeluaran WHERE id = $1', [id])).status;
  it('gaji dibayar sekaligus, dan yang kembali bisa dibayarkan lagi', async () => {
    const id = await gaji();
    await keluarkan(id, 900_000).expect(400);
    await keluarkan(id, 1_000_000).expect(201);
    expect(await status(id)).toBe('paid');
    const asal = (await one('SELECT id FROM pengeluaran_bayar WHERE pengeluaran_id = $1', [id])).id;
    await berlaku({ pengeluaran_bayar_id: asal, jenis: 'uang_kembali', jumlah: 300_000, cara: 'rekening' });
    expect(await status(id)).toBe('approved');
    await keluarkan(id, 1_000_000).expect(400);
    await keluarkan(id, 300_000).expect(201);
    expect(await status(id)).toBe('paid');
    await koreksi({ pengeluaran_bayar_id: await barisKembali('pengeluaran_bayar', id), jenis: 'salah_catat', jumlah: 0, cara: 'rekening' }).expect(409);
  });
  it('pengeluaran biasa: uang kembali yang salah catat bisa dibatalkan', async () => {
    const id = await keluar(); await keluarkan(id, 40000).expect(201);
    const asal = (await one('SELECT id FROM pengeluaran_bayar WHERE pengeluaran_id = $1', [id])).id;
    await berlaku({ pengeluaran_bayar_id: asal, jenis: 'uang_kembali', jumlah: 40000, cara: 'rekening' });
    await berlaku({ pengeluaran_bayar_id: await barisKembali('pengeluaran_bayar', id), jenis: 'salah_catat', jumlah: 0, cara: 'rekening' });
    const d = await get(`/pengeluaran/${id}`);
    expect([d.dibayar, d.bayar.filter((x: any) => x.dibatalkan).length]).toEqual([40000, 1]);
  });
  it('pembelian buku yang uangnya kembali penuh ditutup, dan dibuka lagi bila salah catat', async () => {
    const buku = (await one(`INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, status, program_id, level_id) VALUES ('Buku uji','Uji',50000,30000,0,'approved',$1,$2) RETURNING id`, [ing, level])).id;
    const id = (await api('post', '/pembelian-buku', 'admin', { program_id: ing, pemasok: 'Toko', sumber: 'rekening', items: [{ buku_id: buku, qty: 2, harga: 30000 }] }).expect(201)).body.pengeluaran_id;
    await api('post', `/pengeluaran/${id}/decide`, 'principal', { decision: 'approve' }).expect(204);
    await keluarkan(id, 60000).expect(201);
    const tutup = async () => (await get(`/pengeluaran/${id}`)).pembelian.ditutup;
    expect(await tutup()).toBe(false);
    await berlaku({ pengeluaran_bayar_id: (await one('SELECT id FROM pengeluaran_bayar WHERE pengeluaran_id = $1', [id])).id, jenis: 'uang_kembali', jumlah: 60000, cara: 'rekening' });
    expect(await tutup()).toBe(true);
    await berlaku({ pengeluaran_bayar_id: await barisKembali('pengeluaran_bayar', id), jenis: 'salah_catat', jumlah: 0, cara: 'rekening' });
    expect(await tutup()).toBe(false);
  });
  it('laci tidak bisa minus setelah tutup buku pertama', async () => {
    const id = await lain(await siswa()); await bayar(id, 20000, 'tunai').expect(201);
    const besar = await keluar({ sumber: 'loket' });
    await ctx.db.query(`INSERT INTO tutup_buku (dari, tanggal, kas_awal, uang_fisik, tunai_masuk, tunai_keluar, qris, transfer, selisih, status) VALUES ($1::date, $1::date, 0, 10000, 0, 0, 0, 0, 0, 'cocok')`, [wib(-1)]);
    await ctx.db.query('UPDATE kas_kunci SET tutup_sampai = $1', [wib(-1)]);
    const r = await api('post', `/pengeluaran/${besar}/bayar`, 'front', { jumlah: 50000 }).expect(409); // di laci 10.000 + 20.000
    expect(r.body.error.message).not.toMatch(/30\.000/);
    const asal = (await one('SELECT id FROM pembayaran WHERE tagihan_id = $1', [id])).id;
    await api('post', `/pengeluaran/${besar}/bayar`, 'front', { jumlah: 15000 }).expect(201);
    await koreksi({ pembayaran_id: asal, jenis: 'uang_kembali', jumlah: 20000, cara: 'tunai' }).expect(409);
    await koreksi({ pembayaran_id: asal, jenis: 'uang_kembali', jumlah: 20000, cara: 'transfer' }).expect(201);
  });
});

describe('honor yang sudah masuk slip', () => {
  it('mengganti guru atau mengosongkan nilai perlu ditegaskan, lalu muncul di payroll berikutnya', async () => {
    const guru: Record<string, string> = {};
    for (const k of ['guru', 'guru2']) guru[k] = (await one(`INSERT INTO guru (nama, email, user_id, status) VALUES ($1,$2,$3,'approved') RETURNING id`, [k, `${k}@x.id`, uid[k]])).id;
    const ruang = (await one(`INSERT INTO ruang (kode, nama, kapasitas) VALUES ('RU','RU',10) RETURNING id`)).id, tgl = wib(-3), hari = new Date(`${tgl}T00:00:00Z`).getUTCDay();
    const j = (await one(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,$5,'09:00','10:00',$6::date - 60,$6::date + 60,'approved') RETURNING id`, [ing, level, guru.guru, ruang, hari, tgl])).id;
    const s = await siswa(), u = (await one(`INSERT INTO ujian (nama, jenis, program_id, level_id, tanggal, biaya, aktif) VALUES ('Ujian lama','ujian',$1,$2,$3,0,true) RETURNING id`, [ing, level, wib(-4)])).id;
    await ctx.db.query('INSERT INTO ujian_peserta (ujian_id, siswa_id, nilai) VALUES ($1,$2,80)', [u, s]);
    const pt = (await one(`INSERT INTO ujian_petugas (ujian_id, user_id, tugas) VALUES ($1,$2,'penguji') RETURNING id`, [u, uid.guru])).id;
    const pg = (await one(`INSERT INTO payroll_pegawai (user_id, guru_id, mulai) VALUES ($1,$2,'2020-01-01') RETURNING id`, [uid.guru, guru.guru])).id;
    const p = (await one(`INSERT INTO payroll (bulan, status) VALUES ($1,'disiapkan') RETURNING id`, [bulan(0)])).id;
    const slip = (await one(`INSERT INTO payroll_slip (payroll_id, pegawai_id, nama, jabatan, oleh_sa) VALUES ($1,$2,'guru','Guru',false) RETURNING id`, [p, pg])).id;
    await ctx.db.query(`INSERT INTO payroll_jam (jadwal_id, tanggal, slip_id, kelas, pengganti, menit, tarif, jumlah) VALUES ($1,$2,$3,'Beginner',false,60,50000,50000)`, [j, tgl, slip]);
    await ctx.db.query(`INSERT INTO payroll_insentif (slip_id, petugas_id, siswa_id, jumlah) VALUES ($1,$2,$3,10000)`, [slip, pt, s]);
    await ctx.db.query(`UPDATE payroll SET status = 'diajukan', diajukan_at = now() - interval '1 hour' WHERE id = $1`, [p]);

    const ganti = (x: object = {}) => api('put', '/pertemuan', 'admin', { pertemuan: [{ jadwal_id: j, tanggal: tgl }], guru_id: guru.guru2, alasan: 'Sakit', ...x });
    const r = await ganti();
    expect([r.status, !!r.body.error?.details?.tetap]).toEqual([409, true]);
    await ganti({ tetap: true }).expect(204);
    const kosong = (x: object = {}) => api('put', `/akademik/ujian/${u}/hasil`, 'admin', { rows: [{ siswa_id: s, nilai: null }], ...x });
    await kosong().expect(409); await kosong({ tetap: true }).expect(204);
    const x = await honorBerubah(ctx.db, bulan(1));
    expect(x.map((y) => [y.jumlah, y.sekarang])).toEqual([[50000, 'diajar guru2'], [10000, 'nilainya dikosongkan']]);
    await api('put', `/akademik/ujian/${u}/hasil`, 'admin', { rows: [{ siswa_id: s, nilai: 80 }] }).expect(204);
    expect(await honorBerubah(ctx.db, bulan(1))).toHaveLength(1); // yang sudah kembali seperti slipnya tidak ditampilkan lagi
  });
});
