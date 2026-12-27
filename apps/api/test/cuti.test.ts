import { bulanBebasCuti } from '@ecc/shared';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prosesCutiLewat } from '../src/modules/cuti/service';
import { hitungLewat, tambahBulan } from '../src/modules/cuti/tagihan';
import { addUser, bearer, loginAs, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app']; let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {}, uid: Record<string, string> = {}, g: Record<string, string> = {};
const api = (m: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, who: string, body?: object) => { const r = (request(app) as any)[m](url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const hariIni = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const geser = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const isodow = (iso: string) => new Date(iso).getUTCDay() || 7;
const bl = (n: number) => tambahBulan(hariIni, n); // tanggal 1, n bulan dari bulan ini
let lv: { id: string; program_id: number }, jadwal = '', n = 0;

/** Siswa aktif dengan akun, terdaftar setahun lalu. */
async function siswa() {
  const email = `murid${++n}@x.id`, k = `m${n}`;
  uid[k] = await addUser(db, { email, roles: ['Siswa'] }); t[k] = (await loginAs(app, email)).token;
  const [s] = await db.query(`INSERT INTO siswa (no_induk, user_id, nama, tgl_lahir, email, created_at) VALUES ($1,$2,'Murid','2000-01-01',$3, now() - interval '1 year') RETURNING id`, [`ECC-${n}`, uid[k], email]);
  const [e] = await db.query(`INSERT INTO enrollment (siswa_id, program_id, level_id, mulai) VALUES ($1,$2,$3,$4) RETURNING id`, [s.id, lv.program_id, lv.id, geser(hariIni, -300)]);
  return { k, email, id: s.id as string, eid: e.id as string };
}
type S = Awaited<ReturnType<typeof siswa>>;
const tagih = async (s: S, periode: string, tipe = 'bulanan') => (await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: s.id, enrollment_id: s.eid, tipe, periode: periode.slice(0, 7) })).body.id as string;
const bayar = async (id: string) => { const [x] = await db.query('SELECT jumlah::float8 AS j FROM tagihan WHERE id = $1', [id]); await api('post', `/api/keuangan/tagihan/${id}/pembayaran`, 'front', { jumlah: x.j, metode: 'tunai' }).expect(201); };
const ajukan = (s: S, bulan: string, lama = 1) => api('post', '/api/cuti/siswa', s.k, { tanggal_mulai: bulan, lama, alasan: 'Ke luar kota' });
/** Bulan yang sudah berjalan = pengajuan yang dikirim sebelum bulan itu mulai dan baru disetujui sekarang. */
const setujui = async (s: S, bulan: string, lama = 1) => { const id = (await ajukan(s, bulan < hariIni ? bl(1) : bulan, lama).expect(201)).body.id as string; if (bulan < hariIni) await mundur(id, 0); await api('post', `/api/cuti/siswa/${id}/decide`, 'admin', { decision: 'approve' }).expect(204); return id; };
const tagihan = (s: S) => db.query<any>(`SELECT id, periode_mulai::text AS mulai, periode_bulan AS bulan, bulan_dilewati::text[] AS lewat, batal, deskripsi FROM tagihan WHERE siswa_id = $1 AND jenis = 'course_fee' ORDER BY batal, periode_mulai`, [s.id]);
/** Memundurkan cuti seolah-olah dimulai `b` bulan lalu. */
const mundur = (id: string, b: number) => db.query(`UPDATE cuti_siswa SET bulan_mulai = $2::date, tanggal_mulai = $2::date WHERE id = $1`, [id, bl(-b)]);

beforeAll(async () => {
  ({ app, db } = await setup());
  for (const [k, r] of Object.entries({ sa: 'SA', admin: 'Admin', staff: 'Staff', front: 'FrontOffice', principal: 'Principal', x: 'Guru', y: 'Guru' } as const)) { uid[k] = await addUser(db, { email: `${k}@x.id`, roles: [r] }); t[k] = (await loginAs(app, `${k}@x.id`)).token; }
  [lv] = await db.query(`SELECT l.id, l.program_id FROM levels l JOIN programs p ON p.id = l.program_id WHERE p.code = 'inggris' AND l.nama = 'Beginner'`) as any;
  for (const [tipe, harga] of [['bulanan', 300000], ['paket4plus', 250000]]) await api('put', '/api/keuangan/tarif', 'admin', { program_id: lv.program_id, level_id: null, tipe, harga }).expect(204);
  await db.query(`UPDATE settings SET value = '150000' WHERE key = 'biaya_registrasi'`);
  for (const k of ['x', 'y']) g[k] = (await db.query(`INSERT INTO guru (nama, email, status, user_id) VALUES ($1,$2,'approved',$3) RETURNING id`, [`Guru ${k.toUpperCase()}`, `${k}@x.id`, uid[k]]))[0].id;
  const [r] = await db.query(`INSERT INTO ruang (kode) VALUES ('A') RETURNING id`);
  jadwal = (await db.query(`INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status) VALUES ($1,$2,$3,$4,$5,'13:00','14:30',$6,$7,'approved') RETURNING id`,
    [lv.program_id, lv.id, g.x, r.id, isodow(hariIni), geser(hariIni, -100), geser(hariIni, 200)]))[0].id;
});

describe('hitungLewat', () => {
  it('melewati bulan cuti di awal, di tengah, dan lintas tahun', () => {
    expect(hitungLewat('2026-01-01', 4, new Set(['2026-03-01', '2026-04-01']))).toEqual(['2026-03-01', '2026-04-01']);
    expect(hitungLewat('2026-12-01', 1, new Set(['2026-12-01', '2027-01-01']))).toEqual(['2026-12-01', '2027-01-01']);
    expect(hitungLewat('2026-01-01', 1, new Set(['2026-02-01']))).toEqual([]);
  });
});

describe('cuti siswa: pengajuan', () => {
  it('paling lama 2 bulan, bulan tidak lewat atau terlalu jauh, alasan wajib, satu pengajuan menunggu', async () => {
    const s = await siswa();
    await ajukan(s, bl(0), 3).expect(400); await ajukan(s, bl(0), 0).expect(400); await ajukan(s, bl(-1)).expect(400); await ajukan(s, bl(4)).expect(400);
    await api('post', '/api/cuti/siswa', s.k, { tanggal_mulai: bl(1), lama: 1, alasan: ' ' }).expect(400);
    await ajukan(s, bl(1), 2).expect(201); await ajukan(s, bl(2)).expect(409);
  });
  it('hanya siswa yang mengajukan; Staff, Guru, dan Principal tidak memutuskan; cuti siswa lain tidak terlihat', async () => {
    const a = await siswa(), b = await siswa();
    for (const w of ['sa', 'admin', 'staff', 'x', 'principal']) await api('post', '/api/cuti/siswa', w, { tanggal_mulai: bl(1), lama: 1, alasan: 'Tes' }).expect(403);
    const id = (await ajukan(a, bl(1)).expect(201)).body.id;
    for (const w of ['staff', 'x', 'principal', a.k, b.k]) await api('post', `/api/cuti/siswa/${id}/decide`, w, { decision: 'approve' }).expect(403);
    for (const w of ['x', a.k]) await api('get', '/api/cuti/siswa', w).expect(403);
    await api('post', `/api/cuti/siswa/${id}/batal`, b.k).expect(404); await api('post', `/api/cuti/siswa/${id}/kembali`, b.k, { tanggal: hariIni }).expect(404);
    await api('post', `/api/cuti/siswa/${id}/decide`, 'admin', { decision: 'reject' }).expect(400);
    await api('post', `/api/cuti/siswa/${id}/decide`, 'admin', { decision: 'reject', reason: 'Belum bisa' }).expect(204);
    await api('post', `/api/cuti/siswa/${id}/decide`, 'sa', { decision: 'approve' }).expect(409);
    expect((await api('get', '/api/cuti/siswa/saya', a.k)).body.items[0]).toMatchObject({ status: 'rejected', reason: 'Belum bisa' });
    expect((await api('get', '/api/cuti/siswa/saya', b.k)).body.items).toEqual([]);
  });
});

describe('cuti siswa: tagihan', () => {
  it('mulai di tengah bulan: bulan berjalan tetap ditagih, bebas biaya mulai bulan berikutnya, batas ikut bulan bebas', async () => {
    expect([bulanBebasCuti('2027-01-01'), bulanBebasCuti('2027-01-15'), bulanBebasCuti('2027-12-31')]).toEqual(['2027-01-01', '2027-02-01', '2028-01-01']);
    const s = await siswa(), tengah = geser(bl(1), 14); for (const i of [1, 2, 3]) await tagih(s, bl(i));
    const id = (await ajukan(s, tengah, 2).expect(201)).body.id;
    const [c] = (await api('get', '/api/cuti/siswa', 'admin')).body.items.filter((x: any) => x.id === id);
    expect(c).toMatchObject({ tanggal_mulai: tengah, bulan_mulai: bl(2), batas: bl(4) }); expect(c.dampak.map((d: any) => d.aksi)).toEqual(['batal', 'batal']);
    await api('post', `/api/cuti/siswa/${id}/decide`, 'admin', { decision: 'approve' }).expect(204);
    expect((await tagihan(s)).filter((x) => !x.batal).map((x) => x.mulai)).toEqual([bl(1)]);
  });
  it('mulai di tengah bulan: paket mundur sebanyak bulan bebas saja; masuk lagi sebelum bulan bebas tidak mengubah tagihan', async () => {
    const s = await siswa(), tengah = geser(bl(1), 14); await bayar(await tagih(s, bl(1), 'paket4'));
    const id = await setujui(s, tengah, 2);
    expect((await tagihan(s))[0].lewat).toEqual([bl(2), bl(3)]);
    // seolah-olah cutinya mulai kemarin dan bulan bebasnya bulan depan
    await db.query('UPDATE cuti_siswa SET tanggal_mulai = $2::date, bulan_mulai = $3::date WHERE id = $1', [id, geser(hariIni, -1), bl(1)]);
    await api('post', `/api/cuti/siswa/${id}/kembali`, s.k, { tanggal: hariIni }).expect(200);
    expect((await db.query('SELECT lama FROM cuti_siswa WHERE id = $1', [id]))[0]).toEqual({ lama: 0 });
    expect((await tagihan(s)).filter((x) => !x.batal && x.bulan === 4).map((x) => x.lewat)).toEqual([[]]);
  });
  it('tagihan belum dibayar di bulan cuti dibatalkan, bulan itu tidak bisa ditagih lagi, bulan lain tetap', async () => {
    const s = await siswa();
    await tagih(s, bl(0)); await tagih(s, bl(1));
    const id = (await ajukan(s, bl(1), 2).expect(201)).body.id;
    const lihat = async (w: string) => (await api('get', '/api/cuti/siswa?pageSize=100', w)).body.items.find((x: any) => x.id === id);
    expect(await lihat('staff')).toMatchObject({ dampak: [], belum_dibayar: null }); // Staff tidak melihat data uang
    const d = await lihat('front');
    expect(d.dampak.map((x: any) => x.aksi)).toEqual(['batal']); expect(d.belum_dibayar).toBe(600000);
    expect((await tagihan(s)).every((x) => !x.batal)).toBe(true); // melihat dampak tidak mengubah apa pun
    await api('post', `/api/cuti/siswa/${id}/decide`, 'admin', { decision: 'approve' }).expect(204);
    expect((await tagihan(s)).map((x) => [x.mulai, x.batal])).toEqual([[bl(0), false], [bl(1), true]]);
    await api('post', '/api/keuangan/tagihan', 'front', { jenis: 'course_fee', siswa_id: s.id, enrollment_id: s.eid, tipe: 'bulanan', periode: bl(2).slice(0, 7) }).expect(409);
    await api('post', '/api/keuangan/tagihan/generate-bulanan', 'front', { periode: bl(2).slice(0, 7) }).expect(200);
    expect((await tagihan(s)).length).toBe(2);
    expect(await tagih(s, bl(3))).toBeTruthy();
  });
  it('batal sebelum mulai: tagihan yang ikut dibatalkan dibuat lagi', async () => {
    const s = await siswa(); await tagih(s, bl(1));
    await db.query(`UPDATE tagihan SET diskon = 50000, jumlah = jumlah - 50000, diskon_alasan = 'Beasiswa' WHERE siswa_id = $1`, [s.id]);
    const id = await setujui(s, bl(1));
    await api('post', `/api/cuti/siswa/${id}/batal`, s.k).expect(204);
    // diskonnya ikut kembali
    expect((await db.query(`SELECT diskon::int AS diskon, (jumlah_kotor - jumlah)::int AS beda, diskon_alasan FROM tagihan WHERE siswa_id = $1 AND NOT batal`, [s.id]))).toEqual([{ diskon: 50000, beda: 50000, diskon_alasan: 'Beasiswa' }]);
    expect((await tagihan(s)).filter((x) => !x.batal).map((x) => x.mulai)).toEqual([bl(1)]);
    await setujui(s, bl(2));
  });
  it('paket dan bulan yang sudah dibayar mundur, tidak hangus; pendapatan bulanan ikut mundur', async () => {
    await db.query('DELETE FROM tagihan'); // pendapatan dihitung dari semua tagihan
    const s = await siswa(), m = await siswa();
    await bayar(await tagih(s, bl(0), 'paket4')); await bayar(await tagih(m, bl(1)));
    const c = await setujui(s, bl(1), 2); await setujui(m, bl(1), 2);
    const [p] = await tagihan(s), [q] = await tagihan(m);
    expect(p).toMatchObject({ batal: false, lewat: [bl(1), bl(2)] }); expect(p.deskripsi).toMatch(/berlaku s\.d\. .* karena cuti\]$/);
    expect(q).toMatchObject({ batal: false, lewat: [bl(1), bl(2)] }); expect(q.deskripsi).toContain('dipindah ke');
    for (const [x, ok] of [[bl(5), false], [bl(6), true]] as const) expect(!!(await tagih(s, x))).toBe(ok);
    expect(!!(await tagih(m, bl(3)))).toBe(false);
    const akrual = async (b: string) => (await api('get', `/api/dashboard/keuangan?bulan=${b.slice(0, 7)}`, 'sa')).body.bulan_ini.akrual.course_fee;
    // hanya tagihan dua siswa ini di bulan 5; bulan cuti 2 tidak berisi keduanya
    expect(await akrual(bl(5))).toBe(250000); expect(await akrual(bl(2))).toBe(0);
    await api('post', `/api/cuti/siswa/${c}/batal`, 'staff').expect(204);
    expect((await tagihan(s))[0]).toMatchObject({ lewat: [] }); expect((await tagihan(s))[0].deskripsi).not.toContain('karena cuti');
  });
  it('paket yang dibuat setelah cuti disetujui juga melewati bulan cutinya', async () => {
    const s = await siswa(); await setujui(s, bl(1));
    await tagih(s, bl(0), 'paket4');
    expect((await tagihan(s))[0].lewat).toEqual([bl(1)]);
  });
  it('tagihan paket berikutnya yang tertabrak geseran: dibatalkan bila belum dibayar, ikut mundur bila sudah', async () => {
    const s = await siswa(), m = await siswa();
    for (const x of [s, m]) await bayar(await tagih(x, bl(0), 'paket4'));
    await tagih(s, bl(4)); await bayar(await tagih(m, bl(4)));
    await setujui(s, bl(1)); await setujui(m, bl(1));
    expect((await tagihan(s)).map((x) => [x.mulai, x.batal])).toEqual([[bl(0), false], [bl(4), true]]);
    expect((await tagihan(m))[1]).toMatchObject({ mulai: bl(4), batal: false, lewat: [bl(4)] });
  });
  it('konfirmasi bayar yang menunggu harus diputuskan dulu', async () => {
    const s = await siswa(); const id = await tagih(s, bl(1));
    await api('post', `/api/keuangan/tagihan/${id}/klaim`, s.k, { jumlah: 300000, metode: 'tunai' }).expect(201);
    const c = (await ajukan(s, bl(1)).expect(201)).body.id;
    expect((await api('post', `/api/cuti/siswa/${c}/decide`, 'admin', { decision: 'approve' }).expect(409)).body.error.message).toContain('menunggu diperiksa');
    expect((await db.query('SELECT status FROM cuti_siswa WHERE id = $1', [c]))[0].status).toBe('pending');
  });
});

describe('cuti siswa: kartu bayaran dan laporan harian', () => {
  const kotak = async (s: S, bulan: string) => {
    const k = (await api('get', `/api/keuangan/kartu/${s.id}?tahun=${bulan.slice(0, 4)}`, 'front').expect(200)).body;
    return k.program[0]?.bulan.find((b: any) => b.bulan === bulan.slice(0, 7));
  };
  it('bulan cuti ditandai Cuti dan tagihannya hilang dari kartu; setelah masuk lagi kembali ditagih', async () => {
    const s = await siswa(); await tagih(s, bl(0));
    expect(await kotak(s, bl(0))).toMatchObject({ status: expect.stringMatching(/belum_bayar|terlambat/) });
    const id = await setujui(s, bl(0));
    expect(await kotak(s, bl(0))).toMatchObject({ status: 'cuti', tagihan_id: null });
    await api('post', `/api/cuti/siswa/${id}/kembali`, s.k, { tanggal: hariIni }).expect(200);
    expect((await kotak(s, bl(0))).tagihan_id).not.toBeNull();
  });
  it('tahun yang hanya berisi bulan cuti tetap bisa dibuka di kartu', async () => {
    const s = await siswa(), depan = `${Number(hariIni.slice(0, 4)) + 1}-02-01`;
    await db.query(`INSERT INTO cuti_siswa (siswa_id, tanggal_mulai, bulan_mulai, lama, alasan, status) VALUES ($1,$2,$2,1,'Tes','approved')`, [s.id, depan]);
    const k = (await api('get', `/api/keuangan/kartu/${s.id}?tahun=${depan.slice(0, 4)}`, 'front').expect(200)).body;
    expect(k.tahun).toBe(Number(depan.slice(0, 4))); expect(k.program[0].bulan[1].status).toBe('cuti');
  });
  it('paket yang sudah dibayar mundur di kartu: bulan cuti Cuti, bulan pengganti lunas', async () => {
    const s = await siswa(); const id = await tagih(s, bl(0), 'paket4'); await bayar(id);
    await setujui(s, bl(1), 2);
    expect((await Promise.all([0, 1, 2, 3, 4, 5].map((i) => kotak(s, bl(i))))).map((b) => b?.status)).toEqual(['lunas', 'cuti', 'cuti', 'lunas', 'lunas', 'lunas']);
    expect((await kotak(s, bl(5))).tagihan_id).toBe(id); expect((await kotak(s, bl(6)))?.tagihan_id ?? null).toBeNull();
  });
  it('siswa cuti tidak dihitung di laporan harian, juga bila sudah diabsen sebelum cutinya disetujui', async () => {
    const s = await siswa(), lain = await siswa();
    const laporan = async () => (await api('get', `/api/akademik/absensi/laporan?tanggal=${hariIni}`, 'staff').expect(200)).body;
    await api('put', '/api/akademik/absensi', 'x', { jadwal_id: jadwal, tanggal: hariIni, rows: [s, lain].map((m) => ({ siswa_id: m.id, status: 'sakit' })) }).expect(204);
    const awal = await laporan(); expect(awal.tidak_masuk.map((x: any) => x.siswa_id)).toEqual(expect.arrayContaining([s.id, lain.id]));
    await setujui(s, bl(0));
    const kini = await laporan(), ids = kini.tidak_masuk.map((x: any) => x.siswa_id);
    expect(ids).toContain(lain.id); expect(ids).not.toContain(s.id);
    const a = awal.kelas.find((k: any) => k.jadwal_id === jadwal), b = kini.kelas.find((k: any) => k.jadwal_id === jadwal);
    expect([b.sakit, b.siswa, b.peserta]).toEqual([a.sakit - 1, a.siswa - 1, a.peserta - 1]);
  });
});

describe('cuti siswa: absensi, masuk lagi, dan batas 2 bulan', () => {
  const roster = async () => (await api('get', `/api/akademik/absensi/roster?jadwal_id=${jadwal}&tanggal=${hariIni}&pageSize=100`, 'x').expect(200)).body.items.map((x: any) => x.siswa_id);
  const kalender = async (s: S) => (await api('get', `/api/kalender?dari=${hariIni}&sampai=${hariIni}`, s.k)).body.items.filter((x: any) => x.tipe === 'kelas').length;
  it('selama cuti tidak ada di absensi dan kalender; masuk lagi hari ini menagih bulan ini', async () => {
    const s = await siswa(); await tagih(s, bl(0));
    expect(await roster()).toContain(s.id); expect(await kalender(s)).toBe(1);
    const id = await setujui(s, bl(0), 2);
    expect(await roster()).not.toContain(s.id); expect(await kalender(s)).toBe(0);
    await api('put', '/api/akademik/absensi', 'x', { jadwal_id: jadwal, tanggal: hariIni, rows: [{ siswa_id: s.id, status: 'alpa' }] }).expect(400);
    expect((await api('get', `/api/siswa/${s.id}`, 'staff')).body.item).toMatchObject({ status: 'active', cuti: true });
    await ajukan(s, bl(3)).expect(409); await api('post', `/api/cuti/siswa/${id}/batal`, s.k).expect(409);
    await api('post', `/api/cuti/siswa/${id}/kembali`, s.k, { tanggal: geser(hariIni, 45) }).expect(409);
    expect((await api('post', `/api/cuti/siswa/${id}/kembali`, s.k, { tanggal: hariIni }).expect(200)).body.tagihan).toBe(1);
    await api('post', `/api/cuti/siswa/${id}/kembali`, s.k, { tanggal: hariIni }).expect(409);
    expect(await roster()).toContain(s.id);
    expect((await tagihan(s)).filter((x) => !x.batal).map((x) => x.mulai)).toEqual([bl(0)]);
    // cuti yang disambung ditolak, setelah satu bulan belajar boleh
    await ajukan(s, bl(0)).expect(400); await ajukan(s, bl(1)).expect(201);
  });
  it('masuk lagi bulan depan: bulan ini tetap tidak ditagih; paket yang dibatalkan dibuat lagi sebagai paket', async () => {
    const s = await siswa(); await tagih(s, bl(0), 'paket4');
    const id = await setujui(s, bl(0), 2);
    await api('post', `/api/cuti/siswa/${id}/kembali`, 'staff', { tanggal: bl(1) }).expect(200);
    expect((await tagihan(s)).filter((x) => !x.batal).map((x) => [x.mulai, x.bulan])).toEqual([[bl(1), 4]]);
    expect(await roster()).not.toContain(s.id);
  });
  it('bulan yang sudah dibayar kembali ke bulannya bila masuk lagi di bulan yang sama', async () => {
    const s = await siswa(); await bayar(await tagih(s, bl(0)));
    const id = await setujui(s, bl(0));
    expect((await tagihan(s))[0].lewat).toEqual([bl(0)]);
    expect((await api('post', `/api/cuti/siswa/${id}/kembali`, s.k, { tanggal: hariIni }).expect(200)).body.tagihan).toBe(0);
    expect((await tagihan(s)).map((x) => x.lewat)).toEqual([[]]);
  });
  it('masuk lebih awal dari rencana: tagihan bulan berikutnya yang telanjur dibatalkan dibuat lagi, sekali saja', async () => {
    const s = await siswa(); await tagih(s, bl(0)); await tagih(s, bl(1));
    const id = await setujui(s, bl(0), 2);
    expect((await tagihan(s)).filter((x) => !x.batal)).toEqual([]);
    expect((await api('post', `/api/cuti/siswa/${id}/kembali`, s.k, { tanggal: hariIni }).expect(200)).body.tagihan).toBe(2);
    expect((await tagihan(s)).filter((x) => !x.batal).map((x) => x.mulai)).toEqual([bl(0), bl(1)]);
  });
  it('rencana 1 bulan yang belum masuk lagi berlanjut sampai bulan kedua', async () => {
    const s = await siswa(); const id = await setujui(s, bl(0)); await mundur(id, 1);
    await tagih(s, bl(0));
    expect(await prosesCutiLewat(db)).toEqual({ diperpanjang: 1, dinonaktifkan: 0 });
    expect(await prosesCutiLewat(db)).toEqual({ diperpanjang: 0, dinonaktifkan: 0 });
    expect((await tagihan(s)).every((x) => x.batal)).toBe(true);
    expect((await api('get', '/api/cuti/siswa/saya', s.k)).body.items[0]).toMatchObject({ lama: 2, batas: bl(1) });
  });
  it('lewat 2 bulan: nonaktif, tidak bisa masuk, dan aktif lagi hanya dengan membayar pendaftaran', async () => {
    const s = await siswa(); const id = await setujui(s, bl(0), 2); await mundur(id, 2);
    expect(await prosesCutiLewat(db)).toEqual({ diperpanjang: 0, dinonaktifkan: 1 });
    await api('get', '/api/cuti/siswa/saya', s.k).expect(401);
    const masuk = (await loginAs(app, s.email)).res; expect(masuk.status).toBe(403); expect(masuk.body.error.message).toContain('cuti lebih dari 2 bulan');
    expect((await loginAs(app, s.email, 'salah-password')).res.status).toBe(401);
    await api('patch', `/api/access/users/${uid[s.k]}`, 'sa', { status: 'active' }).expect(409);
    await api('post', `/api/siswa/${s.id}/status`, 'staff', { status: 'active', daftar_ulang: { metode: 'tunai' } }).expect(403);
    await api('post', `/api/siswa/${s.id}/status`, 'admin', { status: 'active' }).expect(409);
    await api('post', `/api/siswa/${s.id}/status`, 'admin', { status: 'active', daftar_ulang: { bebas: true } }).expect(400);
    expect((await api('get', `/api/siswa/${s.id}`, 'admin')).body.item).toMatchObject({ status: 'inactive', perlu_daftar_ulang: true });
    await api('post', `/api/siswa/${s.id}/status`, 'admin', { status: 'active', daftar_ulang: { metode: 'tunai' } }).expect(204);
    const reg = await db.query(`SELECT t.jumlah::int AS j, p.jumlah::int AS b FROM tagihan t JOIN pembayaran p ON p.tagihan_id = t.id WHERE t.siswa_id = $1 AND t.jenis = 'registrasi'`, [s.id]);
    expect(reg).toEqual([{ j: 150000, b: 150000 }]);
    expect((await loginAs(app, s.email)).res.status).toBe(200); expect(await roster()).toContain(s.id);
    expect((await tagihan(s)).map((x) => x.mulai)).toEqual([bl(0)]);
    // tidak ditagih dua kali
    for (const status of ['inactive', 'active']) await api('post', `/api/siswa/${s.id}/status`, 'admin', { status }).expect(204);
    expect((await db.query(`SELECT 1 FROM tagihan WHERE siswa_id = $1 AND jenis = 'registrasi'`, [s.id])).length).toBe(1);
  });
  it('siswa yang sudah menyatakan masuk tidak dinonaktifkan; pembebasan tercatat tanpa tagihan', async () => {
    const a = await siswa(); const ia = await setujui(a, bl(0), 2);
    await api('post', `/api/cuti/siswa/${ia}/kembali`, a.k, { tanggal: hariIni }).expect(200); await mundur(ia, 2);
    const b = await siswa(); await mundur(await setujui(b, bl(0), 2), 5);
    expect((await prosesCutiLewat(db)).dinonaktifkan).toBe(1);
    await api('post', `/api/siswa/${b.id}/status`, 'admin', { status: 'active', daftar_ulang: { bebas: true, alasan: 'Sakit lama' } }).expect(204);
    expect((await db.query(`SELECT 1 FROM tagihan WHERE siswa_id = $1 AND jenis = 'registrasi'`, [b.id])).length).toBe(0);
  });
});

describe('cuti guru dan staf', () => {
  beforeEach(() => db.query('DELETE FROM cuti_pegawai'));
  const minta = (who: string, a = geser(hariIni, 1), b = geser(hariIni, 14)) => api('post', '/api/cuti/pegawai', who, { tanggal_mulai: a, tanggal_selesai: b, alasan: 'Urusan keluarga' });
  const kelas1 = geser(hariIni, 7), kelas2 = geser(hariIni, 14);
  it('hanya Guru dan Staff yang mengajukan, tanggal diperiksa, tidak tumpang tindih', async () => {
    for (const w of ['sa', 'admin', 'principal']) await minta(w).expect(403);
    await minta('x', geser(hariIni, -1)).expect(400); await minta('x', geser(hariIni, 3), geser(hariIni, 2)).expect(400);
    const id = (await minta('x').expect(201)).body.id; await minta('x', geser(hariIni, 30), geser(hariIni, 31)).expect(409);
    for (const w of ['staff', 'x', 'y']) await api('post', `/api/cuti/pegawai/${id}/decide`, w, { decision: 'approve' }).expect(403);
    await api('post', `/api/cuti/pegawai/${id}/decide`, 'admin', { decision: 'approve' }).expect(204);
    await minta('x', kelas2, geser(hariIni, 20)).expect(400); await minta('x', geser(hariIni, 15), geser(hariIni, 20)).expect(201);
  });
  it('alasan dan pengajuan yang menunggu hanya untuk Admin/SA; Staff melihat cuti guru yang disetujui', async () => {
    await minta('x').expect(201); await minta('staff').expect(201);
    expect((await api('get', '/api/dashboard/antrean', 'admin')).body.cuti).toBeGreaterThanOrEqual(2);
    expect((await api('get', '/api/cuti/pegawai?status=all', 'staff')).body.total).toBe(0);
    await db.query(`UPDATE cuti_pegawai SET status = 'approved'`);
    const r = (await api('get', '/api/cuti/pegawai?status=all', 'staff')).body; expect(r.items.map((x: any) => [x.guru, x.alasan])).toEqual([[true, null]]);
    expect((await api('get', '/api/cuti/pegawai?status=approved', 'admin')).body.items.length).toBe(2);
    await api('get', '/api/cuti/pegawai', 'x').expect(403);
    const punyaX = (await api('get', '/api/cuti/pegawai/saya', 'x')).body.items[0].id; await api('post', `/api/cuti/pegawai/${punyaX}/batal`, 'y').expect(404);
    await api('post', `/api/cuti/pegawai/${punyaX}/batal`, 'x').expect(204);
  });
  it('akun Guru yang juga Admin atau SA bisa memutuskan cutinya sendiri; Guru saja tidak', async () => {
    for (const [w, r] of [['ga', 'Admin'], ['gs', 'SA']] as const) { uid[w] = await addUser(db, { email: `${w}@x.id`, roles: ['Guru', r] }); t[w] = (await loginAs(app, `${w}@x.id`)).token; }
    const a = (await minta('ga').expect(201)).body.id, s = (await minta('gs').expect(201)).body.id;
    await api('post', `/api/cuti/pegawai/${a}/decide`, 'x', { decision: 'approve' }).expect(403);
    await api('post', `/api/cuti/pegawai/${a}/decide`, 'ga', { decision: 'approve' }).expect(204);
    await api('post', `/api/cuti/pegawai/${s}/decide`, 'gs', { decision: 'approve' }).expect(204);
  });
  it('kelas tanpa pengganti dihitung untuk Staff, Admin, dan SA sampai diisi; tidak untuk guru', async () => {
    const hitung = async () => Promise.all(['staff', 'admin', 'sa', 'x', 'principal'].map(async (w) => (await api('get', '/api/dashboard/antrean', w)).body.pengganti));
    const id = (await minta('x').expect(201)).body.id; expect(await hitung()).toEqual([0, 0, 0, 0, 0]);
    await api('post', `/api/cuti/pegawai/${id}/decide`, 'admin', { decision: 'approve' }).expect(204); expect(await hitung()).toEqual([2, 2, 2, 0, 0]);
    const atur = (tanggal: string, b: object) => api('put', '/api/pertemuan', 'staff', { pertemuan: [{ jadwal_id: jadwal, tanggal }], alasan: 'Cuti', ...b });
    await atur(kelas1, { guru_id: g.y }).expect(204); expect((await hitung())[0]).toBe(1);
    // pengganti yang kemudian cuti: kelasnya kembali perlu diatur
    await db.query(`INSERT INTO cuti_pegawai (user_id, tanggal_mulai, tanggal_selesai, alasan, status) VALUES ($1,$2,$2,'Sakit','approved')`, [uid.y, kelas1]); expect((await hitung())[0]).toBe(2);
    await db.query(`INSERT INTO kegiatan (judul, jenis, tanggal_mulai, tanggal_selesai) VALUES ('Libur','libur',$1,$1)`, [kelas2]); expect((await hitung())[0]).toBe(1);
    await db.query('DELETE FROM kegiatan'); await db.query('DELETE FROM pertemuan');
    await api('post', `/api/cuti/pegawai/${id}/batal`, 'admin').expect(204); expect((await hitung())[0]).toBe(0);
  });
  it('kelas terdampak mengikuti guru pengganti; guru yang cuti tidak bisa menggantikan', async () => {
    const id = (await minta('x').expect(201)).body.id; await api('post', `/api/cuti/pegawai/${id}/decide`, 'sa', { decision: 'approve' }).expect(204);
    const kelas = async () => (await api('get', '/api/cuti/pegawai?status=approved', 'staff')).body.items.find((x: any) => x.id === id).kelas.map((k: any) => [k.tanggal, k.status, k.pengganti]);
    expect(await kelas()).toEqual([[kelas1, 'belum', null], [kelas2, 'belum', null]]);
    const y = (await minta('y', kelas2, kelas2).expect(201)).body.id; await api('post', `/api/cuti/pegawai/${y}/decide`, 'admin', { decision: 'approve' }).expect(204);
    const ganti = (tanggal: string) => api('put', '/api/pertemuan', 'staff', { pertemuan: [{ jadwal_id: jadwal, tanggal }], guru_id: g.y, alasan: 'Cuti' });
    expect((await ganti(kelas2).expect(409)).body.error.message).toContain('cuti');
    const form = (await api('get', `/api/pertemuan?jadwal_id=${jadwal}&tanggal=${kelas1}`, 'staff')).body.guru.find((x: any) => x.id === g.y);
    expect(form.bentrok).toEqual([`${jadwal}:${kelas2}`]);
    await ganti(kelas1).expect(204);
    expect(await kelas()).toEqual([[kelas1, 'diganti', 'Guru Y'], [kelas2, 'belum', null]]);
    await api('delete', `/api/pertemuan/${jadwal}/${kelas1}`, 'staff').expect(409);
  });
});
