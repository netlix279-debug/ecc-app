import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '@ecc/shared';
import { addUser, bearer, loginAs, setup } from './helpers';

/** Pengeluaran, tutup buku, dan koreksi pembayaran. Aturannya di docs/decisions.md bagian "Pengeluaran, tutup buku, dan koreksi". */
let ctx: Awaited<ReturnType<typeof setup>>;
const t: Record<string, string> = {}, uid: Record<string, string> = {}, tg: Record<string, string> = {};
let ing = 0, bim = 0, siswa = '';
const api = (m: 'get' | 'post' | 'put' | 'patch', url: string, who: string, body?: object) => { const r = (request(ctx.app) as any)[m]('/api' + url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const one = async (sql: string, a: unknown[] = []) => (await ctx.db.query<any>(sql, a))[0];
const get = async (url: string, who: string) => (await api('get', url, who).expect(200)).body;
const geser = (n: number) => new Date(Date.now() + 7 * 36e5 + n * 864e5).toISOString().slice(0, 10);
const bln = () => geser(0).slice(0, 7);
const PERAN: Record<string, Role> = { sa: 'SA', admin: 'Admin', principal: 'Principal', hr: 'HRKeuangan', kp: 'KoorProgram', kl: 'KoorLevel', front: 'FrontOffice', front2: 'FrontOffice', staff: 'Staff', guru: 'Guru', ana: 'Siswa' };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64');

const ajukan = async (who: string, x: object = {}) => (await api('post', '/pengeluaran', who, { kategori: 'operasional', jumlah: 50000, sumber: 'loket', keterangan: 'Air minum', ...x }).expect(201)).body.id as string;
const setuju = (id: string, who: string) => api('post', `/pengeluaran/${id}/decide`, who, { decision: 'approve' });
const bayar = (id: string, who: string, x: object = {}) => api('post', `/pengeluaran/${id}/bayar`, who, { jumlah: 50000, ...x });
const terima = async (tagihan: string, jumlah: number, x: object = {}) => {
  const r = (await api('post', `/keuangan/tagihan/${tg[tagihan]}/pembayaran`, 'front', { jumlah, metode: 'tunai', ...x }).expect(201)).body;
  return { ...r, id: (await one('SELECT id FROM pembayaran ORDER BY created_at DESC, id LIMIT 1')).id as string };
};
const tagihan = async (k: string) => get(`/keuangan/tagihan/${tg[k]}`, 'admin');
const koreksi = (who: string, x: object) => api('post', '/keuangan/koreksi', who, { jenis: 'salah_catat', cara: 'tunai', alasan: 'Salah ketik', ...x });
const putusKoreksi = (id: string, who: string) => api('post', `/keuangan/koreksi/${id}/decide`, who, { decision: 'approve' });
const tutup = (who: string, x: object) => api('post', '/tutup-buku', who, x);

beforeAll(async () => {
  ctx = await setup();
  const { db } = ctx;
  for (const [k, r] of Object.entries(PERAN)) uid[k] = await addUser(db, { email: `${k}@x.id`, roles: [r], name: k });
  ing = (await one(`SELECT id FROM programs WHERE code = 'inggris'`)).id; bim = (await one(`SELECT id FROM programs WHERE code = 'bimbel'`)).id;
  await db.query('INSERT INTO user_program (user_id, program_id) VALUES ($1,$2)', [uid.kp, ing]);
  await Promise.all(Object.keys(PERAN).map(async (k) => { t[k] = (await loginAs(ctx.app, `${k}@x.id`)).token; }));
  siswa = (await one(`INSERT INTO siswa (no_induk, nama, tgl_lahir, email, status, user_id) VALUES ('S-1','Ana','2012-01-01','ana@s.id','active',$1) RETURNING id`, [uid.ana])).id;
  for (const k of ['a', 'b', 'c', 'd']) tg[k] = (await api('post', '/keuangan/tagihan', 'admin', { jenis: 'lainnya', siswa_id: siswa, keterangan: `Tagihan ${k}`, jumlah: 100000, jatuh_tempo: '2099-01-01' }).expect(201)).body.id;
});

describe('pengeluaran: siapa mengajukan, menyetujui, dan membayar', () => {
  it('Koordinator Level, Guru, dan Siswa tidak membuka menu ini; Principal menyetujui tetapi tidak mengajukan', async () => {
    for (const k of ['kl', 'guru', 'ana']) { await api('get', '/pengeluaran', k).expect(403); await api('post', '/pengeluaran', k, { kategori: 'operasional', jumlah: 1, sumber: 'loket', keterangan: 'Coba saja' }).expect(403); }
    await api('post', '/pengeluaran', 'principal', { kategori: 'operasional', jumlah: 1, sumber: 'loket', keterangan: 'Coba saja' }).expect(403);
  });

  it('diajukan, disetujui orang lain, lalu dibayar sekali paling banyak sebesar yang disetujui', async () => {
    const id = await ajukan('staff');
    await bayar(id, 'front').expect(404); // Front Office belum melihatnya sebelum disetujui
    await bayar(id, 'hr').expect(409);
    for (const k of ['staff', 'front', 'kp']) await setuju(id, k).expect(403);
    expect((await get('/dashboard/antrean', 'hr')).pengeluaran).toBe(1);
    await setuju(id, 'hr').expect(204);
    await setuju(id, 'principal').expect(409);
    expect((await get('/dashboard/antrean', 'front')).bayar_pengeluaran).toBe(1);
    await bayar(id, 'staff').expect(403);
    await bayar(id, 'front', { jumlah: 50001 }).expect(400);
    await bayar(id, 'front', { sumber: 'rekening' }).expect(403);
    await bayar(id, 'front', { tanggal: geser(1) }).expect(400);
    expect((await bayar(id, 'front', { jumlah: 45000 }).expect(201)).body).toEqual({ tanggal: geser(0), tanggal_buku: geser(0) });
    await bayar(id, 'front').expect(409);
    const x = await get(`/pengeluaran/${id}`, 'staff');
    expect([x.status, x.jumlah, x.dibayar, x.boleh_batal]).toEqual(['paid', 50000, 45000, false]);
    expect(x.nomor).toMatch(/^EXP-\d{4}-\d{6}$/);
  });

  it('pengajuan sendiri tidak disetujui sendiri, kecuali Admin dan SA', async () => {
    const hr = await ajukan('hr'); await setuju(hr, 'hr').expect(403); await setuju(hr, 'admin').expect(204);
    const ad = await ajukan('admin'); await setuju(ad, 'admin').expect(204);
    for (const id of [hr, ad]) await api('post', `/pengeluaran/${id}/cancel`, 'admin', { alasan: 'Tidak jadi' }).expect(204);
  });

  it('mulai batas rupiah hanya Principal, Admin, atau SA; batasnya bisa diubah', async () => {
    const pas = await ajukan('front', { jumlah: 1_000_000 }), kurang = await ajukan('front', { jumlah: 999_999 });
    expect((await get('/pengeluaran', 'hr')).batas).toBe(1_000_000);
    await setuju(pas, 'hr').expect(403); await setuju(kurang, 'hr').expect(204);
    await api('put', '/alert/angka', 'hr', { pengeluaran_besar: 5_000_000 }).expect(403);
    await api('put', '/alert/angka', 'admin', { pengeluaran_besar: 1_000_001 }).expect(204);
    await setuju(pas, 'hr').expect(204);
    await api('put', '/alert/angka', 'admin', { pengeluaran_besar: 1_000_000 }).expect(204);
    for (const id of [pas, kurang]) await api('post', `/pengeluaran/${id}/cancel`, 'front').expect(204);
  });

  it('gaji tidak ditulis di sini, hanya datang dari Payroll; catatan lama tetap diputuskan Principal, tanpa lampiran', async () => {
    const isi = { kategori: 'gaji', jumlah: 9_000_000, sumber: 'rekening', keterangan: 'Gaji Bu Satu 9 juta', penerima: 'Bu Satu', periode: '2026-11' };
    for (const k of ['admin', 'front', 'staff', 'hr', 'sa']) await api('post', '/pengeluaran', k, isi).expect(400);
    const id = (await ctx.db.query<{ id: string }>(`INSERT INTO pengeluaran (nomor, kategori, keterangan, jumlah, sumber, periode, requested_by) SELECT 'EXP-LAMA', 'gaji', 'Gaji dan honor November 2026', $1, 'rekening', '2026-11-01', id FROM users WHERE email LIKE 'hr%' RETURNING id`, [isi.jumlah]))[0]!.id;
    const x = await get(`/pengeluaran/${id}`, 'hr');
    expect([x.keterangan, x.penerima, x.boleh_lampir]).toEqual(['Gaji dan honor November 2026', null, false]);
    await api('post', `/pengeluaran/${id}/bukti`, 'hr', { bukti: { nama: 'slip.png', tipe: 'image/png', data: PNG } }).expect(403);
    for (const k of ['hr', 'admin']) await setuju(id, k).expect(403);
    expect((await get('/dashboard/antrean', 'admin')).pengeluaran).toBe(0);
    await setuju(id, 'principal').expect(204);
    await bayar(id, 'front', { jumlah: 9_000_000 }).expect(404);
    await bayar(id, 'hr', { jumlah: 9_000_000, sumber: 'loket' }).expect(400);
    await bayar(id, 'hr', { jumlah: 9_000_000 }).expect(201);
  });

  it('pengaju hanya melihat miliknya, koordinator hanya programnya, dan hanya keuangan yang melihat total', async () => {
    const st = await ajukan('staff', { keterangan: 'Punya staff' }), kp = await ajukan('kp', { keterangan: 'Punya koordinator', program_id: ing });
    await api('post', '/pengeluaran', 'kp', { kategori: 'acara', jumlah: 1, sumber: 'loket', keterangan: 'Tanpa program' }).expect(400);
    await api('post', '/pengeluaran', 'kp', { kategori: 'acara', jumlah: 1, sumber: 'loket', keterangan: 'Program lain', program_id: bim }).expect(400);
    const punya = async (who: string) => (await get('/pengeluaran?pageSize=50', who)).items.map((x: any) => x.id);
    expect(await punya('kp')).toEqual([kp]);
    expect(await punya('staff')).toContain(st); expect(await punya('staff')).not.toContain(kp);
    await api('get', `/pengeluaran/${kp}`, 'staff').expect(404); await api('get', `/pengeluaran/${st}`, 'kp').expect(404);
    await api('post', `/pengeluaran/${st}/cancel`, 'kp').expect(404);
    for (const k of ['staff', 'front', 'kp']) await api('get', '/pengeluaran/ringkas', k).expect(403);
    for (const k of ['hr', 'principal', 'admin', 'sa']) expect((await get('/pengeluaran/ringkas', k)).total).toBe(9_045_000);
    // yang menunggu selalu di atas
    expect((await get('/pengeluaran?pageSize=50', 'admin')).items.slice(0, 2).map((x: any) => x.status)).toEqual(['pending', 'pending']);
    expect((await get('/pengeluaran/bisa-disetujui', 'hr')).items.map((x: any) => x.id).sort()).toEqual([st, kp].sort());
    await api('get', '/pengeluaran/bisa-disetujui', 'staff').expect(403);
    expect((await api('post', '/pengeluaran/setujui-banyak', 'hr', { ids: [st, kp] }).expect(200)).body).toEqual({ disetujui: 2, gagal: [] });
    await api('post', `/pengeluaran/${st}/cancel`, 'hr').expect(400); // penyetuju wajib menyebut alasannya
    for (const [id, k] of [[st, 'staff'], [kp, 'kp']] as const) await api('post', `/pengeluaran/${id}/cancel`, k).expect(204);
  });

  it('nota diperiksa isinya, dan hanya terbuka bagi yang boleh melihat pengeluarannya', async () => {
    const id = await ajukan('staff');
    await api('post', `/pengeluaran/${id}/bukti`, 'staff', { bukti: { nama: 'a.pdf', tipe: 'application/pdf', data: PNG } }).expect(400);
    await api('post', `/pengeluaran/${id}/bukti`, 'front', { bukti: { nama: 'a.png', tipe: 'image/png', data: PNG } }).expect(404);
    for (let i = 0; i < 5; i++) await api('post', `/pengeluaran/${id}/bukti`, 'staff', { bukti: { nama: `${i}.png`, tipe: 'image/png', data: PNG } }).expect(201);
    await api('post', `/pengeluaran/${id}/bukti`, 'staff', { bukti: { nama: '6.png', tipe: 'image/png', data: PNG } }).expect(409);
    const b = (await get(`/pengeluaran/${id}`, 'hr')).bukti[0].id;
    await api('get', `/pengeluaran/${id}/bukti/${b}`, 'hr').expect(200).expect('Content-Type', /image\/png/);
    await api('get', `/pengeluaran/${id}/bukti/${b}`, 'front').expect(404);
    await api('post', `/pengeluaran/${id}/decide`, 'hr', { decision: 'reject' }).expect(400);
    await api('post', `/pengeluaran/${id}/decide`, 'hr', { decision: 'reject', reason: 'Belum perlu' }).expect(204);
  });
});

describe('koreksi pembayaran pada hari yang masih terbuka', () => {
  it('salah catat dibalik dan diganti pada harinya; kwitansi lama ditandai dibatalkan', async () => {
    const p = await terima('a', 100000);
    for (const k of ['staff', 'guru', 'ana', 'principal']) await koreksi(k, { pembayaran_id: p.id, jumlah: 10000 }).expect(403);
    await koreksi('front', { pembayaran_id: p.id, jumlah: 100000 }).expect(400);
    await koreksi('front', { pembayaran_id: p.id, jumlah: 100001 }).expect(400);
    await koreksi('front', { pembayaran_id: p.id, jumlah: 1, cara: 'loket' }).expect(400);
    const { id } = (await koreksi('front', { pembayaran_id: p.id, jumlah: 10000, cara: 'qris' }).expect(201)).body;
    await koreksi('front', { pembayaran_id: p.id, jumlah: 20000 }).expect(409);
    expect((await tagihan('a')).status).toBe('lunas'); // belum berubah sebelum disetujui
    await putusKoreksi(id, 'front').expect(403); await putusKoreksi(id, 'kp').expect(403);
    expect((await get('/keuangan/koreksi', 'front2')).items).toEqual([]);
    expect((await get('/dashboard/antrean', 'hr')).koreksi_kas).toBe(1);
    await putusKoreksi(id, 'hr').expect(204); await putusKoreksi(id, 'hr').expect(409);
    const x = await tagihan('a');
    expect([x.dibayar, x.sisa, x.status]).toEqual([10000, 90000, 'sebagian']);
    expect(x.pembayaran.map((b: any) => [b.jumlah, b.metode, b.dibatalkan, b.sisa_setelah, b.tanggal_buku])).toEqual([[100000, 'tunai', true, 0, geser(0)], [-100000, 'tunai', false, 100000, geser(0)], [10000, 'qris', false, 90000, geser(0)]]);
    const kw = (await get(`/keuangan/kwitansi?siswa_id=${siswa}`, 'ana')).items;
    expect(kw.map((b: any) => [b.jumlah, b.dibatalkan])).toEqual([[10000, false], [100000, true]]);
    expect(JSON.stringify([kw, await get(`/keuangan/tagihan/${tg.a}`, 'ana')])).not.toContain('Salah ketik'); // alasannya catatan internal
    await koreksi('front', { pembayaran_id: p.id, jumlah: 5000 }).expect(409);
  });

  it('salah siswa atau tagihan: uangnya pindah ke tagihan yang benar', async () => {
    const p = await terima('b', 60000);
    const { id } = (await koreksi('front', { pembayaran_id: p.id, jumlah: 60000, tagihan_id: tg.c }).expect(201)).body;
    await koreksi('front', { pembayaran_id: p.id, jumlah: 60000, tagihan_id: '00000000-0000-0000-0000-000000000001' }).expect(404);
    await terima('c', 50000); // sementara menunggu, sisa tagihan tujuannya berkurang
    await putusKoreksi(id, 'hr').expect(400);
    expect((await tagihan('b')).dibayar).toBe(60000);
    await api('post', `/keuangan/koreksi/${id}/decide`, 'hr', { decision: 'reject', reason: 'Sudah dibayar' }).expect(204);
    const dua = (await koreksi('front', { pembayaran_id: p.id, jumlah: 50000, tagihan_id: tg.c }).expect(201)).body.id;
    expect((await api('post', '/keuangan/koreksi/setujui-banyak', 'principal', { ids: [dua] })).body).toEqual({ disetujui: 1, gagal: [] });
    expect([(await tagihan('b')).dibayar, (await tagihan('c')).status]).toEqual([0, 'lunas']);
  });

  it('uang kembali dicatat hari ini, tidak lebih dari yang dibayar', async () => {
    const p = await terima('b', 40000);
    await koreksi('kp', { pembayaran_id: p.id, jenis: 'uang_kembali', jumlah: 1 }).expect(404); // siswa di luar programnya
    await koreksi('front', { pembayaran_id: p.id, jenis: 'uang_kembali', jumlah: 0 }).expect(400);
    const satu = (await koreksi('front', { pembayaran_id: p.id, jenis: 'uang_kembali', jumlah: 30000 }).expect(201)).body.id; await putusKoreksi(satu, 'admin').expect(204);
    await koreksi('front', { pembayaran_id: p.id, jenis: 'uang_kembali', jumlah: 10001 }).expect(400);
    await koreksi('front', { pembayaran_id: p.id, jumlah: 0 }).expect(409);
    expect((await tagihan('b')).dibayar).toBe(10000);
  });

  it('pengeluaran yang salah dicatat kembali menunggu dibayar', async () => {
    const id = await ajukan('staff'); await setuju(id, 'hr').expect(204); await bayar(id, 'front').expect(201);
    const b = (await get(`/pengeluaran/${id}`, 'front')).bayar[0].id;
    await koreksi('kp', { pengeluaran_bayar_id: b, jumlah: 0, cara: 'loket' }).expect(404);
    await koreksi('front', { pengeluaran_bayar_id: b, jumlah: 50001, cara: 'loket' }).expect(400);
    const k = (await koreksi('front', { pengeluaran_bayar_id: b, jumlah: 0, cara: 'loket' }).expect(201)).body.id; await putusKoreksi(k, 'hr').expect(204);
    expect((await get(`/pengeluaran/${id}`, 'staff'))).toMatchObject({ status: 'approved', dibayar: 0 });
    await bayar(id, 'front', { jumlah: 20000 }).expect(201);
  });
});

describe('tutup buku', () => {
  let pertama = '';
  // tunai hari ini: a 0, b 40.000 - 30.000, c 50.000 + 50.000; keluar dari loket 45.000 + 20.000
  const MASUK = 110000, KELUAR = 65000;

  it('hanya Front Office, Admin, dan SA yang menutup; angka sistem tidak bocor sebelum menghitung', async () => {
    for (const k of ['hr', 'principal', 'kp', 'staff', 'guru', 'ana']) await tutup(k, { uang_fisik: 0 }).expect(403);
    for (const k of ['kp', 'staff', 'guru', 'ana']) await api('get', '/tutup-buku', k).expect(403);
    const s = await get('/tutup-buku/siap', 'front');
    expect(s).toMatchObject({ pertama: true, tutup_sampai: null, dari: geser(0), kas_awal: null, sudah: false });
    expect(JSON.stringify(s)).not.toMatch(/110000|tunai_masuk/);
    expect((await get('/dashboard/ringkasan', 'front')).uang_hari_ini).toBeNull();
    expect((await get('/dashboard/ringkasan', 'hr')).uang_hari_ini.total).toBe(MASUK + 10000);
  });

  it('isian diperiksa, selisih dihitung, dan kas awal hanya ditanya sekali', async () => {
    await tutup('front', { uang_fisik: 100 }).expect(400); // kas awal wajib pada yang pertama
    await tutup('front', { kas_awal: 0, uang_fisik: 100, disetor: 101 }).expect(400);
    await tutup('front', { kas_awal: 0, uang_fisik: 100, belum_tercatat: 10 }).expect(400);
    await tutup('front', { kas_awal: 0, uang_fisik: 100, tanggal: geser(1) }).expect(400);
    // ringkasan sebelum menutup: angka sistem baru tampil setelah uangnya dihitung, dan belum menutup apa pun
    const ringkas = (who: string, b: object) => api('post', '/tutup-buku/ringkasan', who, b);
    for (const k of ['hr', 'principal', 'kp', 'staff', 'guru', 'ana']) await ringkas(k, { kas_awal: 0, uang_fisik: 0 }).expect(403);
    await ringkas('front', { kas_awal: 0 }).expect(400);
    await ringkas('front', { uang_fisik: 100 }).expect(400);
    await ringkas('front', { kas_awal: 200000, uang_fisik: 245000 }).expect(200);
    const r = (await ringkas('front', { kas_awal: 200000, uang_fisik: 240000, disetor: 100000 }).expect(200)).body;
    expect(r).toEqual({ dari: geser(0), tanggal: geser(0), kas_awal: 200000, uang_fisik: 240000, belum_tercatat: 0, disetor: 100000, tunai_masuk: MASUK, tunai_keluar: KELUAR, qris: 10000, transfer: r.transfer, selisih: -5000 });
    expect((await one('SELECT count(*)::int AS n FROM tutup_buku')).n).toBe(0);
    const isi = { kas_awal: 200000, uang_fisik: 240000, disetor: 100000, catatan: 'Kembalian kurang' };
    expect(JSON.stringify((await tutup('front', { ...isi, catatan: '' }).expect(400)).body)).toMatch(/kenapa ada selisih/);
    await tutup('front', { ...isi, selisih: 0 }).expect(409); // uang baru tercatat sesudah ringkasannya dibuka
    const x = (await tutup('front', { ...isi, selisih: -5000 }).expect(201)).body;
    expect([x.catatan, x.hitungan]).toEqual(['Kembalian kurang', undefined]);
    // pemeriksa melihat hitungan yang diganti sesudah selisihnya tampil
    expect((await get(`/tutup-buku/${x.id}`, 'hr')).hitungan).toMatchObject([{ uang_fisik: 245000, selisih: 0 }]);
    pertama = x.id;
    expect(x).toMatchObject({ dari: geser(0), tanggal: geser(0), tunai_masuk: MASUK, tunai_keluar: KELUAR, qris: 10000, selisih: 240000 - (200000 + MASUK - KELUAR), status: 'perlu_diperiksa', rinci: true, boleh_periksa: false, boleh_buka: false });
    await tutup('front2', { uang_fisik: 1 }).expect(409);
    expect((await get('/dashboard/ringkasan', 'front')).uang_hari_ini.total).toBe(MASUK + 10000);
    expect((await get('/tutup-buku', 'front2')).items).toEqual([]);
    await api('get', `/tutup-buku/${pertama}`, 'front2').expect(404);
  });

  it('uang yang dicatat setelah ditutup masuk hari buku berikutnya', async () => {
    const p = await terima('d', 30000);
    expect(p).toMatchObject({ tanggal: geser(0), tanggal_buku: geser(1) });
    expect((await one('SELECT tunai_masuk::int AS n FROM tutup_buku WHERE id = $1', [pertama])).n).toBe(MASUK);
    await expect(ctx.db.query(`INSERT INTO pembayaran (tagihan_id, jumlah, metode, tanggal, tanggal_buku) VALUES ($1, 1, 'tunai', $2, $2) RETURNING tanggal_buku::text AS b`, [tg.d, geser(-3)])).resolves.toEqual([{ b: geser(1) }]);
    await ctx.db.query(`DELETE FROM pembayaran WHERE tagihan_id = $1 AND jumlah = 1`, [tg.d]);
  });

  it('dibuka lagi oleh pemeriksa, bukan yang menutup; uangnya kembali ke tanggalnya', async () => {
    await api('post', `/tutup-buku/${pertama}/buka`, 'front', { alasan: 'Salah hitung' }).expect(403);
    await api('post', `/tutup-buku/${pertama}/buka`, 'hr', {}).expect(400);
    await api('post', `/tutup-buku/${pertama}/buka`, 'hr', { alasan: 'Salah hitung' }).expect(204);
    await api('post', `/tutup-buku/${pertama}/buka`, 'hr', { alasan: 'Salah hitung' }).expect(409);
    expect((await one(`SELECT count(*)::int AS n FROM pembayaran WHERE tanggal_buku <> tanggal`)).n).toBe(0);
    expect(await get('/tutup-buku/siap', 'front')).toMatchObject({ pertama: true, tutup_sampai: null });
  });

  it('beberapa hari ditutup sekaligus, dan hari yang terlewat diingatkan', async () => {
    // semua uang di atas terjadi dua hari lalu, dan hari itu ditutup
    for (const x of ['pembayaran', 'pengeluaran_bayar']) await ctx.db.query(`UPDATE ${x} SET tanggal = $1, tanggal_buku = $1`, [geser(-2)]);
    const x = (await tutup('front', { tanggal: geser(-2), kas_awal: 200000, uang_fisik: 275000, disetor: 75000 }).expect(201)).body;
    expect([x.selisih, x.status, x.tunai_masuk]).toEqual([0, 'cocok', MASUK + 30000]);
    pertama = x.id;
    await terima('d', 20000, { tanggal: geser(-1) });
    expect((await get('/dashboard/antrean', 'front')).tutup_buku).toBe(1);
    expect((await get('/dashboard/antrean', 'hr')).tutup_buku).toBe(0);
    await terima('d', 10000);
    const s = await get('/tutup-buku/siap', 'front'); expect(s).toMatchObject({ pertama: false, dari: geser(-1), kas_awal: 200000 });
    const y = (await tutup('front', { uang_fisik: 225000, kas_awal: 999, catatan: 'Belum tahu' }).expect(201)).body;
    expect(y).toMatchObject({ dari: geser(-1), tanggal: geser(0), kas_awal: 200000, tunai_masuk: 30000, selisih: -5000 });
    // yang bukan terakhir tidak bisa dibuka
    await api('post', `/tutup-buku/${pertama}/buka`, 'hr', { alasan: 'Coba buka' }).expect(409);
  });

  it('selisih dijelaskan yang menghitung, lalu diperiksa orang lain', async () => {
    const id = (await get('/tutup-buku', 'front')).items[0].id;
    await api('patch', `/tutup-buku/${id}/catatan`, 'hr', { catatan: 'x' }).expect(403); await api('patch', `/tutup-buku/${id}/catatan`, 'front2', { catatan: 'x' }).expect(409);
    await api('patch', `/tutup-buku/${id}/catatan`, 'front', { catatan: 'Kembalian kurang' }).expect(204);
    expect((await get('/dashboard/antrean', 'principal')).selisih_kas).toBe(1);
    await api('post', `/tutup-buku/${id}/periksa`, 'front', { hasil: 'Beres' }).expect(403);
    await api('post', `/tutup-buku/${id}/periksa`, 'hr', { hasil: '' }).expect(400);
    await api('post', `/tutup-buku/${id}/periksa`, 'hr', { hasil: 'Diganti kasir' }).expect(204);
    await api('post', `/tutup-buku/${id}/periksa`, 'hr', { hasil: 'Lagi' }).expect(409);
    expect((await get('/dashboard/antrean', 'principal')).selisih_kas).toBe(0);
    const d = await get(`/tutup-buku/${id}`, 'hr'); expect([d.status, d.hasil, d.catatan, d.penerima[0].tunai]).toEqual(['diperiksa', 'Diganti kasir', 'Kembalian kurang', 30000]);
  });

  it('tutup buku lama di mata Front Office tinggal tanggal, selisih, dan status', async () => {
    await ctx.db.query(`UPDATE tutup_buku SET ditutup_at = now() - interval '2 days' WHERE id = $1`, [pertama]);
    const x = await get(`/tutup-buku/${pertama}`, 'front');
    expect([x.rinci, x.tunai_masuk, x.kas_awal, x.uang_fisik, x.selisih, x.status, x.keluar]).toEqual([false, null, null, null, 0, 'cocok', undefined]);
    expect((await get(`/tutup-buku/${pertama}`, 'principal')).tunai_masuk).toBe(MASUK + 30000);
  });

  it('koreksi untuk hari yang sudah ditutup tidak mengubah tutup bukunya dan tidak masuk hitungan kas berikutnya', async () => {
    const p = await one(`SELECT id FROM pembayaran WHERE tagihan_id = $1 AND jumlah = 10000`, [tg.d]);
    const id = (await koreksi('front', { pembayaran_id: p.id, jumlah: 5000 }).expect(201)).body.id; await putusKoreksi(id, 'hr').expect(204);
    const [y, x] = (await get('/tutup-buku', 'hr')).items;
    expect([y.tunai_masuk, y.selisih, y.koreksi, x.koreksi]).toEqual([30000, -5000, -5000, 0]); // -5.000 - (-5.000) = terjelaskan
    const d = await get(`/tutup-buku/${y.id}`, 'hr'); expect(d.koreksi_rinci).toMatchObject([{ jumlah: -5000 }]);
    expect((await one(`SELECT COALESCE(sum(jumlah), 0)::int AS n FROM pembayaran WHERE hitung_tutup AND tanggal_buku > $1`, [geser(0)])).n).toBe(0);
    expect((await one(`SELECT array_agg(DISTINCT tanggal_buku::text) AS b FROM pembayaran WHERE koreksi_id = $1`, [id])).b).toEqual([geser(1)]);
    // pengganti dari koreksi itu bisa dikoreksi lagi, tetap untuk tutup buku yang sama
    const g = await one('SELECT id FROM pembayaran WHERE koreksi_id = $1 AND jumlah > 0', [id]);
    const lagi = (await koreksi('front', { pembayaran_id: g.id, jumlah: 10000 }).expect(201)).body.id; await putusKoreksi(lagi, 'hr').expect(204);
    expect((await get(`/tutup-buku/${y.id}`, 'hr')).koreksi).toBe(0);
    await api('post', `/tutup-buku/${y.id}/buka`, 'hr', { alasan: 'Salah hitung' }).expect(409); // sudah ada koreksinya
  });
});

describe('laporan uang', () => {
  it('dashboard Keuangan dan Laporan Principal memuat pengeluaran menurut hari bukunya', async () => {
    const [{ n }] = await ctx.db.query<{ n: number }>(`SELECT COALESCE(sum(jumlah), 0)::float8 AS n FROM pengeluaran_bayar WHERE to_char(tanggal_buku, 'YYYY-MM') = $1`, [bln()]);
    const k = await get(`/dashboard/keuangan?bulan=${bln()}`, 'hr'), p = await get(`/dashboard/principal?bulan=${bln()}`, 'principal');
    expect([k.pengeluaran.total, k.seri.at(-1).pengeluaran, p.pengeluaran.total]).toEqual([n, n, n]);
    expect(k.pengeluaran.per_kategori.reduce((a: number, x: any) => a + x.total, 0)).toBe(n);
  });
});
