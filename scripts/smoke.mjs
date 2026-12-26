#!/usr/bin/env node
/**
 * Uji asap (smoke test) alur utama lewat HTTP: daftar -> verifikasi admin -> login siswa -> cek hak akses.
 * Bisa dijalankan ke API lokal maupun hasil deploy.
 *
 *   SMOKE_BASE=https://ecc-portal.vercel.app SMOKE_ADMIN_EMAIL=... SMOKE_ADMIN_PASSWORD=... npm run smoke
 *
 * SMOKE_BASE = alamat yang melayani /api (domain frontend lewat rewrite, atau langsung URL API). Bawaan http://localhost:4000.
 * PERHATIAN: skrip membuat SATU siswa uji (email smoke-...@example.invalid) lalu menonaktifkannya di akhir.
 * Jangan jalankan ke database produksi yang sudah berisi data nyata kecuali Anda siap melihat satu siswa nonaktif tambahan.
 */
const BASE = (process.env.SMOKE_BASE ?? 'http://localhost:4000').replace(/\/$/, '');
const ADMIN = { email: process.env.SMOKE_ADMIN_EMAIL, password: process.env.SMOKE_ADMIN_PASSWORD };
if (!ADMIN.email || !ADMIN.password) { console.error('Isi SMOKE_ADMIN_EMAIL dan SMOKE_ADMIN_PASSWORD (akun Admin atau SA).'); process.exit(2); }

const stamp = Date.now();
const email = `smoke-${stamp}@example.invalid`;
const password = `Smoke-${stamp}-Pw`;
const png = { nama: 'bukti.png', tipe: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64') };

let failed = 0;
const call = async (method, path, { token, body } = {}) => {
  const res = await fetch(BASE + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* bukan JSON */ }
  return { status: res.status, json };
};
async function step(name, fn) {
  try { await fn(); console.log(`  OK   ${name}`); } catch (e) { failed++; console.log(`  GAGAL ${name}\n         ${e.message}`); }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const expectStatus = (r, ...ok) => expect(ok.includes(r.status), `status ${r.status}, diharapkan ${ok.join('/')}: ${JSON.stringify(r.json)?.slice(0, 200)}`);

console.log(`Smoke test ke ${BASE}`);
let info, kode, adminToken, regId, siswaToken, siswaId;

await step('API sehat (/health)', async () => { const r = await call('GET', '/health'); expectStatus(r, 200); });
await step('info publik: program dan level Placement Test', async () => {
  const r = await call('GET', '/api/public/info'); expectStatus(r, 200); info = r.json;
  expect(info.programs.length > 0, 'tidak ada program');
  expect(info.levels.some((l) => l.nama === 'Placement Test'), 'level Placement Test tidak ada (migrasi 010 belum jalan?)');
});
await step('pendaftaran tanpa persetujuan data ditolak (400)', async () => {
  const prog = info.programs[0]; const lv = info.levels.find((l) => l.program_id === prog.id);
  const r = await call('POST', '/api/public/registrasi', { body: { nama: 'Uji', tgl_lahir: '2000-01-01', alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', hp: '081200000000', email, password, programs: [{ program_id: prog.id, level_id: lv.id }] } });
  expectStatus(r, 400);
});
await step('daftar siswa uji (publik)', async () => {
  const prog = info.programs[0]; const lv = info.levels.find((l) => l.program_id === prog.id && l.nama === 'Placement Test');
  const r = await call('POST', '/api/public/registrasi', { body: { nama: `Smoke ${stamp}`, tgl_lahir: '2000-01-01', alamat: 'Jl. Uji 1', kelas_sekolah: 'Lainnya', hp: '081200000000', email, password, setuju: true, programs: [{ program_id: prog.id, level_id: lv.id }], bukti: info.biaya_registrasi > 0 ? png : undefined } });
  expectStatus(r, 201); kode = r.json.kode; expect(kode, 'kode kosong');
});
await step('status pendaftaran = menunggu', async () => { const r = await call('POST', '/api/public/registrasi/status', { body: { kode, email } }); expectStatus(r, 200); expect(r.json.status === 'pending', `status ${r.json.status}`); });
await step('login siswa SEBELUM disetujui ditolak', async () => { const r = await call('POST', '/api/auth/login', { body: { email, password } }); expectStatus(r, 401); });
await step('login admin', async () => { const r = await call('POST', '/api/auth/login', { body: ADMIN }); expectStatus(r, 200); adminToken = r.json.accessToken; });
await step('admin melihat antrean dan pendaftaran', async () => {
  expectStatus(await call('GET', '/api/dashboard/antrean', { token: adminToken }), 200);
  const r = await call('GET', `/api/registrasi?status=pending&q=${encodeURIComponent(email)}`, { token: adminToken }); expectStatus(r, 200);
  regId = r.json.items[0]?.id; expect(regId, 'pendaftaran uji tidak ditemukan di portal');
});
await step('admin menyetujui pendaftaran', async () => { expectStatus(await call('POST', `/api/registrasi/${regId}/decide`, { token: adminToken, body: { decision: 'approve', waive: !(info.biaya_registrasi > 0) } }), 204); });
await step('status pendaftaran = disetujui', async () => { const r = await call('POST', '/api/public/registrasi/status', { body: { kode, email } }); expect(r.json.status === 'approved', `status ${r.json.status}`); });
await step('login siswa sesudah disetujui', async () => {
  const r = await call('POST', '/api/auth/login', { body: { email, password } }); expectStatus(r, 200); siswaToken = r.json.accessToken;
  expect(r.json.user.roles.includes('Siswa'), 'peran Siswa tidak ada');
});
await step('siswa membuka tagihan, pesan, dan data sendiri (200)', async () => {
  for (const p of ['/api/keuangan/tagihan', '/api/pesan/inbox', '/api/siswa-perubahan/saya', '/api/akademik/ujian/saya']) expectStatus(await call('GET', p, { token: siswaToken }), 200);
});
await step('siswa TIDAK boleh membuka data admin (403/401)', async () => {
  for (const p of ['/api/registrasi', '/api/registrasi/settings/all', '/api/access/users', '/api/audit', '/api/approvals', '/api/pesan', '/api/keuangan/tarif', '/api/dashboard/keuangan']) expectStatus(await call('GET', p, { token: siswaToken }), 401, 403);
});
await step('siswa hanya melihat datanya sendiri di daftar siswa', async () => {
  const r = await call('GET', '/api/siswa', { token: siswaToken }); expectStatus(r, 200); expect(r.json.items.length === 1, `siswa melihat ${r.json.items.length} data, harusnya 1`);
});
await step('tanpa login ditolak (401)', async () => { expectStatus(await call('GET', '/api/siswa'), 401); });
await step('password salah ditolak (401)', async () => { expectStatus(await call('POST', '/api/auth/login', { body: { email, password: 'salah-salah-salah' } }), 401); });
await step('bersihkan: nonaktifkan siswa uji', async () => {
  const r = await call('GET', `/api/siswa?q=${encodeURIComponent(email)}`, { token: adminToken }); siswaId = r.json.items[0]?.id; expect(siswaId, 'siswa uji tidak ditemukan');
  expectStatus(await call('POST', `/api/siswa/${siswaId}/status`, { token: adminToken, body: { status: 'inactive' } }), 204, 200);
});

console.log(failed ? `\n${failed} langkah GAGAL.` : '\nSemua langkah lulus.');
process.exit(failed ? 1 : 0);
