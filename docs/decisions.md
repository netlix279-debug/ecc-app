# Catatan keputusan

Sumber utama: dokumen "Audit dan Rencana Revamp ECC App - Tahap 1" (bagian 4 dan 11).

- Stack: Node.js + TypeScript (Express), React + Vite (tanpa Next.js), PostgreSQL (Neon), npm workspaces.
- Dua frontend: `portal` (SA, Admin, Staff, Guru, Principal) dan `web` (Publik, Siswa).
- Matriks izin dan aturan approval ada di `packages/shared/src/rbac.ts` dan diuji otomatis. Mengubah matriks = mengubah file itu + test-nya.
- Program (Bahasa Inggris, Bimbel, Coding) punya level; enrollment = pendaftaran siswa ke program+level; jadwal = kelompok belajar. Tidak ada tabel `kelas`.
- Registrasi: bayar (transfer/QRIS, bukti diunggah) sebelum approval; waive hanya oleh Admin/SA.
- Diskon/beasiswa: nominal angka + alasan teks. Paket bayar di depan 4/6 bulan punya tarif sendiri.
- Siswa di bawah 18 tahun wajib punya data wali; notifikasi ke nomor wali.
- Satu user boleh punya lebih dari satu role (izin digabung, scope terluas menang).
- API dijalankan dengan `tsx` (tanpa langkah build) agar paket `@ecc/shared` bisa dipakai langsung dari sumber TypeScript.
- Ditunda: ukuran server/hosting, provider WhatsApp dan email, komponen dan bobot nilai.

## Fase 1 (identitas dan RBAC)
- Akses database memakai `pg` + migrasi SQL (`apps/api/migrations`, dicatat di tabel `schema_migrations`), bukan Prisma, karena lingkungan pengembangan tidak bisa mengunduh engine Prisma. Bisa dievaluasi ulang di fase berikutnya.
- Test API berjalan di PGlite (Postgres in-memory), jadi tidak butuh database untuk `npm test` dan CI.
- Role disimpan di tabel `roles` (SA, Admin, Guru, Staff, Principal, Siswa); `Publik` hanya ada di kode (belum login). Izin per modul tetap bersumber dari `packages/shared/src/rbac.ts`.
- Access token di memori frontend (bukan localStorage); refresh token di cookie httpOnly path `/api/auth`.

## Fase 2 (shell portal)
- Menu sidebar didefinisikan di `apps/portal/src/menu.ts` (satu objek = satu segmen); item hanya tampil bila user punya izin baca modulnya. Modul baru: tambah item di sana + route di `App.tsx`.
- Sidebar: tombol di navbar mengubah expand/collapse (tersimpan di browser); tiap segmen bisa dilipat saat expand; saat collapse tampil sebagai ikon.
- Navbar: dropdown dari avatar (Profil saya, Keluar). Halaman Profil: ubah nama dan ganti password (mencabut sesi lain).
- Akun yang hanya berperan Siswa tidak dapat memakai portal (akan memakai aplikasi `web`).

## Fase 3 — Master data & approval
- Entitas: level, buku, guru, jadwal (+ ruang tanpa approval). Status: draft, pending, approved, rejected, inactive.
- Mesin approval generik (`approval_requests`): create / update / deactivate / activate. Satu pengajuan pending per data (unique index parsial).
- Mengubah data yang sudah disetujui = change request; data lama tetap berlaku sampai disetujui.
- Pembuat tidak boleh menyetujui sendiri (termasuk SA). Alasan wajib untuk tolak / revisi.
- Hak membuat = irisan matriks RBAC DAN aturan approval, jadi Staff TIDAK bisa membuat level/guru (matriks hanya R). SA boleh membuat (butuh approver lain).
- Jadwal: validasi bentrok guru/ruang (hari sama, jam beririsan, periode tanggal beririsan) terhadap jadwal approved + pending, dicek saat simpan, ajukan, dan setujui.
- Harga beli dan HP sales buku hanya dikirim ke SA/Admin/Staff. Peran lain hanya melihat data approved.
- Akun login guru dibuat SA (`POST /master/guru/:id/account`).
- Ditunda: master siswa (Fase 4), enrollment (Fase 5/6).
- Seed: 3 program + level (Bimbel nyata, Inggris/Coding dummy) di migrasi 003/004.

## Paket 2 — paging/search, data dummy, Fase 4 + 5
- Semua daftar server-side: `?q=&page=&pageSize=` (default 8). Dropdown memakai `pageSize=500`. Pencarian ILIKE, karakter % _ \ di-escape.
- `npm run db:seed-dummy -w @ecc/api` (opsional `-- --reset`): data dummy ditandai email @dummy.ecc.id / ruang "D-" / created_by NULL. Tidak pernah membuat, mengubah, atau menghapus akun Admin/SA (ada tesnya).
- Registrasi: bayar dulu, approval = verifikasi pembayaran. Approve butuh bukti bayar kecuali biaya 0 atau dibebaskan Admin/SA. Pembuat (Staff) tidak boleh menyetujui sendiri. Bukti disimpan sebagai bytea di DB (maks. 2 MB, JPG/PNG/PDF, magic byte dicek).
- Approve registrasi: membuat siswa (no. induk ECC+tahun+urut), akun login Siswa (dari password saat daftar), dan enrollment. Siswa < 18 tahun wajib data wali.
- Absensi: tanggal harus di periode jadwal, sesuai hari jadwal, dan tidak di masa depan (zona WIB). Guru hanya jadwalnya sendiri. Admin hanya mengubah data yang sudah ada.
- Nilai: komponen & bobot per level (total 100), rata-rata berbobot hanya jika semua komponen terisi.
- Ujian/try out: master oleh Staff/Admin/SA; siswa daftar sendiri bila aktif di program (dan level) yang diujikan; hasil diinput dengan hak modul `nilai` (Guru hanya siswa kelasnya).
- Ditunda: ubah data siswa oleh siswa lewat approval, raport, FE siswa lengkap (apps/web baru: daftar, cek status, login).

## Revisi Paket 2
- Hubungan wali: dropdown Orang tua / Keluarga / Kerabat (`WALI_HUBUNGAN` di packages/shared, divalidasi API). Data lama bertext bebas dianggap kosong saat diedit.
- Admin dan SA boleh membuat pendaftaran dan menyetujui pendaftaran buatannya sendiri (mereka verifikator pembayaran sekaligus petugas loket). Staff tetap tidak boleh menyetujui. Pengecualian ini hanya untuk registrasi; approval master data (level, buku, guru, jadwal) tetap melarang self-approval.
- Tema biru. Loading: bar di atas halaman + spinner + tabel meredup selama ada permintaan API (`html[data-busy]`).
- Produksi: set `VITE_API_URL` (alamat API) saat build portal dan web, dan `CORS_ORIGINS` di API berisi alamat keduanya.

## Paket 3 — perbaikan UI + Fase 6 keuangan
- Error validasi tampil di bawah input masing-masing (komponen `Field` + hook `useForm`, form `noValidate`); API mengirim `error.details {field:[pesan]}`. Pesan umum "Periksa kembali isian Anda." hanya muncul bila tidak ada detail. Berlaku di portal dan web.
- Web: tab "Daftar" selalu jadi tampilan awal (sebelumnya otomatis pindah ke Masuk bila cookie sesi portal terbaca di localhost).
- Responsif: sidebar jadi drawer di layar ≤ 800px; tabel berubah menjadi kartu (judul kolom disalin ke `data-label`); tidak ada scroll horizontal.
- Keuangan: `tarif` (bulanan, paket4, paket6; level spesifik didahulukan, fallback tarif umum program), `tagihan` (course_fee/buku/ujian), `pembayaran`. Status (belum bayar/sebagian/lunas) selalu dihitung dari pembayaran; hanya `batal` yang disimpan.
- Program `gratis` pada enrollment → diskon penuh otomatis ("Gratis program"). Diskon/beasiswa (nominal + alasan), pembatalan, dan tarif hanya Admin/SA. Staff boleh membuat tagihan dan mencatat pembayaran. Pembatalan ditolak bila sudah ada pembayaran.
- Course fee: periode tidak boleh tumpang tindih dengan tagihan lain (paket 4/6 bulan menutup bulan-bulannya). Generate bulanan massal melewati yang sudah tertagih/tanpa tarif.
- Buku: membuat tagihan mengurangi stok (gagal bila kurang), pembatalan mengembalikan stok. Ujian berbiaya: tagihan otomatis saat peserta didaftarkan; dibatalkan bila peserta dikeluarkan sebelum membayar.
- Ditunda: raport (Fase 6b), blast tagihan (Fase 7), dashboard keuangan kas/akrual (Fase 8).

## Paket 4 — raport, dashboard, FE siswa
- Raport: draft dibuat per level (`/api/raport/generate`) berisi snapshot nilai per komponen, rata-rata berbobot, rekap absensi, dan hasil ujian. Guru menulis catatan (scope kelas), Admin/SA menerbitkan. Terbit ditolak bila ada komponen nilai belum terisi. Raport terbit tidak bisa diubah/dihapus; draft hanya dihapus SA. Siswa hanya melihat raport terbit miliknya.
- Dashboard keuangan (Admin/SA/Principal, Staff tidak): akrual = course fee dibagi rata ke bulan cakupan (paket 4/6 bulan), buku saat dibeli, ujian pada bulan ujian, registrasi saat diverifikasi; kas = pembayaran pada tanggal dicatat + registrasi berbayar. Tagihan batal dikecualikan; diskon sudah mengurangi nilai tagihan. Piutang + yang lewat jatuh tempo.
- Dashboard siswa: aktif, per program, kehadiran 30 hari, rata-rata nilai per level, siswa sering alpa. Guru melihat siswa kelasnya saja; jumlah registrasi menunggu hanya untuk scope penuh.
- Web siswa: tab Course fee, Raport, Ujian (hasil saya + daftar ujian mendatang; mendaftar ujian berbiaya otomatis membuat tagihan).
- Ditunda ke Paket 5: Pesan + Blast WA/email + Blast tagihan (butuh keputusan provider; usulan: outbox di DB + adapter provider yang bisa diganti), ubah data siswa oleh siswa lewat approval, FE Guru/Staff, FE Principal.

## Paket 5 — pesan, blast, ubah data siswa
- Pesan umum (modul `pesan`) dan blast tagihan (modul `blast_tagihan`) memakai satu alur: dibuat → `pending` → Admin/SA menyetujui (langsung dikirim) atau menolak (alasan wajib). Pembuat tidak boleh menyetujui miliknya sendiri; SA boleh (override). Pembuat bisa membatalkan selama pending.
- Kanal: hanya in-app (inbox siswa). Blast WhatsApp/email DIKELUARKAN dari paket ini atas permintaan (provider belum ada); adapter provider dihapus. Kolom DB tetap permisif untuk penambahan kembali nanti.
- Satu baris `pesan_penerima` per siswa; kegagalan (siswa belum punya akun) dicatat dengan alasan.
- Penanda isi: {nama} {no_induk} {program}; khusus tagihan {total_tagihan} {rincian}. Blast tagihan hanya ke siswa yang masih punya sisa tagihan (opsi: hanya yang lewat jatuh tempo). Guru hanya menjangkau siswa kelasnya dan tidak boleh blast tagihan; Principal read-only untuk blast tagihan, bisa membuat pesan umum.
- Visibilitas daftar: scope `own` hanya pesan buatan sendiri; Admin/SA semua. Pesan Siswa: inbox in-app dengan penanda dibaca.
- Ubah data siswa: siswa mengajukan (email tidak boleh diubah, hanya satu pengajuan pending), Admin/SA menyetujui, perubahan baru berlaku setelah disetujui; validasi biodata (wali untuk < 18 tahun) diulang saat disetujui. Staff bisa melihat daftar pengajuan tetapi tidak memutuskan.
- Web siswa: tab Pesan dan Data saya. Portal: menu Pesan, Blast Tagihan, Ubah Data Siswa.
- Ditunda: blast WA/email, antrean/retry di worker (saat ini dikirim sinkron saat disetujui), dashboard Principal khusus, FE Guru/Staff terpisah (portal sudah memenuhi), deployment.

## Paket 6 — persiapan deployment
- Susunan: Neon (DB) + Render (API, `render.yaml`) + Vercel (portal dan web, `apps/*/vercel.json`). Frontend meneruskan `/api/*` ke API lewat rewrite sehingga tanpa CORS dan cookie sesi portal/web terpisah per domain; alternatifnya `VITE_API_URL` + `COOKIE_SAMESITE=none`.
- `TRUST_PROXY` (default 1 di production) agar rate limit memakai IP klien asli di balik proxy. Migrasi dijalankan sebagai pre-deploy command. Konfigurasi produksi menolak JWT_SECRET bawaan/pendek dan DATABASE_URL kosong; seed-dummy/db:reset menolak jalan di production.
- Panduan lengkap + checklist uji: `docs/DEPLOY.md`.
