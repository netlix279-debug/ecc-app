import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '@ecc/shared';
import { bulanPenuh } from '../src/modules/payroll/thr';
import { addUser, bearer, loginAs, setup } from './helpers';

let app: Awaited<ReturnType<typeof setup>>['app']; let db: Awaited<ReturnType<typeof setup>>['db'];
const t: Record<string, string> = {}, uid: Record<string, string> = {}, pg: Record<string, string> = {};
const api = (m: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, who: string, body?: object) => { const r = (request(app) as any)[m](url).set(bearer(t[who]!)); return body ? r.send(body) : r; };
const kini = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const geser = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
/** Tanggal 1, sekian bulan dari bulan hari raya. */
const awal = (n: number, dari = LEBARAN()) => new Date(Date.UTC(Number(dari.slice(0, 4)), Number(dari.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
function LEBARAN() { return `${geser(kini, 45).slice(0, 7)}-15`; }
const L = LEBARAN();
const one = async <T = any>(sql: string, args: unknown[] = []) => (await db.query<T>(sql, args))[0]!;
const thrId = async (h = 'idul_fitri') => (await one('SELECT id FROM thr WHERE hari_raya = $1', [h])).id as string;
const lihat = async (who = 'hr', h?: string) => (await api('get', `/api/payroll/thr/${await thrId(h)}`, who).expect(200)).body;
const orang = async (k: string, h?: string) => (await lihat('hr', h)).slip.find((x: any) => x.pegawai_id === pg[k]);
const ubah = async (k: string, body: object, h?: string) => api('put', `/api/payroll/thr/slip/${(await orang(k, h)).id}`, 'hr', { ikut: null, upah: null, ...body });
const ajukan = async (h?: string) => { const p = await lihat('hr', h); return api('post', `/api/payroll/thr/${p.id}/ajukan`, 'hr', { total: p.total }); };
const putus = async (who: string, body: object = { decision: 'approve' }, h?: string) => api('post', `/api/payroll/thr/${await thrId(h)}/putus`, who, body);
const antrean = async (who: string) => (await api('get', '/api/dashboard/antrean', who).expect(200)).body;
/** Payroll lama yang sudah terbit, dengan honor sekian untuk seorang guru. */
async function payrollTerbit(bulan: string, k: string, honor: number) {
  const p = (await one(`INSERT INTO payroll (bulan) VALUES ($1) RETURNING id`, [bulan])).id;
  const s = (await one(`INSERT INTO payroll_slip (payroll_id, pegawai_id, nama, jabatan, oleh_sa) VALUES ($1,$2,$3,'Guru',false) RETURNING id`, [p, pg[k], k])).id;
  await db.query(`INSERT INTO payroll_baris (slip_id, arah, jenis, keterangan, jumlah, otomatis) VALUES ($1,'tambah','honor','Honor',$2,true),($1,'tambah','bonus','Bonus',999000,false),($1,'kurang','bpjs','BPJS',1000,true)`, [s, honor]);
  await db.query(`UPDATE payroll SET status = 'disetujui' WHERE id = $1`, [p]);
}

beforeAll(async () => {
  ({ app, db } = await setup());
  const akun: Record<string, Role[]> = { sa: ['SA'], admin: ['Admin'], hr: ['HRKeuangan'], principal: ['Principal'], koor: ['KoorProgram'], budi: ['Guru'], ani: ['Guru'], staff: ['Staff'], front: ['FrontOffice'], baru: ['Staff'], keluar: ['Staff'] };
  for (const [k, roles] of Object.entries(akun)) { uid[k] = await addUser(db, { email: `${k}@x.id`, roles, name: k }); t[k] = (await loginAs(app, `${k}@x.id`)).token; }
  const data: Record<string, object> = {
    staff: { mulai: awal(-40) }, principal: { mulai: awal(-40) }, hr: { mulai: geser(awal(-7), 14) }, budi: { mulai: awal(-40) }, ani: { mulai: awal(-3) }, baru: { mulai: geser(L, -20) }, keluar: { mulai: awal(-40), selesai: geser(L, -10) },
  };
  for (const [k, d] of Object.entries(data)) pg[k] = (await api('post', '/api/payroll/pegawai', 'hr', { user_id: uid[k], bank: 'BCA', no_rekening: '1234567890', ...d }).expect(201)).body.id;
  const tarif = (k: string, jenis: string, nominal: number) => api('post', `/api/payroll/pegawai/${pg[k]}/tarif`, 'hr', { jenis, nominal, berlaku: awal(-6).slice(0, 7) }).expect(204);
  for (const [k, n] of [['staff', 3_000_000], ['principal', 8_000_000], ['hr', 4_000_000], ['baru', 3_000_000], ['keluar', 3_000_000]] as const) await tarif(k, 'gaji_pokok', n);
  await tarif('staff', 'tunjangan', 500_000); await tarif('budi', 'honor_jam', 50_000); await tarif('ani', 'honor_jam', 50_000);
});

describe('masa kerja', () => {
  it('dihitung dalam bulan penuh, termasuk akhir bulan yang pendek', () => {
    expect(bulanPenuh('2026-03-10', '2027-03-10')).toBe(12);
    expect(bulanPenuh('2026-03-11', '2027-03-10')).toBe(11);
    expect(bulanPenuh('2027-02-11', '2027-03-10')).toBe(0);
    expect(bulanPenuh('2027-01-31', '2027-02-28')).toBe(1);
    expect(bulanPenuh('2027-03-11', '2027-03-10')).toBe(0);
  });
});

describe('menyiapkan THR', () => {
  it('hanya HR & Keuangan yang menyiapkan; Admin dan peran lain tidak bisa membukanya', async () => {
    for (const who of ['admin', 'budi', 'staff', 'front', 'koor']) {
      for (const url of ['/api/payroll/thr', `/api/payroll/thr/${uid.sa}`, `/api/payroll/thr/slip/${uid.sa}`]) await api('get', url, who).expect(403);
      await api('post', '/api/payroll/thr', who, { hari_raya: 'idul_fitri', tanggal: L }).expect(403);
      await api('post', `/api/payroll/thr/${uid.sa}/putus`, who, { decision: 'approve' }).expect(403);
    }
    await api('post', '/api/payroll/thr', 'principal', { hari_raya: 'idul_fitri', tanggal: L }).expect(403);
    await api('post', '/api/payroll/thr', 'hr', { hari_raya: 'idul_fitri', tanggal: geser(kini, 500) }).expect(400);
    await api('post', '/api/payroll/thr', 'hr', { hari_raya: 'idul_fitri', tanggal: L }).expect(201);
    await api('post', '/api/payroll/thr', 'hr', { hari_raya: 'natal', tanggal: geser(L, 60) }).expect(409); // yang pertama belum selesai
  });
  it('gaji pokok dan tunjangan tetap; kurang dari 12 bulan dihitung sebanding; belum sebulan dan yang sudah berhenti tidak ikut', async () => {
    expect((await lihat()).tenggat).toBe(geser(L, -7));
    expect(await orang('staff')).toMatchObject({ ikut: true, masa: 40, upah: 3_500_000, jumlah: 3_500_000 });
    expect(await orang('hr')).toMatchObject({ masa: 7, jumlah: Math.round((4_000_000 * 7) / 12) });
    expect(await orang('baru')).toMatchObject({ ikut: false, jumlah: 0, sebab: 'Belum sebulan bekerja' });
    expect(await orang('keluar')).toMatchObject({ ikut: false, sebab: 'Berhenti sebelum hari raya' });
    expect((await lihat()).peringatan.baru_berhenti).toEqual(['keluar']);
  });
  it('guru berhonor memakai rata-rata payroll yang sudah terbit, tanpa bonus dan potongan', async () => {
    const p = (await lihat()).peringatan;
    expect(p.tanpa_upah.sort()).toEqual(['ani', 'budi']);
    expect((await ajukan()).status).toBe(409); // budi dan ani masih 0
    await payrollTerbit(awal(-5), 'budi', 1_000_000); await payrollTerbit(awal(-4), 'budi', 2_000_000); await payrollTerbit(awal(-3), 'ani', 600_000);
    await api('post', `/api/payroll/pegawai/${pg.budi}/tarif`, 'hr', { jenis: 'insentif_soal', nominal: 1000, berlaku: awal(0).slice(0, 7) }).expect(204); // perubahan data gaji menghitung ulang
    // tiga bulan payroll, satu di antaranya tanpa honor untuk budi
    expect(await orang('budi')).toMatchObject({ dasar: 'rata', bulan_data: 3, upah: 1_000_000, jumlah: 1_000_000 });
    // ani bekerja 3 bulan, dan hanya bulan sejak ia bekerja yang dihitung
    expect(await orang('ani')).toMatchObject({ masa: 3, bulan_data: 1, upah: 600_000, jumlah: 150_000 });
    expect((await lihat()).peringatan.kurang_data).toEqual([{ nama: 'ani', n: 1 }, { nama: 'budi', n: 3 }]);
  });
  it('upah dan ikut atau tidaknya bisa diganti dengan alasan, dan tidak hilang karena hitung ulang', async () => {
    expect((await ubah('budi', { upah: 1_200_000 })).status).toBe(400);
    expect((await ubah('budi', { upah: 1_200_000, alasan: 'Rata-rata setahun di catatan lama' })).status).toBe(204);
    expect((await ubah('ani', { ikut: false, alasan: 'Menerima THR saat Natal' })).status).toBe(204);
    await api('patch', `/api/payroll/thr/${await thrId()}`, 'hr', { tanggal: geser(L, 1) }).expect(204);
    await api('patch', `/api/payroll/thr/${await thrId()}`, 'hr', { tanggal: L }).expect(204);
    expect(await orang('budi')).toMatchObject({ upah: 1_000_000, upah_manual: 1_200_000, jumlah: 1_200_000 });
    expect(await orang('ani')).toMatchObject({ ikut: false, jumlah: 0 });
  });
  it('pajak dan potongan paling banyak 50%; pajak tetap dihitung sebagai uang keluar', async () => {
    const url = `/api/payroll/thr/slip/${(await orang('staff')).id}/baris`, awalnya = (await lihat()).total;
    await api('post', url, 'hr', { jenis: 'potongan', keterangan: 'Terlalu besar', jumlah: 1_750_001 }).expect(400);
    await api('post', url, 'hr', { jenis: 'pajak', keterangan: 'PPh atas THR', jumlah: 100_000 }).expect(201);
    await api('post', url, 'hr', { jenis: 'tambahan', keterangan: 'Bingkisan', jumlah: 50_000 }).expect(201);
    await api('post', url, 'principal', { jenis: 'tambahan', keterangan: 'Bingkisan', jumlah: 50_000 }).expect(403);
    await api('post', `/api/payroll/thr/slip/${(await orang('ani')).id}/baris`, 'hr', { jenis: 'tambahan', keterangan: 'Bingkisan', jumlah: 50_000 }).expect(409);
    expect((await orang('staff')).bersih).toBe(3_450_000);
    expect((await lihat()).total).toBe(awalnya + 50_000);
  });
});

describe('persetujuan, pengeluaran, dan slip', () => {
  it('angka yang berubah sejak dilihat HR ditolak; Principal mengembalikan dengan catatan', async () => {
    const id = await thrId();
    await api('post', `/api/payroll/thr/${id}/ajukan`, 'hr', { total: 1 }).expect(409);
    expect((await ajukan()).status).toBe(204);
    expect((await ubah('budi', { upah: 1, alasan: 'coba' })).status).toBe(409);
    expect((await putus('hr')).status).toBe(403);
    expect((await antrean('principal')).payroll).toBe(1);
    expect((await putus('principal', { decision: 'reject' })).status).toBe(400);
    expect((await putus('principal', { decision: 'reject', reason: 'Cek upah budi' })).status).toBe(204);
    expect(await lihat()).toMatchObject({ status: 'disiapkan', catatan: 'Cek upah budi' });
    expect((await ajukan()).status).toBe(204);
  });
  it('THR Principal disetujui SA, lalu totalnya masuk Pengeluaran sekali tanpa nama', async () => {
    expect((await putus('principal')).status).toBe(204);
    expect(await lihat()).toMatchObject({ status: 'diajukan', tunggu_sa: true });
    expect((await putus('principal')).status).toBe(403);
    expect((await antrean('staff')).slip).toBe(0);
    expect((await putus('sa')).status).toBe(204);
    const total = (await lihat()).total, r = (await api('get', '/api/pengeluaran?kategori=thr', 'admin').expect(200)).body.items;
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ jumlah: total, status: 'approved', penerima: null, boleh_batal: false, boleh_lampir: false });
    await api('post', '/api/pengeluaran', 'hr', { kategori: 'thr', jumlah: 1000, sumber: 'rekening', keterangan: 'THR lain' }).expect(400);
    await api('post', `/api/pengeluaran/${r[0].id}/cancel`, 'sa', { alasan: 'coba' }).expect(409);
    await api('post', `/api/pengeluaran/${r[0].id}/bayar`, 'hr', { jumlah: total, sumber: 'loket' }).expect(400);
    await api('post', `/api/pengeluaran/${r[0].id}/bayar`, 'hr', { jumlah: total }).expect(201);
    expect((await lihat()).status_bayar).toBe('paid');
  });
  it('slip terkunci sampai HR memastikan orangnya, dan hanya slip sendiri yang terbuka', async () => {
    const s = (await orang('staff')).id, hr = (await orang('hr')).id, ani = (await orang('ani')).id;
    expect((await antrean('staff')).slip).toBe(1);
    expect((await antrean('ani')).slip).toBe(1); // slip gajinya saja, karena ani tidak ikut THR
    expect((await api('get', '/api/payroll/saya', 'staff').expect(200)).body).toMatchObject({ terkunci: true, items: [], ada: true });
    await api('get', `/api/payroll/saya/thr/${s}`, 'staff').expect(403);
    for (const k of ['staff', 'ani']) await api('post', `/api/payroll/pegawai/${pg[k]}/buka-slip`, 'hr').expect(204);
    expect((await api('get', '/api/payroll/saya', 'staff')).body.items).toMatchObject([{ id: s, jenis: 'thr', nama: `THR Idul Fitri ${L.slice(0, 4)}`, baru: true }]);
    const isi = (await api('get', `/api/payroll/saya/thr/${s}`, 'staff').expect(200)).body;
    expect(isi).toMatchObject({ bersih: 3_450_000, dibayar: kini });
    expect(isi).not.toHaveProperty('alasan');
    expect((await antrean('staff')).slip).toBe(0);
    await api('get', `/api/payroll/saya/thr/${hr}`, 'staff').expect(404);
    await api('get', `/api/payroll/saya/thr/${ani}`, 'ani').expect(404); // tidak ikut, jadi tidak ada slipnya
  });
  it('yang sudah terbit tidak bisa diubah, juga langsung di database', async () => {
    const s = (await orang('staff')).id;
    await api('delete', `/api/payroll/thr/${await thrId()}`, 'sa').expect(409);
    await expect(db.query('UPDATE thr_slip SET jumlah = 1 WHERE id = $1', [s])).rejects.toThrow('terbit');
    await expect(db.query('DELETE FROM thr_baris WHERE slip_id = $1', [s])).rejects.toThrow('terbit');
  });
  it('riwayatnya tanpa nominal dan tidak terlihat Admin', async () => {
    expect((await api('get', '/api/audit?q=thr&pageSize=50', 'admin').expect(200)).body.items).toEqual([]);
    expect((await api('get', '/api/audit?q=thr_&pageSize=50', 'principal').expect(200)).body.items.length).toBeGreaterThan(0);
    expect(JSON.stringify(await db.query(`SELECT meta FROM audit_logs WHERE entity = 'payroll'`))).not.toMatch(/"(jumlah|nominal|total|upah|bersih)"|1200000/);
  });
});

describe('hari raya berikutnya', () => {
  it('yang sudah menerima THR tahun itu tidak ikut lagi; yang dikeluarkan tadi ikut', async () => {
    await api('post', '/api/payroll/thr', 'hr', { hari_raya: 'idul_fitri', tanggal: geser(L, 2) }).expect(409);
    await api('post', '/api/payroll/thr', 'hr', { hari_raya: 'natal', tanggal: geser(L, 60) }).expect(201);
    expect(await orang('staff', 'natal')).toMatchObject({ ikut: false, sebab: `Sudah menerima THR Idul Fitri ${L.slice(0, 4)}` });
    expect(await orang('ani', 'natal')).toMatchObject({ ikut: true });
    expect(await orang('keluar', 'natal')).toBeUndefined();
    await api('delete', `/api/payroll/thr/${await thrId('natal')}`, 'hr').expect(204);
    expect((await api('get', '/api/payroll/thr', 'hr')).body).toMatchObject({ total: 1, bisa_dibuka: true });
  });
});

describe('rekening yang diganti', () => {
  it('disebut bila berbeda dari slip terbit terakhir, dan riwayatnya mencatat kolomnya tanpa isinya', async () => {
    const { rekeningBerubah } = await import('../src/modules/payroll/berubah');
    const p = (await one(`INSERT INTO payroll (bulan, status, principal_at) VALUES ('2031-01-01', 'disetujui', '2031-02-01') RETURNING id`)).id;
    const q = (await one(`INSERT INTO payroll (bulan) VALUES ('2031-02-01') RETURNING id`)).id;
    const slip = (id: string, k: string, no: string | null) => db.query(`INSERT INTO payroll_slip (payroll_id, pegawai_id, nama, jabatan, oleh_sa, bank, no_rekening) VALUES ($1,$2,$3,'Staff',false,'BCA',$4)`, [id, pg[k], k, no]);
    for (const [k, a, b] of [['staff', '111', '222'], ['budi', '333', '333'], ['ani', null, '444'], ['hr', '555', null]] as const) { await slip(p, k, a); await slip(q, k, b); }
    // Ani belum pernah punya slip dengan rekening di payroll ini; slip THR lamanya ikut dibandingkan
    const lama = (await db.query(`SELECT 1 FROM thr_slip s JOIN thr t ON t.id = s.thr_id AND t.status = 'disetujui' WHERE s.pegawai_id = $1 AND s.ikut AND s.no_rekening IS NOT NULL`, [pg.ani])).length > 0;
    expect(await rekeningBerubah(db, 'SELECT pegawai_id, nama, bank, no_rekening FROM payroll_slip WHERE payroll_id = $1', q)).toEqual(lama ? ['ani', 'staff'] : ['staff']);
    const d = (await api('get', `/api/payroll/pegawai/${pg.staff}`, 'hr').expect(200)).body;
    await api('put', `/api/payroll/pegawai/${pg.staff}`, 'hr', { mulai: awal(-40), bank: 'BCA', no_rekening: '9876543210' }).expect((r: any) => { if (r.status >= 300) throw new Error(JSON.stringify([r.body, d])); });
    const { meta } = await one(`SELECT meta FROM audit_logs WHERE action = 'payroll_pegawai_ubah' ORDER BY id DESC LIMIT 1`);
    expect(meta.kolom).toEqual(['no_rekening']); expect(JSON.stringify(meta)).not.toContain('9876543210');
  });
});
