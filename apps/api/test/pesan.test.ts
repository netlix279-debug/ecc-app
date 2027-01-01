import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { addUser, bearer, loginAs, PASSWORD, setup } from './helpers';

let app: ReturnType<typeof createApp>;
let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {};
let progInggris = 0, lvBeginner = '', siswaA = '', siswaB = '';
const api = (m: 'get' | 'post' | 'patch' | 'put', url: string, who: string, body?: object) => {
  const r = (request(app) as any)[m](url).set(bearer(t[who]!));
  return body ? r.send(body) : r;
};
const png = { nama: 'b.png', tipe: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64') };
async function daftar(n: number, extra: object = {}) {
  await request(app).post('/api/public/registrasi').send({ nama: `Murid ${'abcdefghij'[n % 10]}${'klmnopqrst'[Math.floor(n / 10) % 10]}`, alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', tgl_lahir: '2000-01-01', email: `murid${n}@x.id`, password: PASSWORD, setuju: true, metode: 'transfer', hp: '081200000000', programs: [{ program_id: progInggris, level_id: lvBeginner }], bukti: png, ...extra }).expect(201);
  const list = (await api('get', `/api/registrasi?q=murid${n}@x.id`, 'front')).body.items;
  await api('post', `/api/registrasi/${list[0].id}/decide`, 'admin', { decision: 'approve' }).expect(204);
  return (await api('get', `/api/siswa?q=murid${n}@x.id`, 'admin')).body.items[0].id as string;
}
const umum = (extra: object = {}) => ({ jenis: 'umum', judul: 'Libur', isi: 'Halo {nama}, besok libur.', kanal: ['inapp'], target: { tipe: 'semua' }, ...extra });

beforeAll(async () => {
  const s = await setup();
  db = s.db; app = createApp({ db });
  for (const [k, roles] of Object.entries({ sa: ['SA'], admin: ['Admin'], admin2: ['Admin'], staff: ['Staff'], front: ['FrontOffice'], principal: ['Principal'], guru: ['Guru'] })) await addUser(db, { email: `${k}@x.id`, roles: roles as any });
  for (const k of ['sa', 'admin', 'admin2', 'staff', 'front', 'principal', 'guru']) t[k] = (await loginAs(app, `${k}@x.id`)).token;
  const pr = (await request(app).get('/api/public/info')).body;
  progInggris = pr.programs.find((p: any) => p.code === 'inggris').id;
  lvBeginner = pr.levels.find((l: any) => l.nama === 'Beginner').id;
  siswaA = await daftar(1); siswaB = await daftar(2);
  await daftar(3);
  t.siswaA = (await loginAs(app, 'murid1@x.id')).token; t.siswaB = (await loginAs(app, 'murid2@x.id')).token;
  const [g] = await db.query<{ id: string }>(`INSERT INTO guru (nama, email, status, user_id) VALUES ('Bu Guru','guru@x.id','approved',(SELECT id FROM users WHERE email='guru@x.id')) RETURNING id`);
  const [rg] = await db.query<{ id: string }>(`INSERT INTO ruang (kode) VALUES ('A1') RETURNING id`);
  await db.query(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,1,'09:00','10:00','2026-01-01','2026-12-31','approved')`, [progInggris, lvBeginner, g!.id, rg!.id]);
});

describe('pesan umum', () => {
  let id = '';
  it('hak membuat: Guru/Front Office/Principal/Admin/SA boleh, Siswa dan Staff tidak; validasi per field', async () => {
    for (const w of ['siswaA', 'staff']) await api('post', '/api/pesan', w, umum()).expect(403);
    const e = await api('post', '/api/pesan', 'front', umum({ judul: '', kanal: [] })).expect(400);
    expect(e.body.error.details.judul).toBeTruthy(); expect(e.body.error.details.kanal).toBeTruthy();
    const pv = await api('post', '/api/pesan/preview', 'front', umum()).expect(200);
    expect(pv.body).toEqual({ jumlah: null, ada: true, contoh: [] }); // jumlah siswa bukan untuk Front Office
    expect((await api('post', '/api/pesan/preview', 'admin', umum()).expect(200)).body.jumlah).toBe(3);
    id = (await api('post', '/api/pesan', 'front', umum()).expect(201)).body.id;
    expect((await api('get', '/api/pesan/inbox', 'siswaA')).body.items).toHaveLength(0); // belum terkirim sebelum disetujui
  });
  it('pembuat tidak bisa menyetujui sendiri; Admin menyetujui dan pesan terkirim', async () => {
    await api('post', `/api/pesan/${id}/decide`, 'front', { decision: 'approve' }).expect(403);
    await api('post', `/api/pesan/${id}/decide`, 'guru', { decision: 'approve' }).expect(404); // guru hanya melihat pesannya sendiri
    const r = await api('post', `/api/pesan/${id}/decide`, 'admin', { decision: 'approve' }).expect(200);
    expect(r.body).toEqual({ siswa: 3, terkirim: 3, gagal: 0 });
    await api('post', `/api/pesan/${id}/decide`, 'admin2', { decision: 'approve' }).expect(409); // tidak terkirim dua kali
    expect((await api('get', `/api/pesan/${id}`, 'admin')).body.status).toBe('terkirim');
  });
  it('inbox siswa: hanya pesannya, bisa ditandai dibaca', async () => {
    const a = (await api('get', '/api/pesan/inbox', 'siswaA')).body;
    expect(a.items).toHaveLength(1); expect(a.belum_dibaca).toBe(1); expect(a.items[0].isi).toContain('Murid bk');
    await api('post', `/api/pesan/inbox/${a.items[0].id}/baca`, 'siswaA').expect(204);
    expect((await api('get', '/api/pesan/inbox', 'siswaA')).body.belum_dibaca).toBe(0);
    await api('post', `/api/pesan/inbox/${a.items[0].id}/baca`, 'siswaB').expect(204);
    expect((await api('get', '/api/pesan/inbox', 'siswaA')).body.belum_dibaca).toBe(0);
    await api('get', '/api/pesan/inbox', 'front').expect(403);
  });
  it('tolak butuh alasan; SA boleh override; pesan own hanya terlihat pembuat', async () => {
    const id2 = (await api('post', '/api/pesan', 'front', umum({ judul: 'B' })).expect(201)).body.id;
    const e = await api('post', `/api/pesan/${id2}/decide`, 'admin', { decision: 'reject' }).expect(400);
    expect(e.body.error.details.reason).toBeTruthy();
    await api('post', `/api/pesan/${id2}/decide`, 'admin', { decision: 'reject', reason: 'Isi kurang jelas' }).expect(204);
    const gid = (await api('post', '/api/pesan', 'guru', umum({ judul: 'Dari guru' })).expect(201)).body.id;
    expect((await api('get', '/api/pesan', 'front')).body.items.every((x: any) => x.created_by === (null as any) || x.pembuat !== 'x')).toBe(true);
    await api('get', `/api/pesan/${gid}`, 'front').expect(404);
    await api('get', `/api/pesan/${gid}`, 'admin').expect(200);
    const sid = (await api('post', '/api/pesan', 'sa', umum({ judul: 'SA' })).expect(201)).body.id;
    await api('post', `/api/pesan/${sid}/decide`, 'sa', { decision: 'approve' }).expect(200);
  });
  it('pesan promosi hanya ke siswa yang setuju info promo; pesan lain tetap ke semua', async () => {
    await db.query('UPDATE siswa SET setuju_promosi = (id = $1)', [siswaA]);
    const jumlah = async (target: object) => (await api('post', '/api/pesan/preview', 'admin', umum({ target })).expect(200)).body.jumlah;
    expect(await jumlah({ tipe: 'semua' })).toBe(3);
    expect(await jumlah({ tipe: 'semua', promosi: true })).toBe(1);
    const pid = (await api('post', '/api/pesan', 'front', umum({ judul: 'Promo', target: { tipe: 'semua', promosi: true } })).expect(201)).body.id;
    expect((await api('post', `/api/pesan/${pid}/decide`, 'admin', { decision: 'approve' }).expect(200)).body.siswa).toBe(1);
  });
  it('Guru hanya menjangkau siswa kelasnya; kegagalan per penerima dicatat', async () => {
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM siswa`) as any;
    expect((await api('post', '/api/pesan/preview', 'guru', umum()).expect(200)).body.jumlah).toBe(n); // semua siswa ada di level Beginner kelas guru
    await db.query(`UPDATE siswa SET user_id = NULL WHERE id = $1`, [siswaB]);
    const mid = (await api('post', '/api/pesan', 'front', umum({ judul: 'Uji gagal', target: { tipe: 'siswa', siswa_ids: [siswaB] } })).expect(201)).body.id;
    const r = (await api('post', `/api/pesan/${mid}/decide`, 'admin', { decision: 'approve' }).expect(200)).body;
    expect(r).toEqual({ siswa: 1, terkirim: 0, gagal: 1 });
    expect((await api('get', `/api/pesan/${mid}/penerima`, 'admin')).body.items[0].status).toBe('gagal');
  });
});

describe('blast tagihan', () => {
  it('hanya siswa dengan sisa tagihan; placeholder total/rincian; Guru tidak boleh', async () => {
    await request(app).put('/api/keuangan/tarif').set(bearer(t.admin!)).send({ program_id: progInggris, level_id: null, tipe: 'bulanan', harga: 300000 }).expect(204);
    const enr = (await api('get', `/api/keuangan/siswa/${siswaA}/enrollment`, 'front')).body.items[0].id;
    await db.query(`UPDATE registrasi SET created_at = '2025-12-01'`); // siswa lama, supaya bulan lampau boleh ditagih
    const tid = (await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: siswaA, enrollment_id: enr, tipe: 'bulanan', periode: '2026-01' })).body.id;
    await db.query(`UPDATE tagihan SET jatuh_tempo = '2026-01-10' WHERE id = $1`, [tid]);
    const body = { jenis: 'tagihan', judul: 'Tagihan', isi: 'Yth {nama}, sisa {total_tagihan}:\n{rincian}', kanal: ['inapp'], target: { tipe: 'semua' } };
    await api('post', '/api/pesan', 'guru', body).expect(403);
    await api('post', '/api/pesan', 'principal', body).expect(403);
    expect((await api('post', '/api/pesan/preview', 'admin', body)).body.jumlah).toBe(1);
    const id = (await api('post', '/api/pesan', 'front', body).expect(201)).body.id;
    await api('post', `/api/pesan/${id}/decide`, 'admin', { decision: 'approve' }).expect(200);
    const msg = (await api('get', '/api/pesan/inbox', 'siswaA')).body.items.find((x: any) => x.jenis === 'tagihan');
    expect(msg.isi).toContain('Rp 300.000'); expect(msg.isi).toContain('jatuh tempo 2026-01-10');
    expect((await api('get', '/api/pesan/inbox', 'siswaB')).body.items.some((x: any) => x.jenis === 'tagihan')).toBe(false);
    expect((await api('get', '/api/pesan?jenis=tagihan', 'principal')).body.items).toHaveLength(1); // principal read-only
    await api('post', `/api/keuangan/tagihan/${tid}/pembayaran`, 'front', { jumlah: 300000, metode: 'tunai' }).expect(201);
    const e = await api('post', '/api/pesan', 'front', body).expect(400);
    expect(e.body.error.details.target).toBeTruthy(); // semua sudah lunas
  });
});

describe('ubah data siswa', () => {
  let cid = '';
  it('siswa mengajukan; email tidak boleh; tanpa perubahan ditolak; satu pending sekaligus', async () => {
    await api('post', '/api/siswa-perubahan', 'staff', { alamat: 'x' }).expect(403);
    await api('post', '/api/siswa-perubahan', 'siswaA', { email: 'baru@x.id' }).expect(400);
    await api('post', '/api/siswa-perubahan', 'siswaA', { nama: 'Murid bk' }).expect(400);
    cid = (await api('post', '/api/siswa-perubahan', 'siswaA', { alamat: 'Jl. Baru 5', hp: '081299999999' }).expect(201)).body.id;
    await api('post', '/api/siswa-perubahan', 'siswaA', { alamat: 'Lain' }).expect(409);
    const me = (await api('get', '/api/siswa-perubahan/saya', 'siswaA')).body;
    expect(me.pending.payload.alamat).toBe('Jl. Baru 5');
    expect((await api('get', '/api/siswa/' + siswaA, 'admin')).body.item.alamat).toBe('Jl. Uji 1'); // belum berubah
  });
  it('staff melihat tapi tidak memutuskan; admin menyetujui dan data berubah', async () => {
    const l = (await api('get', '/api/siswa-perubahan', 'staff')).body;
    expect(l.items).toHaveLength(1); expect(l.canDecide).toBe(false);
    await api('post', `/api/siswa-perubahan/${cid}/decide`, 'staff', { decision: 'approve' }).expect(403);
    await api('post', `/api/siswa-perubahan/${cid}/decide`, 'admin', { decision: 'approve' }).expect(204);
    const s = (await api('get', '/api/siswa/' + siswaA, 'admin')).body.item;
    expect(s.alamat).toBe('Jl. Baru 5'); expect(s.hp).toBe('081299999999');
    await api('post', `/api/siswa-perubahan/${cid}/decide`, 'admin', { decision: 'approve' }).expect(409);
  });
  it('ditolak butuh alasan; bisa dibatalkan pemilik; siswa di bawah umur tetap wajib wali', async () => {
    const id = (await api('post', '/api/siswa-perubahan', 'siswaA', { sekolah: 'SMA 1' }).expect(201)).body.id;
    await api('post', `/api/siswa-perubahan/${id}/decide`, 'admin', { decision: 'reject' }).expect(400);
    await api('post', `/api/siswa-perubahan/${id}/decide`, 'admin', { decision: 'reject', reason: 'Tidak sesuai' }).expect(204);
    expect((await api('get', '/api/siswa-perubahan/saya', 'siswaA')).body.terakhir.status).toBe('rejected');
    const id2 = (await api('post', '/api/siswa-perubahan', 'siswaA', { sekolah: 'SMA 2' }).expect(201)).body.id;
    await api('post', `/api/siswa-perubahan/${id2}/cancel`, 'siswaB').expect(404);
    await api('post', `/api/siswa-perubahan/${id2}/cancel`, 'siswaA').expect(204);
    await api('post', '/api/siswa-perubahan', 'siswaA', { tgl_lahir: new Date(Date.now() - 10 * 365.25 * 864e5).toISOString().slice(0, 10) }).expect(400); // jadi <18 tanpa wali
  });
});

describe('antrean tindakan', () => {
  it('menghitung pekerjaan menunggu sesuai peran', async () => {
    const id = (await api('post', '/api/pesan', 'front', umum({ judul: 'Antrean' })).expect(201)).body.id;
    const a = (await api('get', '/api/dashboard/antrean', 'admin').expect(200)).body;
    expect(a.pesan).toBeGreaterThanOrEqual(1); expect(a).toHaveProperty('registrasi');
    const g = (await api('get', '/api/dashboard/antrean', 'guru').expect(200)).body;
    expect(g).toEqual({ payroll: 0, payroll_siapkan: 0, slip_terkunci: 0, berhenti_kosong: 0, absensi_gaji: 0, slip: 0, petugas_ujian: 0, stok_opname: 0, registrasi: 0, approval: 0, tarif: 0, cuti: 0, pengganti: 0, perubahan_siswa: 0, pesan: 0, blast_tagihan: 0, klaim_bayar: 0, reset_password: 0, absensi: 0, pengeluaran: 0, bayar_pengeluaran: 0, koreksi_kas: 0, selisih_kas: 0, tutup_buku: 0, gratis_habis: 0, privat_habis: 0 });
    await api('post', `/api/pesan/${id}/decide`, 'admin', { decision: 'reject', reason: 'tes' }).expect(204);
    expect((await api('get', '/api/dashboard/antrean', 'admin')).body.pesan).toBe(a.pesan - 1);
  });
});

describe('keamanan: akun Siswa tidak boleh menyentuh data admin', () => {
  it('pendaftaran orang lain (daftar, detail, bukti, keputusan, pengaturan) ditolak 403', async () => {
    const list = (await api('get', '/api/registrasi', 'staff').expect(200)).body.items;
    const id = list[0].id;
    for (const [m, url] of [['get', '/api/registrasi'], ['get', `/api/registrasi/${id}`], ['get', `/api/registrasi/${id}/bukti`], ['get', '/api/registrasi/settings/all']] as const)
      await api(m, url, 'siswaA').expect(403);
    await api('post', `/api/registrasi/${id}/bukti`, 'siswaA', png).expect(403);
    await api('post', `/api/registrasi/${id}/decide`, 'siswaA', { decision: 'approve' }).expect(403);
    await api('post', `/api/registrasi/${id}/cancel`, 'siswaA').expect(403);
  });
  it('siswa tidak bisa mengubah data siswa lain atau dirinya langsung (harus lewat approval)', async () => {
    await api('patch', `/api/siswa/${siswaB}`, 'siswaA', { nama: 'Diretas' }).expect(403);
    await api('patch', `/api/siswa/${siswaA}`, 'siswaA', { nama: 'Langsung' }).expect(403);
    await api('post', `/api/siswa/${siswaB}/status`, 'siswaA', { status: 'inactive' }).expect(403);
    await api('post', `/api/siswa/${siswaA}/enrollments`, 'siswaA', { program_id: progInggris, level_id: lvBeginner }).expect(403);
    expect((await api('get', '/api/siswa', 'siswaA')).body.items).toHaveLength(1); // hanya dirinya
    await api('get', `/api/siswa/${siswaB}`, 'siswaA').expect(404);
  });
});
