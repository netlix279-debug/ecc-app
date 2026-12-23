import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { addUser, bearer, loginAs, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app']; let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {}, uid: Record<string, string> = {}, sid: Record<string, string> = {};
const api = (m: 'get' | 'post', url: string, who: string, body?: object) => { const r = (request(app) as any)[m](url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const besok = new Date(Date.now() + 31 * 36e5).toISOString().slice(0, 10);
const masuk = async (k: string, roles: any[]) => { uid[k] = await addUser(db, { email: `${k}@x.id`, roles }); t[k] = (await loginAs(app, `${k}@x.id`)).token; };
const daftar = async (dasar: string, who: string, q = '') => (await api('get', `${dasar}/bisa-disetujui${q}`, who).expect(200)).body;
const setujui = async (dasar: string, who: string, ids: string[]) => (await api('post', `${dasar}/setujui-banyak`, who, { ids }).expect(200)).body;
const ids = (d: any) => d.items.map((x: any) => x.id);

beforeAll(async () => {
  ({ app, db } = await setup());
  await masuk('sa', ['SA']); await masuk('admin', ['Admin']); await masuk('staff', ['Staff']); await masuk('ga', ['Guru', 'Admin']); await masuk('guru', ['Guru']);
  const nama: Record<string, string> = { s1: 'Murid Satu', s2: 'Murid Dua', s3: 'Murid Tiga' };
  for (const k of ['s1', 's2', 's3']) {
    await masuk(k, ['Siswa']);
    sid[k] = (await db.query<{ id: string }>(`INSERT INTO siswa (no_induk, user_id, nama, tgl_lahir, email, hp, created_at) VALUES ($1,$2,$3,'2000-01-01',$4,'081200000000', now() - interval '1 year') RETURNING id`, [`ECC-${k}`, uid[k], nama[k], `${k}@x.id`]))[0]!.id;
  }
});

describe('setujui semua: izin', () => {
  it('hanya yang boleh memutuskan; id wajib, maksimal 200; pendaftaran tidak punya setujui semua', async () => {
    for (const d of ['/api/siswa-perubahan', '/api/pesan', '/api/cuti/siswa', '/api/cuti/pegawai']) for (const w of ['staff', 'guru', 's1']) {
      await api('get', `${d}/bisa-disetujui?jenis=umum`, w).expect(403);
      await api('post', `${d}/setujui-banyak`, w, { ids: [uid.sa] }).expect(403);
    }
    for (const w of ['guru', 's1']) { await api('get', '/api/keuangan/klaim/bisa-disetujui', w).expect(403); await api('post', '/api/keuangan/klaim/setujui-banyak', w, { ids: [uid.sa] }).expect(403); }
    await api('post', '/api/pesan/setujui-banyak', 'admin', { ids: [] }).expect(400);
    await api('post', '/api/pesan/setujui-banyak', 'admin', { ids: ['bukan-id'] }).expect(400);
    await api('post', '/api/pesan/setujui-banyak', 'admin', { ids: Array(201).fill(uid.sa) }).expect(400);
    expect((await setujui('/api/cuti/siswa', 'admin', [uid.sa!])).gagal).toEqual([{ id: uid.sa, alasan: 'Pengajuan cuti tidak ditemukan.' }]);
    await api('post', '/api/registrasi/setujui-banyak', 'admin', { ids: [uid.sa] }).expect(404);
  });
});

describe('setujui semua: ubah data siswa', () => {
  it('yang tidak lolos pemeriksaan tetap menunggu, sisanya berlaku; id ganda dan ulangan tidak diproses dua kali', async () => {
    for (const k of ['s1', 's2', 's3']) await api('post', '/api/siswa-perubahan', k, { alamat: `Jl. Baru ${k}` }).expect(201);
    // s2 ternyata di bawah umur tanpa data wali: tidak lolos validasi saat disetujui
    await db.query(`UPDATE siswa_perubahan SET payload = payload || '{"tgl_lahir":"2015-01-01"}' WHERE siswa_id = $1`, [sid.s2]);
    const d = await daftar('/api/siswa-perubahan', 'admin');
    expect(d).toMatchObject({ total: 3, dilewati: 0 });
    expect(d.items[0]).toMatchObject({ judul: 'Murid Satu (ECC-s1)', ket: 'alamat menjadi Jl. Baru s1' });
    const h = await setujui('/api/siswa-perubahan', 'admin', [...ids(d), ids(d)[0]]);
    expect(h.disetujui).toBe(2); expect(h.gagal).toHaveLength(1); expect(h.gagal[0].id).toBe(d.items[1].id); expect(h.gagal[0].alasan).toMatch(/^Wali nama: Wajib diisi/);
    expect((await db.query<any>('SELECT alamat FROM siswa ORDER BY no_induk')).map((x) => x.alamat)).toEqual(['Jl. Baru s1', null, 'Jl. Baru s3']);
    expect(ids(await daftar('/api/siswa-perubahan', 'sa'))).toEqual([d.items[1].id]);
    expect((await setujui('/api/siswa-perubahan', 'admin', [d.items[0].id])).gagal[0].alasan).toMatch(/sudah diproses/);
  });
});

describe('setujui semua: pesan dan pengingat', () => {
  it('per jenis; buatan sendiri dilewati kecuali SA; terkirim satu kali', async () => {
    const kirim = async (who: string, judul: string) => (await api('post', '/api/pesan', who, { jenis: 'umum', judul, isi: 'Halo {nama}', kanal: ['inapp'], target: { tipe: 'semua' } }).expect(201)).body.id;
    const a = await kirim('staff', 'Dari staf'), b = await kirim('admin', 'Dari admin');
    await db.query(`INSERT INTO pesan (jenis, judul, isi, kanal, target, created_by) VALUES ('tagihan','Ingat','x','{inapp}','{"tipe":"semua"}',$1)`, [uid.staff]);
    await api('get', '/api/pesan/bisa-disetujui', 'admin').expect(400); // jenis wajib
    const d = await daftar('/api/pesan', 'admin', '?jenis=umum');
    expect(ids(d)).toEqual([a]); expect(d.dilewati).toBe(1);
    const h = await setujui('/api/pesan', 'admin', [a, b]);
    expect(h).toEqual({ disetujui: 1, gagal: [{ id: b, alasan: expect.stringMatching(/buatan sendiri/) }] });
    expect(await setujui('/api/pesan', 'sa', ids(await daftar('/api/pesan', 'sa', '?jenis=umum')))).toEqual({ disetujui: 1, gagal: [] });
    expect((await setujui('/api/pesan', 'sa', [a])).disetujui).toBe(0);
    expect((await api('get', '/api/pesan/inbox', 's1')).body.total).toBe(2);
    expect((await daftar('/api/pesan', 'admin', '?jenis=tagihan')).items).toMatchObject([{ judul: 'Ingat' }]);
  });
});

describe('setujui semua: cuti', () => {
  it('siswa: semua yang menunggu disetujui', async () => {
    for (const k of ['s1', 's2']) await api('post', '/api/cuti/siswa', k, { tanggal_mulai: besok, lama: 1, alasan: 'Ke luar kota' }).expect(201);
    const d = await daftar('/api/cuti/siswa', 'admin');
    expect(d.items[0]).toMatchObject({ judul: 'Murid Satu (ECC-s1)', ket: `mulai ${besok}, bebas biaya 1 bulan` });
    expect(await setujui('/api/cuti/siswa', 'admin', ids(d))).toEqual({ disetujui: 2, gagal: [] });
    expect((await daftar('/api/cuti/siswa', 'admin')).total).toBe(0);
  });
  it('guru dan staf: cuti sendiri dilewati untuk Admin; yang tanggalnya lewat gagal', async () => {
    for (const k of ['staff', 'ga', 'guru']) await api('post', '/api/cuti/pegawai', k, { tanggal_mulai: besok, tanggal_selesai: besok, alasan: 'Keluarga' }).expect(201);
    await db.query(`UPDATE cuti_pegawai SET tanggal_mulai = '2026-01-01', tanggal_selesai = '2026-01-02' WHERE user_id = $1`, [uid.guru]);
    const d = await daftar('/api/cuti/pegawai', 'ga');
    expect(d).toMatchObject({ total: 2, dilewati: 1 });
    const h = await setujui('/api/cuti/pegawai', 'ga', ids(await daftar('/api/cuti/pegawai', 'sa')));
    expect(h.disetujui).toBe(1); expect(h.gagal.map((g: any) => g.alasan).sort()).toEqual(['Anda tidak boleh menyetujui cuti sendiri.', 'Tanggal cutinya sudah lewat.']);
  });
});

describe('setujui semua: pembayaran dari siswa', () => {
  it('staf bisa; yang melebihi sisa tetap menunggu, yang lain tercatat sekali', async () => {
    const tag = async (k: string) => (await db.query<{ id: string }>(`INSERT INTO tagihan (nomor, siswa_id, jenis, deskripsi, jumlah_kotor, jumlah, jatuh_tempo) VALUES ($1,$2,'ujian','Ujian',100000,100000,'2026-12-31') RETURNING id`, [`INV-${k}`, sid[k]]))[0]!.id;
    const a = await tag('s1'), b = await tag('s3');
    for (const [k, x] of [['s1', a], ['s3', b]] as const) await api('post', `/api/keuangan/tagihan/${x}/klaim`, k, { jumlah: 100000, metode: 'qris' }).expect(201);
    await api('post', `/api/keuangan/tagihan/${b}/pembayaran`, 'staff', { jumlah: 40000, metode: 'tunai' }).expect(201);
    const d = await daftar('/api/keuangan/klaim', 'staff');
    expect(d.items[0]).toMatchObject({ judul: 'Murid Satu, Rp 100.000', ket: 'QRIS, INV-s1, tanpa bukti' });
    const h = await setujui('/api/keuangan/klaim', 'staff', ids(d));
    expect(h.disetujui).toBe(1); expect(h.gagal[0].alasan).toMatch(/melebihi sisa/);
    expect(await setujui('/api/keuangan/klaim', 'staff', ids(d))).toMatchObject({ disetujui: 0 });
    expect((await db.query<any>('SELECT sum(jumlah)::float8 AS n FROM pembayaran GROUP BY tagihan_id ORDER BY n')).map((x) => x.n)).toEqual([40000, 100000]);
  });
});
