# Panduan deployment ECC App

Susunan yang disarankan: **Neon** (database) + **Render** (API) + **Vercel** (dua frontend: portal dan web).
Semua langkah di bawah bisa dilakukan dari dashboard; tidak ada rahasia yang masuk ke repo.

## 0. Sebelum mulai
- Semua paket sudah di-commit dan di-push ke GitHub (`main`). `.env` TIDAK boleh ikut ter-commit.
- Siapkan: akun Neon, Render, Vercel (login dengan GitHub paling mudah).
- Buat rahasia produksi di terminal Anda (simpan di password manager):
  ```bash
  openssl rand -hex 32      # untuk JWT_SECRET
  ```

## 1. Database (Neon)
1. Disarankan membuat **project/branch produksi terpisah** dari data dummy yang dipakai untuk uji coba, supaya data nyata bersih.
2. Salin connection string **pooled** (host berakhiran `-pooler`) dengan `?sslmode=require`.
3. Aktifkan backup/PITR sesuai paket Neon Anda dan catat berapa lama riwayat yang disimpan.

## 2. API (Render)
1. Render → New → **Blueprint** → pilih repo ini (memakai `render.yaml`), atau New → Web Service manual dengan:
   - Build: `npm ci`  ·  Pre-deploy: `npm run db:migrate -w @ecc/api`  ·  Start: `npm run start -w @ecc/api`  ·  Health check: `/health`
2. Isi Environment: `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET` (hasil `openssl rand -hex 32`), `TRUST_PROXY=1`,
   `CORS_ORIGINS=https://alamat-portal,https://alamat-web` (isi setelah langkah 3; boleh diperbarui lalu redeploy).
3. Deploy, lalu buka `https://<api>.onrender.com/health` → `{"ok":true}`.
4. Buat Super Admin pertama (sekali saja). Di tab Shell Render, atau dari laptop dengan `DATABASE_URL` produksi:
   ```bash
   SEED_SA_EMAIL=you@domain.com SEED_SA_PASSWORD='password-kuat-panjang' npm run db:seed -w @ecc/api
   ```
   Ganti password SA setelah login pertama.
5. **Jangan** menjalankan `db:seed-dummy` atau `db:reset` di produksi (keduanya memang menolak jalan saat `NODE_ENV=production`).

Catatan paket Render (periksa harga terbaru di render.com/pricing): plan Free gratis tetapi layanan tidur saat sepi sehingga request pertama lambat;
plan berbayar terkecil sekitar US$7/bulan tetap menyala. Untuk kursus yang dipakai tiap hari, pilih yang berbayar.

## 3. Frontend (Vercel) — dua project dari repo yang sama
Untuk masing-masing (portal dan web): Add New → Project → pilih repo →
- **Root Directory**: `apps/portal` (lalu ulangi dengan `apps/web`)
- Framework: Vite. Install command: `cd ../.. && npm ci`. Build command: `cd ../.. && npm run build -w @ecc/portal` (untuk web: `@ecc/web`). Output: `dist`.
- **Edit `vercel.json` di tiap app**: ganti `GANTI-DENGAN-URL-API` dengan host API (mis. `ecc-api.onrender.com`), commit, push.
  File ini meneruskan `/api/*` ke API sehingga browser hanya bicara ke domain frontend: tidak ada masalah CORS, dan cookie sesi
  portal dan web otomatis terpisah (tidak saling menimpa seperti di localhost).
- Jangan isi `VITE_API_URL` (kosong = pakai `/api` di domain yang sama).
- Setelah dapat alamatnya (mis. `ecc-portal.vercel.app`, `ecc-web.vercel.app`), isi `CORS_ORIGINS` di Render.

Hanya `main` yang di-deploy (`git.deploymentEnabled` di `apps/*/vercel.json`), supaya kuota harian Vercel tidak habis oleh push ke PR.
PR tidak punya tautan preview dan cek Vercel; yang harus hijau sebelum merge adalah `check` dari GitHub Actions. `vercel.json` di akar repo
mematikan deployment proyek Vercel lain yang memakai akar repo dan tidak dipakai. Setelah merge ke `main`, pastikan deployment portal dan web sukses.

Alternatif tanpa rewrite: isi `VITE_API_URL=https://<api>` saat build, `CORS_ORIGINS` dengan kedua alamat, dan `COOKIE_SAMESITE=none` di API. Tambahkan juga alamat API itu ke `connect-src` di `Content-Security-Policy` pada `apps/*/vercel.json`.

## 3b. Migrasi dan data dummy dari browser (GitHub Actions)
Tidak perlu memasang apa pun. Sekali saja: repo → Settings → Secrets and variables → Actions → New repository secret,
isi `DATABASE_URL` (connection string dari Neon) dan `DUMMY_PASSWORD` (minimal 12 karakter, untuk semua akun contoh; pakai nilai acak yang tidak dipakai di tempat lain).
Repo ini publik, jadi jangan menulis kedua nilai itu di kode, issue, atau PR.

Menjalankan: tab Actions → **Database** → Run workflow → pilih branch dan tugas → Run workflow.
- **Isi data dummy master**: guru beserta akun login, ruang, buku, jadwal, tarif. Berhenti tanpa mengubah apa pun bila data dummy sudah ada.
- **Isi akun contoh per role**: satu akun contoh untuk Koordinator Program (Bahasa Inggris, serta Bimbel dan Coding), Koordinator Level, Front Office, HR & Keuangan, Staff, dan Principal, dan menyesuaikan data dummy lama. Akun yang sudah ada tidak diubah. Butuh migrasi 023. Akun Admin contoh hanya dibuat di percobaan lokal. Sebelum database dipakai untuk data nyata, nonaktifkan semua akun @dummy.ecc.id.
- **Jalankan migrasi**: menerapkan migrasi di branch yang dipilih yang belum ada di database. Jalankan dari branch PR **sebelum** PR itu di-merge.
- **Periksa level, buku, dan tarif**: hanya membaca, mencetak jumlah data yang terhubung ke tiap level.
- **Coba isi harga 2026-2027**: menunjukkan apa yang akan berubah, tanpa menyimpan. **Isi harga 2026-2027**: mengganti level, tarif, dan buku sesuai dokumen harga. Perlu migrasi 029, dan hanya bisa sekali.

## 4. Uji sesudah deploy (checklist)
Uji otomatis alur utama (daftar, verifikasi, login siswa, hak akses). Membuat satu siswa uji lalu menonaktifkannya:
```bash
SMOKE_BASE=https://ecc-web.vercel.app SMOKE_ADMIN_EMAIL=you@domain.com SMOKE_ADMIN_PASSWORD='...' npm run smoke
```
Isi alamat API di kedua `vercel.json` dengan satu perintah: `npm run set-api-host -- ecc-api.onrender.com`, lalu commit dan push.
Pengujian manual per peran: lihat `docs/UAT.md`.

- [ ] `/health` API OK; portal dan web terbuka; refresh di halaman dalam (mis. `/siswa`) tidak 404.
- [ ] Login SA di portal; ubah password; buat akun Admin/Staff lewat menu Akun pengguna; guru lewat menu Guru (akun dibuat otomatis).
- [ ] Atur Pengaturan (biaya registrasi + info pembayaran) dan Tarif.
- [ ] Daftar siswa uji dari web publik → verifikasi di portal → login siswa di web.
- [ ] Buat tagihan, catat pembayaran, cek Dashboard keuangan.
- [ ] Buat pesan → setujui (terkirim ke kotak masuk siswa di aplikasi).

## 5. Domain sendiri (opsional)
Vercel → Settings → Domains untuk tiap project (mis. `portal.kursus.id`, `daftar.kursus.id`), lalu perbarui `CORS_ORIGINS`.

## 6. Yang belum ada / perlu keputusan
- **Blast WhatsApp/email**: ditunda. Saat ini pesan hanya in-app. Kolom DB (`kanal`, `untuk`) masih mengizinkan `wa`/`email` agar bisa ditambah nanti tanpa migrasi.
- **Backup**: andalkan backup Neon; ekspor berkala (`pg_dump`) bila perlu salinan sendiri.
- **Pemantauan**: pasang uptime monitor gratis pada `/health`.
- **Bukti pembayaran** tersimpan di database (maks. 2 MB per berkas). Bila volumenya besar, pindahkan ke object storage.

## Catatan Paket 7
- Jalankan migrasi baru (`010_placement_level.sql`): `npm run db:migrate -w @ecc/api` (di Render otomatis lewat preDeploy).
- Web publik kini memakai route (`/daftar`, `/status`, ...). Pastikan `apps/web/vercel.json` tetap berisi fallback SPA (sudah ada).
- Opsional: set `VITE_PORTAL_URL` di proyek Vercel web agar akun staf yang masuk di web publik mendapat tautan ke portal.

## Catatan Paket 11
- Ada migrasi baru `011_klaim_bayar.sql`. Di plan Free Render tidak ada pre-deploy, jalankan dari laptop SEBELUM/bersamaan deploy API:
  `DATABASE_URL='<string pooled ecc-prod>' npm run db:migrate -w @ecc/api`
- Isi nomor WhatsApp admin di portal: Pengaturan.

## Migrasi 012 (Paket 13)
Jalankan manual ke database produksi sebelum merge kode Paket 13 (kolom dan tabel baru aman untuk kode lama):

```
DATABASE_URL='<string ecc-prod>' npm run db:migrate -w @ecc/api
```

## Migrasi 013 (lupa password portal)
Jalankan manual ke database produksi sebelum merge (hanya menambah tabel, aman untuk kode lama). Tanpa migrasi ini lonceng notifikasi dan halaman Akun pengguna gagal memuat datanya:

```
DATABASE_URL='<string ecc-prod>' npm run db:migrate -w @ecc/api
```

## Migrasi 019 (sesi dan password)
Jalankan dari branch PR **sebelum** merge (Actions → Database → Jalankan migrasi). Hanya menambah kolom, jadi aman untuk kode lama. Tanpa migrasi ini tidak ada yang bisa masuk.
API memerlukan Node 22.12 atau lebih baru (`NODE_VERSION` di Render).
