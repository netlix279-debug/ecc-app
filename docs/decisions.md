# Catatan keputusan

Sumber utama: dokumen "Audit dan Rencana Revamp ECC App - Tahap 1" (bagian 4 dan 11).

- Stack: Node.js + TypeScript (Express), React + Vite (tanpa Next.js), PostgreSQL (Neon), npm workspaces.
- Dua frontend: `portal` (SA, Admin, Staff, Guru, Principal) dan `web` (Publik, Siswa).
- Matriks izin dan aturan approval ada di `packages/shared/src/rbac.ts` dan diuji otomatis. Mengubah matriks = mengubah file itu + test-nya.
- Program (Bahasa Inggris, Bimbel, Coding) punya level; enrollment = pendaftaran siswa ke program+level; jadwal = kelompok belajar. Tidak ada tabel `kelas`.
- Registrasi: bayar (tunai/QRIS/transfer, bukti opsional; lihat "Pembayaran, tagihan, dan kwitansi") sebelum approval; waive hanya oleh Admin/SA.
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

## Paket 7: Rapikan UI (review UI/UX)
- Form registrasi disatukan: komponen `RegistrasiForm` di paket baru `packages/ui` dipakai web publik (mode `publik`: 3 langkah, persetujuan data, password wajib) dan portal (mode `staf`: password boleh menyusul; sejak paket C juga 3 langkah). Aturan "di bawah 18 tahun" ada di `packages/shared/src/age.ts`.
- Aturan baru API: pendaftar dewasa wajib mengisi HP (admin tidak punya kanal lain karena WA/email ditunda); pendaftaran publik wajib `setuju: true` (persetujuan data pribadi). Jenis kelamin dan alamat tidak ada di form publik; siswa mengisinya di "Data saya" (lewat pengajuan ubah data).
- Migrasi `010_placement_level.sql`: level "Placement Test" (urutan 0, approved) untuk tiap program. Calon siswa yang belum tahu levelnya memilihnya; setelah tes, Admin memindahkan level siswa.
- Portal: dialog (`ui.confirm`/`ui.ask`) menggantikan `window.prompt/confirm`; toast; panel detail menjadi drawer kanan; badge antrean di sidebar dan kartu "Perlu tindakan" dari `GET /api/dashboard/antrean`; menu "Pendaftaran & Approval" dan "Kirim Tagihan" (nama baru Blast Tagihan, in-app saja).
- Web publik: tab menjadi route (`/daftar`, `/status`, `/masuk`, `/akun/*`); area siswa memakai menu bawah di HP dengan badge; foto bukti bayar dikecilkan otomatis di browser (batas server tetap 2 MB); kode pendaftaran bisa disalin dan diingat di browser; halaman status memakai stepper.
- Ditunda: tombol kontak admin (butuh pengaturan nomor), ekspor CSV, tab di detail siswa, StatusBadge seragam.

## Fase 8: uji asap dan persiapan deploy
- Skrip `scripts/smoke.mjs` (`npm run smoke`) menguji alur utama lewat HTTP ke API lokal atau hasil deploy, dan `scripts/set-api-host.mjs` mengisi alamat API di `vercel.json`. Checklist manual per peran: `docs/UAT.md`.
- Temuan keamanan (diperbaiki): peran Siswa punya `U@own` di modul `siswa`, sehingga lolos `authorize('siswa','update')` yang dipakai rute `/api/registrasi/*`. Akibatnya siswa bisa melihat semua pendaftaran, bukti bayar, dan pengaturan, serta mengunggah bukti atas nama orang lain. Kini rute itu hanya untuk SA/Admin/Staff, dengan tes regresi. Pelajaran: `authorize` memeriksa matriks, bukan "siapa boleh masuk rute staf"; rute khusus staf perlu pemeriksaan peran eksplisit.

## Paket 9: tampilan login, ikon aksi, favicon, notifikasi
- Login portal: split-screen (panel brand + pratinjau di kiri, form di kanan; di HP menjadi banner di atas form). Logika submit tidak diubah (`useForm` + `login`). Ada tombol tampil/sembunyi password, ikon pada input, fokus dengan ring, dan pesan error inline.
- Ikon tombol aksi otomatis: `packages/ui/src/actions.ts` memberi atribut `data-act` berdasarkan teks tombol (Ubah, Hapus, Nonaktifkan, Setujui, ...), gambar ikon dari `icons.css` (dihasilkan `node scripts/gen-action-icons.mjs` dari lucide). Berlaku di portal dan web. Tombol baru cukup memakai kata kerja yang sudah dikenal; daftar aturan ada di `actions.ts`.
- Favicon dan logo: topi wisuda (education), `favicon.svg` di `apps/*/public`. Font Inter dimuat dari Google Fonts (jika diblokir, otomatis jatuh ke font sistem).
- Notifikasi: lonceng di kiri atas navbar (di sebelah tombol sidebar) menampilkan total pekerjaan menunggu beserta rincian, badge per menu tetap ada, dan jumlah total muncul di judul tab browser `(5) ECC Portal`.

## Paket 10: samakan web publik dengan portal
- Web publik memakai token, font (Inter 15px), tombol, input, kartu, dan badge yang sama dengan portal.
- Navbar putih sticky (logo + menu), area siswa memakai sidebar biru tua (menu bawah di HP).
- `AuthSplit` dan `IconInput` dipindah ke `packages/ui`; halaman masuk portal dan web memakainya (logika submit portal tidak berubah).
- Pesan galat jaringan/5xx jelas ("Server tidak dapat dihubungi...") dan halaman Daftar punya tombol "Coba lagi". Penyebab umum galat "Terjadi kesalahan": API (port 4000) belum berjalan.

## Paket 11 (Fase 9)
- Lonceng notifikasi dipindah ke kanan atas, di samping avatar profil.
- Bukti bayar tagihan oleh siswa (`pembayaran_klaim`, migrasi 011): siswa mengunggah bukti (maks. 2 MB, JPG/PNG/PDF, isi file diperiksa), satu klaim menunggu per tagihan. Staf (SA/Admin/Staff) menyetujui (otomatis tercatat sebagai pembayaran, jumlah divalidasi terhadap sisa saat itu) atau menolak dengan alasan. Principal dan siswa lain tidak bisa melihat antrean atau bukti. Antrean masuk lonceng dan badge menu Tagihan (`klaim_bayar`).
- Kwitansi per pembayaran (portal dan web): halaman cetak/simpan PDF, semua nilai di-escape.
- Ekspor CSV (Siswa, Tagihan) mengikuti pencarian/filter aktif, semua halaman (maks. 5000 baris); sel berawalan = + - @ diberi awalan ' agar tidak dibaca sebagai rumus.
- Kontak WhatsApp admin (Pengaturan, `kontak_wa`): tombol Hubungi admin di area siswa dan tautan lupa password di halaman masuk.
- Lupa password siswa: tanpa penyedia email/WA, reset dilakukan admin lewat Access Management; token reset mandiri ditunda sampai ada penyedia pengiriman. Siswa kini bisa ganti password sendiri di "Data saya".

## Paket 12 (validasi dan pesan login)
- Aturan bersama di `packages/shared/src/validation.ts`: nama (huruf, spasi, `. ' ’ -`; tanpa angka; 3-100), HP (angka saja, boleh diawali +, awalan 0/62/+62, 9-15 digit, spasi/tanda hubung dibuang), email. Dipakai API (`core/validators.ts`, zod) dan semua form (`@ecc/ui` `validateField`).
- `Field` kini satu komponen di `@ecc/ui`: pesan muncul saat pindah field (blur), lalu diperbarui sambil mengetik; submit tetap memeriksa semuanya. Penanda: `data-kind="nama"`, `type=tel` atau nama field berakhiran `hp`, `type=email`.
- Login pendaftar yang belum disetujui: pesan khusus (403 `REGISTRATION_PENDING`) hanya bila email dan password cocok dengan pendaftarannya; selain itu tetap "Email atau password salah." supaya status email orang lain tidak bisa ditebak.
- Fixture tes memakai nama huruf saja karena nama berisi angka kini ditolak.

## Formulir pendaftaran portal dan web, Placement Test (migrasi 021)
- Isian formulir di portal dan web publik harus selalu sama (keputusan pemilik). Keduanya memakai `RegistrasiForm` dan `useDataPendaftaran` dari `packages/ui`, jadi perubahan cukup di satu tempat. Jangan menambah isian yang hanya muncul di satu mode. Bedanya hanya: web publik 3 langkah, password wajib, dan ada persetujuan data; di portal satu halaman dan password boleh menyusul.
- Cara bayar (tunai/QRIS/transfer) wajib dipilih di kedua formulir dan di API. Bukti tetap opsional, dan hanya ditanyakan untuk QRIS dan transfer.
- Placement Test hanya untuk Bahasa Inggris. Migrasi 021 menonaktifkan level itu di program lain, dan master Level menolak membuat atau mengaktifkannya lagi. Pendaftaran lama yang sudah memilihnya tetap bisa disetujui, lalu levelnya ditetapkan staf.

## Pendaftaran: jadwal, paket, dan buku (migrasi 015)
- Persetujuan memilih jadwal per program (`enrollment_jadwal`, boleh lebih dari satu). Hanya jadwal disetujui, sesuai level, dan belum berakhir; ruang penuh dan jadwal bentrok ditolak. Bila ada jadwal, staf wajib memilih atau menandai "Tentukan nanti" (API: `jadwal_ids: []`). Jadwal bisa diisi atau dipindah di detail siswa. Ganti level melepas jadwal level lama.
- Daftar absensi hanya memuat siswa jadwal itu. Siswa yang belum punya jadwal berlaku tetap muncul di semua jadwal levelnya, supaya data lama tidak hilang. Akses guru ke nilai dan data siswa tetap berdasarkan level.
- Cara bayar course fee dipilih saat daftar (`registrasi_program.tipe`): bulanan, paket 4, atau paket 6. Paket hanya muncul bila tarifnya ada; harga dari menu Tarif. Harga paket sudah termasuk diskon (keputusan pemilik): tagihan paket tidak bisa diberi diskon manual, dan diskon per siswa hanya memotong tagihan bulanan. Program gratis tetap Rp 0.
- Buku (`registrasi_buku.pilihan`): tidak ada lagi buku wajib/opsional (keputusan pemilik). Pendaftar mencentang buku yang dibeli, dan buku tanpa pilihan tidak ditagihkan. Gratis hanya ditetapkan Admin/SA, dengan alasan; tercatat sebagai tagihan Rp 0.
- Ganti level dan penetapan level Placement Test: staf memilih beli atau tidak beli per buku di dialog (`GET /keuangan/enrollment/:id/buku`, lalu `POST .../level` dengan `buku`); gratis hanya Admin/SA. Tidak ada buku yang ditagihkan otomatis, dan buku yang sudah pernah ditagihkan ke siswa tidak ditagihkan lagi.
- Kolom `buku.wajib` tidak dipakai lagi dan tidak dihapus dari database. Hanya dibaca untuk pendaftaran lama yang belum mencatat pilihan bukunya, supaya totalnya tidak berubah.
- Stok buku berkurang di semua jalur penagihan, termasuk pendaftaran, ganti level, dan buku gratis. Stok habis: persetujuan ditolak dengan pesan (pilih "Tidak beli" atau tambah stok); ganti level tetap jalan dengan peringatan dan bukunya tidak ditagihkan.

## Paket 13 (biaya buku, course fee per siswa, satu pembayaran saat daftar)
- Aturan buku wajib/opsional di bagian ini sudah diganti; lihat "Pendaftaran: jadwal, paket, dan buku".
- Migrasi 012: `buku.wajib`; `enrollment.diskon_cf` + `diskon_cf_alasan` (diskon course fee melekat ke program siswa, berlaku seterusnya, nominal Rp per bulan + alasan teks bebas); tagihan jenis `registrasi`; tabel `registrasi_buku` (buku opsional yang dipilih pendaftar).
- Ringkasan biaya pendaftaran (`GET /public/biaya`): registrasi (sekali) + course fee bulan pertama + buku wajib + buku opsional terpilih = satu pembayaran, satu bukti. Placement Test hanya membayar registrasi (tidak ada biaya placement test).
- Bulan course fee pertama: tanggal (WIB) lebih dari 25 berarti bulan depan, selain itu bulan berjalan. Staf bisa mengganti bulan saat persetujuan. Aturan ini hanya untuk tagihan course fee pertama.
- Persetujuan membuat tagihan registrasi, course fee, dan buku, lalu membagi jumlah yang diterima berurutan registrasi, course fee, buku. Kurang bayar: sisanya tetap tagihan terbuka. Lebih bayar: ditolak server (409), staf menolak atau meminta bukti ulang. Bila `dibayar` tidak diisi, dianggap sama dengan total bila ada bukti, 0 bila tidak ada.
- Level: Placement Test tidak ditagih apa pun. Setelah level ditetapkan (`POST /keuangan/enrollment/:id/level` atau PATCH enrollment), buku wajib level baru ditagihkan (idempotent per buku) dan course fee pertama dibuat bila belum pernah ada. Naik level biasa hanya menagih buku wajib; course fee berikutnya memakai tarif level baru dikurangi diskon.
- Dashboard: tagihan registrasi dihitung dari tagihan; pendaftaran lama tanpa tagihan tetap dihitung dari tabel registrasi.
- Diskon course fee per siswa (`PUT /keuangan/enrollment/:id/biaya`) hanya Admin/SA, sama seperti diskon tagihan. Staff tetap bisa menetapkan atau menaikkan level (menagih buku wajib), tetapi tidak mengubah diskon.

## Pencarian dan kalender (migrasi 016)
- Pencarian di navbar (`CariGlobal` di `packages/ui`): hasil menu dihitung di browser, data dari `GET /api/cari`. Hanya setelah login: header web untuk pengunjung tidak memuat pencarian dan Kalender (permintaan pemilik), dan API publiknya dihapus. Tiap jenis data hanya dicari bila peran punya hak baca, dengan batasan baris yang sama seperti halaman daftarnya. Siswa hanya menemukan tagihan, pesan, ujian, dan kalendernya. Jenis baru: tambah di `modules/cari/routes.ts` dan `TUJUAN` di `CariPortal.tsx`.
- Hasil pencarian membuka halaman daftar dengan `?q=` terisi (`dariUrl` di `paging.tsx`).
- Kalender: SA/Admin/Staff mengatur waktu libur dan kegiatan (`kegiatan`), tanpa approval, tercatat di audit log. Pertemuan kelas dibaca langsung dari jadwal; pada tanggal libur ditandai tidak masuk. Guru dan siswa hanya melihat kelasnya sendiri. Sesuai pola matriks, hanya SA yang menghapus; Admin/Staff bisa menyembunyikan.
- Audiens kegiatan tinggal `siswa` dan `staf`. Nilai lama `publik` di tabel dibaca sebagai `siswa`.
- Tampilan kalender (pilihan pemilik, 2026-12-23): papan mingguan, hari menyamping dan jam ke bawah, warna per program; staf dan guru bisa beralih ke satu baris per kelas. Tampilan bulanan dihapus karena penuh bila banyak kelas sehari. `jadwal` tetap satu baris per hari; pertemuan satu kelas dikenali dari level, guru, dan jam yang sama (`kunci`).
- Libur selalu terlihat siswa (tidak bisa "staf saja"). Ujian dan jatuh tempo tagihan tidak ditampilkan di kalender karena tidak diminta. Libur belum memblokir pengisian absensi.

## Paket 14 (menu siswa, hak akses, akun guru)
- Web: siswa yang sudah masuk tidak melihat menu Daftar, Cek status, Masuk; `/daftar` dan `/status` dialihkan ke `/akun`. Akun staf yang membuka web tetap melihatnya.
- SA boleh menyetujui buatannya sendiri untuk semua jenis pengajuan (`canDecide`). Ini menggantikan larangan di Fase 3. Peran lain tidak boleh, termasuk Admin untuk pendaftaran siswa (menggantikan pengecualian di Revisi Paket 2).
- Admin tidak bisa menonaktifkan SA, Admin, atau Principal. (Diperketat: lihat "Akun pengguna hanya untuk SA".)
- Membuat master guru sekaligus membuat akun role Guru (password awal di form yang sama). Akun berstatus `pending` sampai data guru disetujui, dan tidak bisa diaktifkan lewat Access Management. Akun Guru yang sudah ada dengan email sama dihubungkan tanpa mengubah password. Tombol "Buat akun" tinggal untuk guru lama yang belum punya akun.
- Menghapus akun guru melepas hubungannya dari master guru, sehingga akun bisa dibuat lagi.
- Status akun mengikuti status master guru: penonaktifan yang disetujui menutup akun dan sesinya, pengaktifan membukanya lagi. Akun yang juga punya role lain (mis. Admin) tidak disentuh.
- Perubahan stok buku lewat approval menerapkan selisihnya (`selisih` di `entities.ts`), karena stok juga berubah oleh tagihan selagi pengajuan menunggu. Hasil di bawah 0 ditolak.
- `GET /approvals` menyertakan `rujukan` (nama untuk id guru, ruang, level, program) agar halaman Approval tidak menampilkan id.
- Data dummy: `npm run db:seed-dummy -w @ecc/api -- --master` hanya mengisi master data (guru + akun login, ruang, buku, jadwal, tarif). Tanpa `--master` siswa dan transaksi ikut dibuat. Keduanya tidak jalan bila data dummy sudah ada, kecuali dengan `--reset`.
## Lupa password portal
- Belum ada penyedia email, jadi alurnya: staf mengisi email di `/lupa-password`, permintaan masuk lonceng dan Access Management, Admin/SA membuat tautan sekali pakai (berlaku 24 jam) dan mengirimkannya sendiri, staf membuat password baru di `/atur-password`. Admin tidak pernah tahu password barunya. Bila penyedia email sudah dipilih, token yang sama bisa dikirim otomatis.
- Admin hanya melihat dan menangani akun Guru, Staff, dan Siswa; akun Admin dan SA hanya oleh SA. SA satu-satunya yang lupa password memakai `npm run db:reset-sa-password -w @ecc/api`.
- `POST /auth/forgot` selalu menjawab 204 agar email terdaftar tidak bisa ditebak. Hanya hash token yang disimpan (`password_reset`, migrasi 013); token dibawa di fragment URL. Tautan batal bila dibuat tautan baru, atau password, role, atau status akun berubah.
- Siswa tetap meminta bantuan lewat WhatsApp; Admin membuat tautannya dari tombol "Reset password" di Access Management.

## User manual
- Ikon tanda tanya di navbar portal (sebelah lonceng) membuka `/panduan`, langsung ke panduan halaman yang sedang dibuka. Isinya di `apps/portal/src/panduan.ts`, satu kunci per alamat menu, disaring menurut peran. Mengubah alur atau nama tombol = perbarui juga file ini.

## Guru pengganti (migrasi 017)
- SA/Admin/Staff menunjuk pengganti tanpa approval (keputusan pemilik). Tercatat di audit log.
- Tabel `pertemuan` hanya menyimpan pengecualian per jadwal + tanggal: `guru_pengganti_id` terisi = diganti, NULL = ditiadakan. Jadwal utama tidak berubah.
- Bentrok dihitung per tanggal (`guruSibuk`): guru yang sedang digantikan atau kelasnya ditiadakan dianggap bebas. Jadwal baru atau perubahan jam jadwal juga diperiksa terhadap penunjukan yang akan datang.
- Absensi tanggal itu hanya diisi pengganti (selain staf). Nilai tetap mengikuti guru jadwal, karena dicatat per level. Riwayat absensi menampilkan guru yang mengajar.
- Alasan hanya terlihat oleh SA/Admin/Staff. Honor guru dihitung di Payroll (lihat bagian Payroll).
- Pertemuan yang ditiadakan memakai kolom `libur` di respons kalender, jadi tampil dan dihitung seperti hari tidak masuk.
## Aksi tabel dan persetujuan massal
- Aksi di baris tabel memakai komponen `Aksi` (ikon + nama saat diarahkan; di HP namanya tertulis). Aksi yang mengubah data atau membuka formulir ubah wajib punya `tanya` (popup klarifikasi). Aksi yang hanya menampilkan data (Lihat, Peserta & hasil) langsung terbuka.
- Formulir tambah/ubah dibuka di `Drawer isian`, yang tidak tertutup oleh klik di luar panel atau Esc.
- Role akun diubah lewat popup, bukan centang langsung di tabel.
- Approval massal (`POST /approvals/setujui-banyak`, maks. 200) memproses id yang ditampilkan di popup (`GET /approvals/bisa-disetujui`). Tiap pengajuan punya transaksi sendiri; yang gagal tetap menunggu dengan alasannya. Buatan sendiri dilewati, kecuali untuk SA.
- Aturan pemilik (2026-12-23): semua yang butuh persetujuan punya "Setujui semua", kecuali pendaftaran siswa (perlu jadwal dan verifikasi pembayaran per siswa) dan pembayaran dari siswa (diminta kembali satu per satu pada hari yang sama). Ini menggantikan pengecualian lama untuk ubah data siswa dan pesan.
- Ubah data siswa, pesan, pengingat tagihan, cuti siswa, dan cuti guru/staf memakai `ruteSetujuiSemua` (`core/massal.ts`) dan `SetujuiSemua` di portal. Persetujuan satuan dan massal memanggil fungsi yang sama, jadi aturannya tidak bisa berbeda. Antrean persetujuan baru harus memakai keduanya.

## Kemudahan bagi pengguna baru (2026-12-23, tanpa migrasi)
Pemilik memilih ketiga paket usulan UI/UX. Ikon tabel dan popup konfirmasi tetap seperti sebelumnya.
- Istilah: Dashboard = Beranda, Approval = Persetujuan, Access Management = Akun pengguna, Audit Log = Riwayat perubahan, Kirim Tagihan = Pengingat tagihan, course fee = biaya kursus, akrual = pendapatan bulan ini, role = peran. Alamat halaman, nama modul API, dan bagian lama dokumen ini tetap memakai nama lama. Nama lama masih bisa diketik di pencarian (`kata` di `menu.ts`). Tagihan lama berawalan "Course fee" diganti saat dibaca (`TAGIHAN_SQL`), datanya tidak diubah.
- Batas login (`core/limit.ts`): hanya password salah yang dihitung, 10 kali per 15 menit per IP + email, dan 100 kali per IP. Ganti password dihitung per akun.
- Web: `/` adalah halaman depan untuk calon siswa. Datanya dari `GET /public/program`: harga mulai, hari, dan jam kelas, tanpa nama guru, ruang, dan jumlah siswa. Kalender dan pencarian tetap hanya setelah login. Siswa mendarat di Beranda; di HP menu yang jarang dipakai ada di "Lainnya".
- Tahap "Menunggu pembayaran" dihitung dari ada tidaknya bukti, bukan status baru di database.
- Draf formulir pendaftaran disimpan di perangkat (localStorage) selama 7 hari, tanpa password dan bukti bayar.
- Pendaftaran disetujui dalam tiga langkah (`ApprovePanel`). Aturan server tidak berubah: tanpa bukti, biaya registrasi harus dibebaskan.
- Isian yang belum disimpan di Absensi dan Nilai dijaga `useJagaIsian` (`jaga.ts`). Karena itu portal memakai data router.
- Tabel portal di HP: atribut `data-kartu` menentukan judul, info penting, dan status di kartu; kolom lain tampil setelah diketuk. Tabel isian (absensi, nilai) sengaja tanpa atribut ini.
- Isian rupiah memakai `InputRupiah`, tanggal memakai `tgl`/`tglJam`, halaman kosong memakai `Kosong`. Ekspor CSV tetap YYYY-MM-DD.
- Warna status: hijau selesai atau aktif, kuning menunggu, merah terlambat atau ditolak, abu-abu nonaktif atau batal.

## Isi absensi cepat (2026-12-23, tanpa migrasi)
- Halaman Absensi dibuka dengan daftar kerja (`GET /akademik/absensi/pertemuan`): kelas hari ini dan pertemuan 14 hari terakhir yang belum diisi. Guru melihat kelasnya sendiri termasuk sebagai pengganti, staf melihat semua kelas. Kueri yang sama dipakai Beranda guru (`pertemuanTerakhir`).
- Pertemuan yang belum pernah diisi dibuka dengan semua siswa "hadir"; pengisi hanya mengubah yang tidak hadir. Baru tercatat setelah disimpan. Siswa yang terdaftar setelah tanggal itu (`baru`) tidak ikut ditandai, kecuali bila seluruh kelas begitu (data siswa dimasukkan setelah kelasnya berjalan).
- Baris "hadir" yang tidak disentuh dikirim dengan `bawaan: true`, sehingga tidak menimpa isian orang lain yang lebih dulu tersimpan.
- Satu kelas tampil penuh tanpa halaman, dan disimpan dengan satu perintah database. Pertemuan yang dibuka ada di alamat halaman (`?jadwal=&tanggal=`).
- Nilai: pilih program dulu, baru level. Pilihan yang hanya satu langsung terpilih.

## Pembayaran, tagihan, dan kwitansi (migrasi 018)
- Cara bayar tunai, QRIS, dan transfer berlaku di pendaftaran (`registrasi.metode`), konfirmasi siswa (`pembayaran_klaim`), dan pencatatan staf. Daftarnya di `METODE_BAYAR` (`packages/shared`). Bukti opsional (keputusan pemilik).
- Pembayaran tetap diverifikasi staf. Tanpa bukti, persetujuan pendaftaran mewajibkan jumlah yang diterima (`dibayar`), minimal biaya registrasi, kecuali dibebaskan. Ini menggantikan aturan "tanpa bukti harus dibebaskan".
- Tanggal daftar = saat formulir pendaftaran masuk (`tanggalDaftar`). Bulan tagihan tidak boleh sebelum bulan daftar, dan jatuh tempo tidak boleh sebelum tanggal daftar. Tagihan massal melewati siswa yang belum mendaftar pada bulan itu.
- Jatuh tempo biaya kursus tetap tanggal 10. Bila tanggal itu sudah lewat saat tagihan dibuat, jatuh temponya 7 hari setelah dibuat (`jatuhTempoWajar`). Migrasi 018 menggeser tagihan lama yang jatuh tempo sebelum siswa mendaftar.
- Ubah tagihan (`PATCH /keuangan/tagihan/:id`, pilihan pemilik): Admin/SA, jatuh tempo dan nominal, selama belum ada pembayaran atau konfirmasi yang menunggu, alasan wajib, nilai lama dan baru masuk audit log. Nominal paket terkunci.
- Alasan diskon (`diskon_alasan`, termasuk "Gratis program" dan alasan buku gratis) adalah catatan internal (keputusan pemilik). API tidak mengirimnya ke siswa; siswa hanya melihat besar potongannya.
- Jual buku dan tagihan lain-lain (migrasi 022, jenis `lainnya`): `POST /keuangan/tagihan` menerima beberapa buku (`items`) dan `bayar` untuk mencatat lunas dalam transaksi yang sama. `bayar.total` harus sama dengan total di server. Satu buku satu tagihan, supaya stok kembali per buku saat dibatalkan. Siswa aktif wajib dipilih; Staff juga boleh membuat tagihan lain-lain.
- Kartu bayaran digital (pilihan pemilik, `GET /keuangan/kartu[/:siswaId]?tahun=`, `kartu.ts`): 12 bulan per program, dihitung dari tagihan dan pembayaran, tanpa tabel sendiri. Paket mengisi semua bulannya. Angka "Belum dibayar" mencakup semua tahun. Bulan cuti berasal dari `bulanCuti`.
- Kwitansi satu per pembayaran (`GET /keuangan/kwitansi`), bernomor menurut urutan pencatatan supaya nomornya tidak berubah. Tampil di atas halaman (`bukaKwitansi`), bukan di tab baru.

## Kabar langsung, login, dan formulir (tanpa migrasi)
- Kabar langsung (`core/realtime.ts`, `packages/ui/src/realtime.ts`): browser menahan satu permintaan `GET /api/realtime` (long polling, maks. 25 detik). Server menjawab begitu ada data yang berubah, hanya dengan nama topiknya, lalu layar memuat ulang datanya lewat endpoint biasa. Sejak 2026-12-26 siswa hanya menerima kabar tentang datanya sendiri (lihat bagian Performa). Dipilih daripada SSE/WebSocket karena melewati rewrite Vercel tanpa masalah buffering. Catatannya di memori satu proses; bila API dijalankan lebih dari satu instance, kabar perlu lewat database. Pembaruan tiap 60 detik tetap ada sebagai cadangan.
- Endpoint baru yang mengubah data: pastikan awalan alamatnya ada di `topikDari`. Daftar baru yang perlu segar sendiri: tambah di `SEGAR` (`paging.tsx`). Halaman yang sedang diisi (absensi, nilai, peserta ujian) sengaja tidak dimuat ulang.
- Halaman Cek status (tanpa login) memeriksa ulang tiap 20 detik selama menunggu. Batas percobaannya hanya menghitung kode atau email yang salah.
- Siswa yang mengganti password dikeluarkan dan diarahkan ke halaman masuk. Setelah memakai tautan reset, siswa mendapat tautan ke halaman masuk web; alamatnya diambil dari `CORS_ORIGINS` (asal selain portal), dan tidak ditampilkan bila isinya bukan tepat dua alamat.
- Web memperbarui sesi yang habis (15 menit) sendiri, seperti portal. Pembaruan sesi antar-tab bergantian (`satuPerSatu`), karena token lama yang dipakai dua kali mengakhiri semua sesi. Kecuali token itu baru dirotasi kurang dari 30 detik dan sesinya masih berjalan (`JEDA_ROTASI_DETIK`), misalnya halaman dimuat ulang sebelum jawabannya sampai.
- Tanggal lahir: umur 2 sampai 60 tahun menurut tanggal WIB, tepat di batasnya boleh (`checkTglLahir` di `packages/shared`, dipakai API dan form). Data lama di luar batas tetap bisa diubah isian lainnya.
- Level diurutkan menurut program lalu `urutan` di semua daftar dan dropdown.
- Peran akun siswa tidak bisa diubah dan tidak bisa digabung; akun lain tidak bisa menjadi Siswa. Akun siswa yang terlanjur berubah perannya bisa dikembalikan dari Akun pengguna.
- `Drawer` dan semua popup punya tombol tutup bawaan di kanan atas.

## Akun pengguna hanya untuk SA (tanpa migrasi)
- Menu Akun pengguna, API `/api/access`, hasil pencarian akun, dan antrean permintaan reset password hanya untuk SA. Sebelumnya Admin bisa menonaktifkan dan mereset akun Guru, Staff, dan Siswa. Ini menggantikan aturan lama di bagian "Lupa password".
- Tetap boleh untuk Admin: Pengaturan (dulu menumpang izin `access`, sekarang diperiksa langsung sebagai SA/Admin), menambah guru beserta akunnya, dan menonaktifkan siswa dari menu Siswa.
- Admin yang menerima laporan lupa password meneruskannya ke SA. Sebaiknya ada minimal dua akun SA aktif.

## Absensi: tanggal dulu, laporan harian (2026-12-23, tanpa migrasi)
- Pemilik memilih "Tanggal dulu, lalu daftar kelas": `GET /akademik/absensi/pertemuan?tanggal=` hanya memuat kelas pada hari itu, sehingga tanggal yang salah hari tidak bisa dipilih. Dropdown jadwal dihapus. Kelas pada hari libur tetap tampil dengan peringatan.
- Satu siswa hanya punya satu catatan per jadwal per tanggal (UNIQUE sejak migrasi 006); menyimpan ulang mengganti. Siswa tanpa pilihan jadwal muncul di semua kelas levelnya, jadi setelah diabsen di satu kelas ia ditolak (409) di kelas lain level itu pada tanggal yang sama. Penyimpanan dikunci per level + tanggal.
- Laporan harian (`GET /akademik/absensi/laporan?tanggal=`): tidak masuk = izin, sakit, atau alpa. Disorot bila 2 kali atau lebih berturut-turut, atau 3 kali atau lebih dalam 30 hari terakhir (bukan bulan kalender). Dihitung per program dari absensi yang tercatat saja, jadi libur dan pertemuan yang belum diisi tidak memutus hitungan.
- Notifikasi absensi: lonceng, badge menu, dan "Perlu dikerjakan" menghitung pertemuan 14 hari terakhir yang sudah selesai jamnya tetapi absensinya belum disimpan (`antrean.absensi`). Guru untuk kelasnya sendiri, SA dan Staff untuk semua kelas; Admin tidak, karena tidak bisa mengisi absensi baru. Guru kini juga punya lonceng.
- `VersiBaru` di portal menawarkan muat ulang bila tab masih menjalankan versi lama setelah deploy.

## Cuti siswa, guru, dan staf (migrasi 020)
- Aturan pemilik (2026-12-23): cuti diajukan siswa, guru, dan staf; siswa paling lama 2 bulan, lebih dari itu akun nonaktif dan harus membayar pendaftaran lagi; bulan cuti tidak ditagihkan. Sisanya di bawah ini pilihan Claude.
- Masing-masing mengajukan cutinya sendiri. Admin/SA memutuskan (`cuti_siswa`, `cuti_pegawai` di `APPROVAL_RULES`).
- Cuti siswa mulai tanggal berapa pun (`tanggal_mulai`, dipakai absensi). Aturan pemilik (2026-12-23): bila mulai di tengah bulan, bulan berjalan tetap ditagih penuh dan bebas biaya mulai tanggal 1 bulan berikutnya, paling lama 2 bulan (`bulan_mulai` = bulan bebas pertama, `bulanBebasCuti`). Batas nonaktif dihitung dari bulan bebas itu. Pengajuan yang baru disetujui setelah tanggal mulainya tetap memakai bulan bebas yang diajukan, tetapi siswa baru hilang dari absensi sejak disetujui (pilihan Claude).
- Berlaku untuk semua program siswa. `lama` = jumlah bulan yang tidak ditagih. Batasnya `CUTI_MAKS_BULAN` di `packages/shared`.
- Kembali dari cuti harus dinyatakan (siswa atau staf menekan Masuk lagi), hari ini atau tanggal 1 bulan depan. Bulan masuknya ditagih penuh. Bila masuk lebih awal dari rencana, tagihan bulan berikutnya yang telanjur dibatalkan juga dibuat lagi. Tanpa pernyataan itu siswa tetap dihitung cuti sampai 2 bulan, lalu siswa dan akunnya dinonaktifkan oleh `prosesCutiLewat` (saat API menyala dan tiap jam).
- Cuti berikutnya paling cepat setelah satu bulan belajar, supaya batas 2 bulan tidak dilewati dengan cuti yang disambung.
- Tagihan (`modules/cuti/tagihan.ts`): yang belum dibayar dan mulai di bulan cuti dibatalkan dengan alasan "Siswa cuti". Yang sudah dibayar, dan paket yang mulai sebelum cuti, masanya mundur; bulan yang dilewati disimpan di `tagihan.bulan_dilewati`. Siapa pun yang menghitung cakupan bulan sebuah tagihan harus memakai kolom ini.
- Kartu bayaran menandai bulan cuti sebagai "Cuti" dan memundurkan sisa paket memakai `bulan_dilewati`.
- Laporan harian dan rekap absensi tidak menghitung catatan yang jatuh pada masa cuti, misalnya bila cutinya disetujui setelah kelas hari itu diabsen. Catatannya sendiri tidak dihapus.
- Siswa cuti tidak ada di absensi dan kalender selama cutinya (`sedangCuti`, dipakai `pesertaJadwal`). Kursinya di jadwal tetap dihitung terisi.
- Mengaktifkan lagi siswa yang lewat batas mencatat tagihan registrasi yang langsung lunas, atau dibebaskan dengan alasan. Akunnya tidak bisa diaktifkan lewat Akun pengguna selama data siswanya nonaktif.
- Cuti guru dan staf per tanggal, tanpa batas jumlah hari. Menyetujuinya tidak menunjuk pengganti; kelas yang terdampak ditampilkan dengan tombol ke formulir guru pengganti. Guru yang cuti tidak bisa dipilih menjadi pengganti. Staff melihat cuti guru yang disetujui tanpa alasannya.
- Permintaan pemilik (2026-12-23): yang boleh mengubah jadwal (izin `jadwal` update: Staff, Admin, SA) mendapat notifikasi untuk mengisi guru pengganti. `antrean.pengganti` menghitung kelas dari hari ini ke depan yang masih atas nama guru yang cutinya disetujui, dan berkurang begitu diisi atau ditiadakan.
- Akun Guru yang juga Admin tidak bisa memutuskan cutinya sendiri; hanya SA yang boleh memutuskan miliknya sendiri.

## Vercel hanya men-deploy `main`
- Pemilik setuju (2026-12-23) push ke PR tidak lagi membuat preview, untuk menghemat kuota 100 deployment sehari. Pola `**` mencakup nama branch yang memakai garis miring; `main: true` menang karena satu aturan `true` cukup.
- Branch yang belum memuat pengaturan ini masih ikut di-deploy.

## Tur pertama login dan perapian tata letak (2026-12-23, tanpa migrasi)
- Tur portal (`Tur.tsx`) punya empat langkah: menu, notifikasi, user manual, profil. Bagian yang ditunjuk diberi atribut `data-tur`; langkah untuk bagian yang tidak ada pada peran itu dilewati.
- Tur tampil sekali per pengguna di tiap perangkat, dicatat di localStorage (`ecc.tur.<id pengguna>`), jadi tidak perlu kolom baru. Bisa diulang dari menu profil. Skrip uji browser perlu menutupnya dulu atau mengisi kunci itu.
- `.toolbar`: isi pertama di kiri, sisanya berkumpul di kanan, berapa pun jumlahnya. Di HP, pencarian selebar layar dan sisanya berbagi baris berikutnya. Halaman baru cukup memakai `.toolbar` tanpa pengaturan sendiri.
- Web: judul halaman akun memakai `h2`. Tombol yang berdampingan dengan isian berlabel mengikuti pola `.cek-form`.

## Admin memakai semua modul (2026-12-25, tanpa migrasi)
- Keputusan pemilik: peran Admin dipertahankan, dengan CRUD di semua modul dan boleh menyetujui buatannya sendiri. Ini menggantikan aturan "hanya SA yang boleh menyetujui buatannya sendiri" dan "Akun pengguna hanya untuk SA" di bagian-bagian sebelumnya.
- Isi matriks Admin sama dengan SA. Satu-satunya batas: akun SA. Admin tidak bisa mengubah, menonaktifkan, menghapus, atau mereset akun SA, dan tidak bisa memberi peran SA kepada siapa pun (`canManageAccount` di `packages/shared`, dipakai API dan portal).
- Riwayat perubahan menampilkan tindakan semua orang bagi Admin.
- Persetujuan sendiri diatur `canApproveOwn`. Peran penyetuju lain yang ditambahkan nanti tetap tidak boleh menyetujui buatannya sendiri.

## Cakupan data Guru per kelas (2026-12-25, tanpa migrasi)
- Aturan pemilik: guru tidak bisa mengakses kelas lain. Kelas = jadwal guru itu, bukan levelnya. Berlaku untuk siswa, nilai, raport, peserta dan hasil ujian, ringkasan beranda, pencarian, dan penerima pesan (`enrollmentGuru` dan `guruKelasSiswa` di `core/scope.ts`).
- Siswa yang belum memilih jadwal terlihat oleh semua guru di levelnya, sama seperti di absensi. Pilihkan jadwalnya supaya hanya gurunya yang melihat.
- Guru pengganti membuka absensi pertemuan yang digantikannya saja. Nilai dan raport tetap pada guru aslinya.
- Yang tetap terlihat oleh semua guru karena bukan data kelas: daftar level, buku, guru, dan jadwal ujian.

## Peran baru dan batas program atau level (2026-12-25, migrasi 023)
- Peran baru: Koordinator Program (`KoorProgram`), Koordinator Level (`KoorLevel`), Front Office (`FrontOffice`), HR & Keuangan (`HRKeuangan`). Program dan level yang dipegang disimpan di `user_program` dan `user_level`. Peran guru dan koordinator bisa digabung; aksesnya gabungan keduanya.
- Aturan pemilik: Koordinator Program tidak bisa mengakses di luar programnya dan Koordinator Level tidak di luar levelnya. Ditegakkan di API lewat `scopesOf` dan `core/scope.ts`; data di luar batas dijawab 404 atau tidak ikut di daftar.
- Buku menempel pada level dan level pada program, jadi buku baru wajib punya level. Kalender libur dan kegiatan terbuka untuk semua. Siswa di dua program terlihat oleh kedua koordinatornya, tetapi tagihan, absensi, dan nilai hanya dari program masing-masing; cuti dan ubah datanya cukup diputuskan salah satu.
- Uang dicatat Front Office. Koordinator Program boleh mencatat dan memeriksa pembayaran di programnya sebagai cadangan, selalu terbuka; nama penerima tercatat di setiap pembayaran.
- Koordinator Program boleh menyetujui buatannya sendiri untuk jadwal, stok buku (kini lewat stock opname), dan pengingat tagihan (`canApproveOwn`). Selain itu tetap orang lain.
- Tarif dari Koordinator Program berupa usulan (`tarif_usulan`), berlaku setelah disetujui Principal, Admin, atau SA.
- Staff menginput data master tanpa data uang: buku diajukan tanpa harga, dan harga diisi penyetuju. Staff tidak mengganti level siswa karena itu membuat tagihan.
- Laporan Principal semula hanya untuk Principal dan SA; sejak migrasi 025 Admin juga boleh. Dashboard keuangan untuk HR & Keuangan, Admin, Principal, dan SA. Batas di "Perlu diputuskan" (80%, 50%, 90%) dan stok 5 adalah pilihan Claude.
- Ujian dipakai Bahasa Inggris, try out dipakai Bimbel, Coding belum memakai keduanya (`JENIS_UJIAN_PROGRAM`). Satu menu yang namanya mengikuti program pengguna. Hasil try out tidak menentukan naik level.
- User manual membaca matriks akses untuk menentukan siapa yang melihat sebuah langkah.
- Akun contoh per peran: `seedAkunPeran`, dijalankan dari workflow Database. Akun yang sudah ada tidak diubah.
- Ujian dan try out punya jam dan ruang (migrasi 024) dan tampil di kalender: guru melihat milik kelasnya, siswa yang diikutinya dan yang terbuka untuk levelnya. Ruang yang dipakai ujian lain atau kelas lain pada jam itu ditolak, kecuali kelas dari level yang diujikan. Data lama tanpa jam tetap tampil tanpa jam.
- Biaya ujian per siswa bisa didiskon atau digratiskan oleh yang punya hak `keringanan`, wajib dengan alasan. Tagihannya tetap ada dengan diskon, supaya nilai yang dibebaskan terhitung di laporan.
- Favicon web siswa hijau dengan gambar buku, portal tetap biru dengan topi wisuda, supaya tab keduanya mudah dibedakan.

## Kelas ujian, alert, persetujuan data, dan batas unduh (2026-12-25, migrasi 025)
- Ujian bisa dipasang ke satu atau beberapa kelas (`ujian_jadwal`); tanpa pilihan berarti semua kelas di levelnya. Siswa hanya melihat ujian level dan kelasnya, atau yang sudah diikutinya. Siswa tanpa jadwal tetap bisa ikut. Ruang ujian boleh sama dengan ruang kelas yang dipilih saja.
- Definisi pemilik: menu Ujian selalu untuk kenaikan level, jadi tidak ada centang tambahan. Ulangan harian sampai bulanan masuk Nilai.
- Alert diatur di `/pengaturan?tab=alert` (SA dan Admin): jenis di `packages/shared/src/alert.ts`, aturan di tabel `alert_aturan`. Alert dihitung saat dibuka, tampil di Beranda dan lonceng tanpa popup, dan dibatasi cakupan data penerimanya. Buku untuk ujian dihitung dari level berikutnya menurut `levels.urutan`.
- Dashboard koordinator tidak memuat nominal uang (permintaan pemilik), hanya jumlah dan persentase siswa. Koordinator Program tetap melihat nominal di menu Tagihan karena menjadi cadangan penerima uang.
- Nilai bulanan disimpan di `nilai_bulanan` setiap kali nilai diubah. Tanpa data tahun lalu, pembandingnya 3 bulan sebelumnya.
- Unduh memakai endpoint sendiri dengan hak `unduh_siswa` dan `unduh_tagihan` dan tercatat di audit. CSV siswa hanya berisi nomor induk, nama, program, status. CSV absensi dihapus. Daftar biasa dibatasi 50 baris per halaman di API.
- Front Office dan Staff tidak melihat rekap bulanan dan jumlah siswa. Front Office tetap melihat uang hari ini untuk mencocokkan kas.
- Pendaftaran mencatat persetujuan data: cara (web atau lisan), waktu, nama pemberi, dan petugas. Persetujuan promo terpisah dan bisa dihentikan. Isian baru (kelas di sekolah, asal info, tujuan; kecamatan sudah dihapus) boleh kosong.
- Teks harga dan jadwal di kartu program web dihapus untuk semua program (keputusan pemilik); biaya tampil di formulir pendaftaran.

## Data hanya untuk yang memerlukan (2026-12-25, migrasi 026)
- Keputusan pemilik: akun Principal dan HR & Keuangan, seperti akun SA, hanya dikelola SA: membuat, mengubah, mereset password, menonaktifkan, menghapus, dan memberi perannya (`HANYA_SA` di `packages/shared`).
- Password yang ditentukan orang lain wajib diganti pemiliknya saat pertama masuk (`users.ganti_password`). Sampai diganti, akun hanya bisa memakai `/api/auth`. Berlaku untuk akun dan password baru; akun yang sudah ada tidak diubah. Menetapkan password lewat tautan reset sudah termasuk mengganti.
- Front Office melayani satu siswa tiap kali. Kwitansi yang tampil adalah yang diterima atau dicatat hari ini; kwitansi lama dan daftar tagihan dibuka dengan memilih siswanya atau mengetik nomor persisnya. Daftar lengkap mengikuti hak `unduh_tagihan`.
- Jumlah seluruh siswa dan pendaftar tidak dikirim ke Front Office dan Staff (`tahuJumlahSiswa`). Daftarnya hanya memberi tahu apakah masih ada halaman berikutnya. Jumlah pendaftaran yang menunggu tetap tampil karena itu antrean kerja.
- Guru: alamat untuk HR & Keuangan, Admin, SA, dan guru itu sendiri. HP untuk semua staf kecuali sesama guru. Email untuk HR & Keuangan, Principal, Koordinator Program, Staff, Admin, SA. Sesama guru hanya nama dan program (`LIHAT_GURU` di `approval/engine.ts`).
- Siswa: Guru dan Koordinator Level menerima nama, umur, kelas di sekolah, tujuan kursus, serta nama dan HP wali. Untuk akun gabungan, diperiksa per siswa (`siswaLengkap`).
- Pendaftaran: HR & Keuangan menerima nama, program, biaya, cara bayar, dan bukti. Staff menerima biodata dan status bukti (sudah ada atau belum), tetap bisa mengunggahnya, tanpa biaya dan isi buktinya.
- Staff tidak lagi membuka nilai, komponen nilai, dan raport.
- Alasan cuti siswa hanya untuk yang memutuskannya. Alasan penolakannya tidak dicatat di Riwayat perubahan.
- Daftar berisi data orang atau uang paling banyak 50 baris per halaman; permintaan yang lebih besar dipotong. Level, jadwal, ruang, dan ujian boleh sampai 500 karena dipakai mengisi dropdown.
- Pencarian mengikuti aturan yang sama: kolom yang tidak ditampilkan juga tidak bisa dicari.
## Password, sesi, dan batas login (migrasi 019)
- Password akun portal minimal 12 karakter, siswa 8 (`packages/shared/src/password.ts`, dipakai API dan form). Password umum, berurutan, dan berulang ditolak. Berlaku untuk password baru; yang lama tetap bisa dipakai.
- Access token membawa id sesi (`refresh_tokens.sesi_id`) dan diperiksa di setiap permintaan, jadi keluar atau ganti password langsung mengakhirinya. Token tanpa id sesi ditolak; browser memperbaruinya sendiri.
- Batas login menggantikan aturan per IP + email: 10 password salah per 15 menit per akun dari mana pun, 100 per alamat IP. Perangkat yang pernah berhasil masuk ditandai cookie `ecc_perangkat` (180 hari, hanya untuk hitungan ini) dan punya jatah sendiri, supaya orang lain tidak bisa mengunci pemilik akun.
- IP pengunjung diambil dari alamat paling kiri di `X-Forwarded-For`. Alamat itu bisa diisi sembarang oleh yang memanggil API langsung, jadi jangan dipakai untuk memberi akses.
- Program gratis memerlukan hak `keringanan` dan alasan (masuk audit log). Email siswa hanya diubah Admin/SA (keputusan pemilik).
- Header keamanan ada di `apps/*/vercel.json`, kecuali `/api` yang mengatur sendiri. Skrip, font, atau gambar dari situs lain harus ditambahkan di sana dulu.
- Workflow Database: secret hanya diberikan ke langkah yang memakainya, action dikunci ke commit tertentu, dan log tidak memuat password maupun alamat database.

## Performa login, tagihan bulanan, dan bukti bayar (tanpa migrasi)
- `BCRYPT_COST` bawaan 10 (sebelumnya 12), karena satu login di server 0,1 CPU memakan sekitar 4 detik. Hash lama diganti saat pemiliknya berhasil masuk, jadi login pertama tiap akun sesudah perubahan ini masih lambat. Bila `BCRYPT_COST` diisi di Render, nilai itu yang dipakai.
- Tagihan bulanan massal (`createCourseFeeBulanan`) memakai jumlah perintah database yang tetap berapa pun siswanya. Aturan diskon, keterangan, dan jatuh tempo ada di `isiCourseFee`, dipakai juga oleh tagihan satuan. Placement Test dilewati, sesuai aturan bahwa level itu tidak ditagih.
- Foto bukti di atas 300 KB dikecilkan di browser (`prepareBukti`). Yang dibatasi sisi pendeknya, supaya tangkapan layar HP yang tinggi tetap terbaca. PDF dan batas 2 MB di server tidak berubah.

## Menu, persetujuan, dan Beranda (2026-12-25, tanpa migrasi)
- Pemilik memilih paket A (fondasi) dan B (Beranda) dari usulan UI/UX. Pola ini juga dipakai modul baru.
- Menu dikelompokkan Ringkasan, Harian, Akademik, Keuangan, Data, Sistem (`menu.ts`). Untuk peran dengan lebih dari 12 menu, hanya Ringkasan, Harian, dan kelompok halaman yang dibuka yang terbuka; pilihan pengguna disimpan di perangkatnya.
- Semua persetujuan ada di `/approval?jenis=`. Jenisnya didaftarkan di `persetujuan.ts`, isinya di `pages/Persetujuan.tsx`, dan jumlahnya dari `/dashboard/antrean`. Halaman modul hanya menampilkan `AdaPersetujuan`. Angka persetujuan hanya ada di menu Persetujuan, supaya tidak dihitung dua kali. Pendaftaran dan pembayaran siswa tetap satu per satu.
- Alamat lama `/perubahan-siswa`, `/blast-tagihan`, dan `/pengaturan-alert` dialihkan ke tab penggantinya.
- Daftar: satu tombol utama per halaman, sisanya di `MenuLain`. Jumlah baris dan urutannya: lihat "Tabel yang seragam".
- Status data memakai Aktif/Nonaktif (`STATUS_DATA`); Menunggu/Disetujui/Ditolak hanya untuk pengajuan.
- Batas angka laporan disimpan di `settings` (`modules/alert/angka.ts`) dan diatur bersama alert. Batas kelas sepi harus lebih kecil daripada kelas hampir penuh.
- Beranda "Hari ini" berurutan sama untuk semua peran: yang perlu dikerjakan (antrean, alert, dan yang menonjol di Laporan Principal dalam satu daftar), kelas hari ini, lalu angka penting. Grafik dan tabel panjang ada di tab `?tab=siswa`, `keuangan`, dan `laporan`. Principal kini juga mulai dari Hari ini.

## Pengeluaran, tutup buku, dan koreksi (2026-12-25, migrasi 027)
- Pilihan Claude yang menunggu tinjauan pemilik: batas pengeluaran besar Rp 1.000.000 (diatur di Pengaturan, "mulai dari"), pengeluaran disetujui sebelum dibayar, satu laci kas untuk seluruh Front Office, dan gaji dicatat satu angka per bulan.
- Pengeluaran: diajukan, disetujui satu kali, lalu dibayar satu kali paling banyak sebesar yang disetujui. Yang sudah diajukan tidak bisa diubah, supaya yang disetujui sama dengan yang dibaca. Penyetuju menurut `objekPengeluaran`: biasa, besar, atau gaji.
- Gaji di sini satu angka per bulan tanpa nama dan lampiran, dan hanya datang dari Payroll. Rincian per orang tidak terbuka untuk Admin.
- Pembelian buku hanya datang dari menu Buku; lihat "Stock opname dan pembelian buku".
- `tanggal` adalah kapan uang dibayar, `tanggal_buku` adalah hari buku yang memuatnya. Trigger `isi_tanggal_buku` mendorong uang yang dicatat setelah harinya ditutup ke hari terbuka berikutnya, jadi tidak ada jalur yang bisa mengubah hari tertutup. Laporan uang dan tutup buku memakai `tanggal_buku`; kwitansi memakai `tanggal`.
- `kas_kunci` satu baris. Mencatat uang menguncinya FOR SHARE, menutup dan membuka buku FOR UPDATE. Urutan kunci: tagihan atau pengeluaran dulu, lalu `kas_kunci`.
- Tutup buku menghitung uang fisik dulu. Front Office tidak menerima angka sistem sebelum menutup, termasuk di Beranda, dan sesudah hari itu hanya melihat selisih serta statusnya. Hari yang terlewat ikut ditutup sekaligus.
- Yang memeriksa selisih dan membuka lagi hari terakhir bukan yang menutupnya, kecuali Admin dan SA. Hari yang sudah punya koreksi atau bukan yang terakhir tidak bisa dibuka.
- Baris pembayaran tidak pernah diubah atau dihapus. Salah catat: baris pembalik (`membalik`, jumlah negatif) lalu baris pengganti pada tanggal aslinya. Uang kembali: baris negatif hari ini. Untuk hari yang sudah ditutup, `hitung_tutup = false` dan `tutup_id` menunjuk tutup buku yang dijelaskannya; angka tutup bukunya tetap.
- Query pembayaran yang menghitung banyaknya kwitansi harus menyaring `jumlah > 0`; penjumlahan uang tidak perlu disaring.
- Alasan koreksi tidak dikirim ke siswa.

## Harga 2026-2027 dan Coding gratis (2026-12-26, migrasi 029)
- Sumber level, tarif, dan buku adalah dokumen "Classifying Standard 2026-2027" dari pemilik; isinya ada di `scripts/standar-2026.ts`. Tugas Database "Isi harga 2026-2027" mengisinya sekali saja; "Coba isi" hanya melaporkan perubahannya.
- Level lama yang ada padanannya diganti namanya, bukan dihapus, supaya id level, jadwal, absensi, nilai, dan tagihan siswa tetap tersambung. Padanan level Inggris (Beginner menjadi Kinder, dan seterusnya) adalah pilihan Claude.
- Tarif biaya kursus disimpan per bulan menurut lamanya, seperti di dokumen (keputusan pemilik, migrasi 030): `bulanan`, `paket23` (2-3 bulan), dan `paket4plus` (lebih dari 3 bulan). Total paket 2 sampai 6 bulan dihitung `findTarif`: harga per bulan dikali jumlah bulannya. Ini menggantikan tarif total per paket.
- Biaya ujian dan try out per level disimpan sebagai tarif jenis `ujian`, dan mengisi biaya saat ujian baru dibuat. Coding kini memakai try out.
- Keputusan pemilik: biaya registrasi 95.000 untuk semua level, English for Special Purpose tanpa biaya ujian, dan buku dimasukkan per judul dengan harga kosong, karena dokumen hanya memberi satu harga per level. Penerbit dan stok juga tidak ada di dokumen. Judul buku Bimbel dan Coding tidak ditulis di dokumen, jadi diisi satu paket contoh per level (Paket Buku Kelas 1, dan seterusnya).
- Buku tanpa harga jual tampil sebagai "Belum diisi" di menu Buku dan disebut di rincian biaya, tetapi tidak bisa dipilih, dijual, atau ditagihkan, dan tidak masuk alert stok. Harga yang sudah ada tidak bisa dikosongkan lagi.
- Keputusan pemilik: Coding Level 1 gratis 5 pertemuan bagi siswa level yang di dokumen bertanda "free Coding Lv 1", bukunya tetap berbayar. `levels.dapat_coding` menandai level pemberinya, `levels.pertemuan_gratis` jumlahnya, dan `enrollment.pertemuan_gratis` jatah siswanya.
- Pilihan Claude: hanya pertemuan yang dihadiri yang mengurangi jatah, satu siswa mendapatkannya sekali, dan biaya kursus baru ditagih setelah staf memilih "Lanjut berbayar" (`berbayar_sejak`) atau levelnya berganti. Tidak ada tagihan yang muncul sendiri.
- Kelas privat per 8 pertemuan: lihat bagian "Kelas privat". Belum ada: satu siswa di dua level dalam program yang sama.

## Payroll, slip gaji, dan petugas ujian (2026-12-26, migrasi 028)
- Disetujui pemilik sesuai dokumen usulan. Semua nominal diisi HR & Keuangan di portal; tidak ada tarif bawaan di kode. THR ada di bagian berikutnya; pajak otomatis menyusul.
- Akses: matriks `payroll` untuk SA, HRKeuangan, dan Principal (baca). Admin sengaja tidak punya, dan hanya melihat total di Pengeluaran. Slip sendiri lewat `/payroll/saya`, tanpa matriks, selalu disaring dengan akun yang masuk.
- Data gaji menempel pada akun (`payroll_pegawai.user_id`), karena pegawai non-guru hanya ada di sana. `payroll_tarif` memakai bulan mulai; tarif untuk bulan yang sudah diajukan tidak bisa diubah.
- Honor = pertemuan yang absensinya terisi, tidak libur, dan tidak ditiadakan. `absensi.guru_id` dan `menit` disimpan saat absensi pertama dicatat, jadi jadwal yang pindah guru atau jam tidak mengubah honor lama. `payroll_jam` berkunci (jadwal, tanggal): satu pertemuan hanya dibayar sekali. Yang diisi terlambat ikut bulan berikutnya sebagai susulan.
- Payroll dibuka berurutan dan hanya satu yang berjalan, supaya susulan dan cicilan tidak terlewat. Pertemuan sebelum payroll pertama dianggap sudah dibayar di luar portal.
- Saat mengajukan, hitungan diulang dan dibandingkan dengan angka yang dilihat HR. Bila berbeda, pengajuan ditolak dan angka barunya ditampilkan.
- Principal menyetujui semua kecuali slipnya sendiri (`payroll_slip.oleh_sa`). Setelah semuanya disetujui, totalnya masuk Pengeluaran sebagai `approved` tanpa persetujuan kedua. Total = diterima pegawai + pajak + iuran BPJS kedua pihak; cicilan kasbon tetap di ECC.
- Slip terbit tidak bisa diubah, juga dijaga trigger `jaga_slip_terbit`. Kesalahan menjadi baris koreksi bulan berikutnya.
- Kunci slip: `users.slip_dibuka_at` NULL berarti terkunci. Dikosongkan setiap password diatur lewat Admin/SA atau tautan reset. HR & Keuangan membukanya setelah memastikan orangnya, dan tidak bisa selama password sementaranya belum diganti.
- Riwayat ber-entity `payroll` tidak memuat nominal dan hanya terbaca Principal dan SA.
- Potongan paling banyak 50% (PP 36/2021). PPh diisi manual karena status pajak pengajar perlu jawaban konsultan. Persen BPJS ada di pengaturan Payroll.
- Petugas ujian ditunjuk Koordinator Program, Admin, atau SA. Insentif: naskah yang ditandai selesai, siswa yang nilainya terisi, dan kehadiran pengawas yang ditandai. Mengawas kelas sendiri pada jamnya hanya dibayar honor. Penguji kelas sendiri diperbolehkan dengan tanda. Nominal tidak pernah dikirim ke menu Ujian, dan naskah soal tidak disimpan di portal.

## THR dan slip THR (2026-12-26, migrasi 033)
Dasarnya Permenaker 6/2016, yang tetap dipakai selama tidak bertentangan dengan UU 27/2026 sampai peraturan pelaksana barunya terbit (paling lambat 28 Oktober 2027). Periksa lagi setiap tahun sebelum THR disiapkan.
- Aturan: masa kerja 12 bulan atau lebih = satu bulan upah; 1 sampai 11 bulan = masa kerja / 12 x satu bulan upah; belum sebulan = tidak ada. Masa kerja dihitung dalam bulan penuh sampai tanggal hari raya. Dibayar paling lambat 7 hari sebelumnya.
- Upah sebulan = gaji pokok + tunjangan tetap yang berlaku pada hari raya. Tanpa gaji pokok = rata-rata honor, insentif, dan tunjangan tetap di paling banyak 12 payroll terakhir yang disetujui, sejak bulan ia bekerja. Bonus, tambahan, dan koreksi yang ditulis HR tidak ikut.
- PILIHAN CLAUDE, menunggu tinjauan pemilik: semua orang ikut THR yang sama (biasanya Idul Fitri) dan yang memilih hari raya sendiri dikeluarkan HR; guru bergaji pokok yang juga berhonor hanya dihitung dari gaji pokok dan tunjangan tetap (bertanda bagi pemeriksa); kasbon dan BPJS tidak dipotong dari THR; pajak diisi manual.
- Agama pegawai sengaja tidak disimpan. HR & Keuangan cukup memilih Tidak ikut dengan alasan.
- `thr_slip.ikut_manual` dan `upah_manual` menggantikan hitungan portal, wajib beralasan, bertahan saat dihitung ulang, dan terlihat Principal serta SA. Alasannya tidak dikirim ke pegawai. Upah manual dipakai untuk guru yang riwayat upahnya sebagian ada sebelum Payroll dipakai.
- Satu orang menerima THR sekali setahun: yang sudah menerima dalam jarak kurang dari 300 hari otomatis tidak ikut. Dua Lebaran dalam satu tahun kalender (2030) tetap dibayar dua-duanya. Hanya satu THR yang boleh berjalan.
- Persetujuan, hak akses, kunci slip, dan riwayat sama dengan payroll. Totalnya masuk Pengeluaran dengan jenis `thr`, yang diperlakukan sama dengan `gaji` (`dariPayroll` di packages/shared).
- Slip terbit dijaga trigger `jaga_thr_terbit`. Kekurangan THR ditambahkan sebagai Tunjangan di payroll berikutnya.

## Kolom sekolah yang bisa dicari (2026-12-26, migrasi 031)
- Disetujui pemilik: kelas dipilih dulu, sekolah dicari dengan mengetik, ada "Sekolah lain", dan staf merapikan nama belakangan. Kelas dan sekolah memakai satu komponen (`IsianSekolah`) di formulir portal, web, data siswa, dan profil siswa.
- Siswa dan pendaftaran tetap menyimpan nama sekolah sebagai teks, bukan id. Nama yang sama menurut `sekolah_kunci` disimpan dengan ejaan daftar. Mengubah atau menggabungkan sekolah menulis ulang nama itu di siswa, pendaftaran, dan pengajuan yang menunggu. `sekolah_kunci` (SQL) dan `kunciSekolah` (shared) harus selalu sama.
- Kelas berupa pilihan tetap (`KELAS_SEKOLAH`); API tetap menerima teks supaya tulisan lama tidak menghalangi perubahan data lain.
- Pilihan Claude: menu Sekolah dikelola SA, Admin, Front Office, dan Staff tanpa persetujuan; Principal hanya melihat. Koordinator Program tidak, karena penggabungan mengubah siswa semua program. Jumlah siswa per sekolah hanya untuk peran yang menerima rekap siswa.
- Isian kecamatan dihapus dari semua halaman dan API (keputusan pemilik). Kolom databasenya dibiarkan supaya data lama tidak hilang.

## Tampilan per halaman, paket C (2026-12-26, tanpa migrasi)
- Rincian siswa memakai tab. Kehadiran dan nilai datang dari `/akademik/siswa/:id/belajar`; tiap bagian mengikuti hak modul absensi dan nilai, jadi yang tidak berhak menerima `null`.
- Riwayat perubahan ditampilkan sebagai kalimat (`packages/shared/src/riwayat.ts`). Aksi audit baru sebaiknya menambah kalimatnya di sana, dan jenis data baru menambah namanya di `modules/audit/objek.ts`. Yang belum ditambahkan tetap terbaca.
- Isian tanggal di dalam `Field` otomatis memakai `InputTanggal`, yang menampilkan "25 Des 2026" apa pun bahasa browsernya. Urutan browser hanya terlihat saat mengetik.
- Tabel kecil yang harus tetap satu baris per isi di HP memakai kelas `ringkas`.
- Formulir pendaftaran di web tiga langkah (di portal kini satu halaman penuh, lihat bagian terakhir). Isian opsional ada di langkah terakhir, sesudah pembayaran. Isian baru yang bukan di langkah pertama harus didaftarkan di `STEP_OF` supaya pesan kesalahannya membuka langkah yang benar.
- Web siswa: "Beranda" kini bernama Home. Kalender di HP membuka hari terdekat yang ada kelasnya.

## Perbaikan kecil keamanan (2026-12-26, tanpa migrasi)
- Data pribadi dan bukti bayar pendaftar yang ditolak atau dibatalkan dihapus setelah `SIMPAN_PENDAFTAR_HARI` (`modules/siswa/retensi.ts`, saat API menyala dan tiap jam). Barisnya tetap ada tanpa nama, kontak, dan bukti, supaya jumlah di laporan tidak berubah. Email kosong berarti sudah dihapus.
- Nama akun siswa hanya berubah lewat pengajuan ubah data.
- Permintaan yang rusak (alamat, encoding, karakter kosong, angka terlalu besar) dijawab 4xx, bukan 500.
- Login yang gagal selalu memeriksa password dua kali, supaya lama jawabannya sama untuk semua email.

## Kelas privat (2026-12-26, migrasi 034)
- Keputusan pemilik: satu kelas privat berisi 1-2 siswa, dan pertemuan yang tidak dihadiri tidak hangus tetapi dijadwal ulang. Harga dari dokumen resmi: registrasi seperti biasa dan Rp 1.200.000 per 8 pertemuan, dibayar di muka, untuk Bahasa Inggris dan Bimbel. Dokumen tidak menyebut Coding, jadi tarifnya tidak diisi.
- `enrollment.privat` menandai siswanya, `jadwal.privat` menandai jadwalnya; keduanya hanya boleh berpasangan. Satu program bagi satu siswa berarti kelas biasa atau privat, tidak keduanya. Siswa privat hanya masuk daftar hadir jadwal yang dipilihkan untuknya.
- Sisa pertemuan tidak disimpan, melainkan dihitung: jumlah `tagihan.pertemuan` yang tidak batal dikurangi absensi `hadir` di jadwal privat program itu. Jadi koreksi absensi atau pembatalan tagihan langsung mengubah sisanya.
- Pertemuan pengganti adalah satu baris `jadwal` untuk satu tanggal (`pengganti_jadwal`, `pengganti_tanggal`), supaya bentrok guru dan ruang, absensi, kalender, dan honor memakai aturan yang sudah ada. Baris ini tidak tampil di menu Jadwal.
- Pilihan Claude, bisa dikoreksi pemilik: setiap siswa membayar paket penuh walau berdua; pengingat dan tombol beli muncul saat sisanya 2 atau kurang; paket berikutnya baru bisa ditagihkan setelah yang sebelumnya lunas; paket yang belum lunas tetap dihitung di sisa pertemuan; tidak ada diskon manual; pendapatannya diakui di bulan penagihan; pertemuan privat tanpa siswa yang hadir tidak dibayar honornya, karena penggantinya yang dibayar.
## Stock opname dan pembelian buku (2026-12-26, migrasi 032)
- Keduanya tab di menu Buku. Stok buku yang sudah disetujui hanya berubah lewat penjualan (tagihan), buku datang, dan stock opname; isian Stok hanya ada saat buku dibuat. Pengajuan stok lama yang masih menunggu tetap bisa diputuskan.
- Stock opname dihitung per program, satu yang berjalan per program. Setiap judul tersimpan sendiri bersama stok di aplikasi pada saat itu (`stok_sistem`), dan yang diterapkan saat disetujui adalah selisihnya, jadi penjualan sebelum atau sesudah menghitung tidak menjadi selisih palsu. Judul yang tidak dihitung tidak berubah. Stok di aplikasi baru tampil setelah hitungannya diisi.
- Setiap selisih wajib beralasan. Semua cocok berarti langsung selesai tanpa persetujuan. Persetujuan (`APPROVAL_RULES.stok_opname`) mengikuti aturan stok yang lama: Koordinator Program boleh menyetujui hitungannya sendiri. Dikembalikan berarti kembali ke tahap menghitung.
- Pembelian: uang, nomor, persetujuan, nota, dan pembayarannya adalah satu baris `pengeluaran` berjenis buku; `pembelian_buku` hanya memuat judul, jumlah, dan harganya. Jadi disetujui satu kali dan total bulanan tidak dobel. Jenis buku tidak bisa lagi diajukan langsung dari Pengeluaran.
- Status pembelian dihitung dari status pengeluaran dan jumlah yang datang, tidak disimpan. Buku boleh datang sebelum dibayar dan boleh sebagian, tetapi tidak sebelum disetujui dan tidak melebihi pesanan. Pembelian yang bukunya sudah masuk stok tidak bisa dibatalkan dari Pengeluaran.
- Buku datang memperbarui `buku.harga_beli` dengan harga pembelian itu. Harga jual tidak ikut berubah.
- Catatan buku datang yang salah dibatalkan oleh yang boleh memesan, kecuali judulnya sudah dihitung di stock opname sesudahnya, supaya stok tidak berkurang dua kali.
- Pilihan Claude: Staff mencatat buku datang dan menghitung stok tanpa melihat harga beli; memesan hanya Koordinator Program (programnya), Admin, dan SA; HR & Keuangan dan Principal membaca.

## Perbaikan temuan UAT per role (2026-12-26, tanpa migrasi)
- Formulir Tambah akun tidak lagi memilih peran Staff sejak awal; tombol Simpan baru aktif setelah satu peran dipilih.
- Daftar buku membawa `level_nama`, supaya peran tanpa akses menu Level (HR & Keuangan) tetap membaca levelnya. Buku nonaktif diurutkan paling bawah.
- `useLookups` tidak meminta level dan ruang bila perannya tidak boleh membacanya.
- Kalender bisa dibaca semua peran staf, termasuk kelas dan ujian (keputusan pemilik, 2026-12-26). HR & Keuangan, yang tidak punya menu Jadwal dan Ujian, melihat kelas dan ujian semua program hanya untuk dibaca (`scopesKalender`), tanpa alasan guru berhalangan dan tanpa data siswa. Cakupan peran lain tidak berubah: koordinator program atau levelnya, guru kelasnya sendiri.
- Daftar Ujian: guru tetap melihat ujian semua program (keputusan pemilik, 2026-12-26).

## Performa: daftar besar, kabar langsung, dan pemecahan halaman (2026-12-26, migrasi 035)
- Sisa tagihan punya dua bentuk SQL di `keuangan/service.ts`. `TAGIHAN_SQL` menjumlahkan semua pembayaran sekali, untuk laporan yang membaca banyak baris. `TAGIHAN_SEDIKIT_SQL` menjumlahkan per tagihan, untuk satu tagihan, satu siswa, atau satu halaman. Isinya harus selalu sama; perubahan aturan ditulis di `tagihanSql`.
- Daftar tagihan dan kwitansi mencari id untuk satu halaman lebih dulu, baru membaca rinciannya untuk id itu saja.
- `pertemuanAntara` menghitung peserta per level sekali, bukan per pertemuan. Aturan pesertanya harus sama dengan `pesertaJadwal` di `siswa/jadwal.ts`.
- Kabar langsung untuk siswa hanya dikirim ke siswa yang datanya berubah. Daftarnya di `core/penerima.ts`. Ini hanya mengurangi pemuatan ulang, bukan hak akses. Rute yang belum didaftarkan di sana tetap dikabarkan ke semua siswa, jadi rute baru tidak pernah terlewat, hanya kurang hemat.
- Perubahan untuk banyak siswa sekaligus (tagihan bulanan, API baru dinyalakan) membawa tanda `luas`; browser menunggu waktu acak sampai 5 detik sebelum memuat ulang. Akun yang hanya Guru tidak dikabari soal keuangan, pengeluaran, dan tutup buku.
- Kode tiap halaman diunduh saat dibuka lewat `halaman()` di `packages/ui`, dan halaman lain disiapkan saat browser menganggur. Bila berkasnya sudah diganti rilis baru, tab memuat ulang sendiri satu kali. Halaman baru didaftarkan di `App.tsx` dengan cara yang sama, dan komponen lain tidak mengimpor dari berkas halaman hanya untuk satu fungsi kecil, karena seluruh halamannya ikut terunduh.
- Uji ulang 2026-12-27: database ada di server lain, jadi yang menentukan lama proses massal adalah banyaknya perintah, bukan beratnya. Pesan ke banyak siswa (`dispatchPesan`), raport satu level (`buildSnapshots`), peserta ujian (`createUjianTagihanMassal`), dan slip payroll (`hitungPayroll`) menulis semua barisnya dengan satu perintah. Proses baru untuk banyak siswa atau pegawai mengikuti pola ini, bukan satu perintah per orang.
- `pertemuanAntara` dipakai lonceng di setiap halaman, jadi query itu yang paling sering membebani database. Ukur lagi bila diubah. Untuk mencari absensi yang belum diisi di semua kelas, pakai `belumTerisi`.
- Koneksi database paling banyak 10 per server (sebelumnya 5).

## Perbaikan dari tes negatif (2026-12-26, tanpa migrasi)
- Bukti pendaftaran disimpan dengan syarat statusnya masih menunggu atau perlu revisi, dalam satu UPDATE (`simpanBukti`), jadi pendaftaran yang sudah diputuskan tidak bisa terbuka lagi.
- Menyimpan absensi dan mengubah pertemuan (guru pengganti, ditiadakan, jadwal ulang) memakai kunci yang sama per pertemuan (`kunciPertemuan`). Kode baru yang mengubah `pertemuan` atau `absensi` harus memakainya juga.
- Pilihan Claude: hasil ujian baru bisa diisi mulai tanggal ujiannya, dan bulan tagihan paling jauh 12 bulan ke depan.

## Formulir pendaftaran lebih singkat dan pilihan bulan (2026-12-26, tanpa migrasi)
- Keputusan pemilik: kelas dan sekolah wajib di langkah pertama untuk semua program, di portal dan web. Pilihan "Sudah tidak sekolah" bernama "Lainnya" dan tidak meminta nama sekolah. API menolak pendaftaran tanpa keduanya; mengubah data siswa lama tetap boleh.
- Level Bimbel mengikuti kelas (`levelBimbel` di `packages/shared/src/sekolah.ts`), dicocokkan dari nama level: "SMP 8" untuk Kelas 8. TK menjadi Calistung. Kelas 12 dan Lainnya masih memilih. Kuliah tidak punya level Bimbel. Level Bimbel baru harus mengikuti pola nama ini.
- Dihapus dari formulir: jenis kelamin, bukti pembayaran, dan ringkasan. Bukti diunggah di halaman setelah kirim (web) atau rincian pendaftaran (portal). Level pertama Coding langsung terpilih.
- Jumlah bulan dipilih lewat kotak nama bulan (`PilihBulan`, aturannya `klikBulan` di `packages/shared/src/bulan.ts`): berurutan, paling banyak 6, bulan pertama sudah terpilih. Dipakai di pendaftaran dan Buat tagihan. Di pendaftaran bulan pertama tetap; di Buat tagihan bisa diganti, dan bulan yang sudah ditagih atau cuti tidak bisa dipilih.
- `/public/biaya`: `opsi` hanya berisi pilihan jumlah bulan. Harga kelas privat ada di `privat`. Sebelumnya privat ikut di `opsi` dengan bulan 0, dan halaman lama menampilkannya sebagai "Paket 0 bulan".

## Aksesibilitas dan konsistensi tampilan (2026-12-26, tanpa migrasi)
- `UiProvider` menjaga Tab di dalam `[role=dialog]` paling akhir di dokumen, jadi panel dan popup baru ikut terjaga tanpa kode tambahan. `Drawer` memindahkan fokus ke panel, mengambil namanya dari `h2`/`h3` pertama, dan mengembalikan fokus ke tombol pembukanya.
- Garis isian memakai `--line-input` (minimal 3:1), garis kartu dan tabel tetap `--line`. Isian baru jangan memakai `--line`.
- Tab memakai garis bawah di kedua aplikasi; kotak biru penuh hanya untuk tombol utama. Di layar sempit tab digulir ke samping, kecuali yang membawa angka menunggu (kelas `semua`).
- Judul tab browser diawali nama halaman. Halaman baru di web ditambahkan ke `JUDUL` di `App.tsx`; portal mengikuti `titleFor`.
- Kata lain untuk pencarian ditulis di `kata` (`menu.ts`) dan di daftar `SISWA` (`CariWeb.tsx`). Nama siswa yang mirip hanya ditawarkan bila tidak ada yang cocok, dengan batas data yang sama.
- Kolom uang di tabel portal rata kanan otomatis: `labelCells` (`Layout.tsx`) menandai kolom yang semua isinya diawali "Rp" dengan `data-uang`. Tabel baru tidak perlu kelas tambahan.
- Kartu tabel di HP dibuka lewat tombol sungguhan yang ditambahkan `labelCells` di sel terakhir (`sel-lipat`); status bukanya di `tr[data-buka]`. Seluruh kartu tetap bisa diketuk.
- Tiap halaman web dan halaman masuk punya satu `h1`; bagian di dalamnya memakai `h2.sub`. Tombol Keluar siswa di HP ada di halaman Lainnya.

## Private menjadi level, dan tambahan formulir pendaftaran (2026-12-26, migrasi 036)
- Keputusan pemilik: privat dipilih sebagai level, untuk sekarang hanya di Bahasa Inggris; pilihan kelas biasa atau privat dihapus. Bimbel tidak bisa didaftarkan privat. Membuka privat di program lain cukup dengan satu baris `levels` ber-`privat` dan tarif `privat8`-nya.
- `levels.privat` adalah sumbernya. Trigger `ikut_level_privat` mengisi `enrollment.privat` dan `jadwal.privat` dari level, jadi kode yang membaca kedua tanda itu (absensi, kalender, sisa pertemuan, honor) tidak berubah. Kode baru tidak mengisi tanda itu sendiri.
- Siswa privat di level biasa dari sebelum migrasi ini tetap berjalan sampai levelnya diganti atau dikembalikan ke kelas biasa. Jadwal privat baru di level biasa ditolak.
- Mengganti level ke Private menagihkan paket pertama bila tidak ada sisa paket. Buku, nilai, dan ujian mengikuti level, jadi level Private belum punya buku; level belajar siswanya dicatat staf di luar level.
- Alamat wajib saat mendaftar, minimal `ALAMAT_MIN` karakter. Mengubah data siswa lama tanpa alamat tetap boleh. No. HP siswa hanya diminta dari pendaftar dewasa, karena mereka tidak mengisi data wali.
- Keterangan "(umumnya ...)" di nama level dihapus. Tahu dari mana dan tujuan kursus ada di bagian Survey, tidak wajib.
- Pertemuan Coding gratis disebut di bawah level yang mendapatkannya dan sebagai baris Rp 0 di rincian biaya. Jumlah dan levelnya dibaca dari `levels.pertemuan_gratis`, bukan ditulis di formulir.

## Diskon di tagihan lunas (2026-12-27)
- Keputusan pemilik: tagihan yang lunas karena dibayar terkunci, diskonnya tidak bisa ditambah, dikurangi, atau dihapus. Dibayar sebagian tetap boleh, paling banyak sebesar sisanya. Tagihan Rp 0 karena digratiskan tetap bisa diubah.
- Berhak diskon setelah lunas: Koreksi "uang kembali" dulu, lalu diskon sebesar uang yang dikembalikan. Aturannya ada di `aturDiskon`, dipakai tagihan dan biaya peserta ujian.

## Perbaikan uji aksi per status (2026-12-27, tanpa migrasi)
- Tagihan yang punya kabar bayar berstatus menunggu tidak bisa dibayar, didiskon, diubah, atau dibatalkan (`tolakBilaAdaKabar`). Jalan baru yang mengubah tagihan harus memanggilnya juga setelah mengunci tagihannya.
- Menaikkan nominal tagihan Rp 0 ditolak dengan field `jadi_ditagih`; portal bertanya lalu mengirim lagi. Pola yang sama (`kirimDenganPeringatan`) dipakai untuk `tetap` di guru pengganti dan hasil ujian.
- Uang tunai yang keluar dari laci tidak boleh melebihi saldo catatan (`cekLaci`): sisa tutup buku terakhir ditambah gerakan sesudahnya. Belum berlaku sebelum tutup buku pertama, karena uang awalnya belum diketahui. Pesannya tidak menyebut saldonya dan tidak menunjuk field, karena formulir Front Office tidak punya pilihan asal uang. Salah catat tidak diperiksa, karena uangnya tidak bergerak.
- Tutup sisa: setelah sebagian uang dikembalikan, sisanya menjadi diskon dengan alasan berawalan `SISA_DITUTUP`, juga untuk paket. Harus ada uang kembali yang masih berlaku.
- Uang kembali yang salah catat hanya bisa dibatalkan, tidak diubah: baris positif pada tanggal yang sama, terhubung lewat `koreksi_id` (bukan `membalik`, yang wajib negatif). Sisa yang terlanjur ditutup dibuka lagi.
- Gaji dan THR dibayar sekaligus. Bila uangnya kembali, sebagian atau seluruhnya, pengeluarannya kembali menunggu dibayar sebesar kekurangannya, dan slip tidak menampilkan tanggal bayar selama tidak ada uang yang keluar.
- Dasar honor yang diubah setelah slip diajukan tidak mengubah slip. Yang mengubah diberi peringatan, tercatat sebagai `honor_berubah`, dan tampil di Periksa dulu payroll bulan berikutnya selama masih berbeda dari slipnya. Baris koreksinya tetap diisi HR & Keuangan.
- Tagihan yang dibuat ulang setelah cuti batal atau selesai memakai diskon tagihan yang digantikannya.
- Ujian: program terkunci setelah ada peserta. Mengubah biaya atau menonaktifkan ujian harus memilih `tagihan: ikut | tetap` bila ada yang belum dibayar; yang sudah dibayar tidak pernah berubah. Mengaktifkan lagi memulihkan tagihan yang dibatalkan karena itu. Peserta yang uangnya masih ada di tagihan tidak bisa dikeluarkan.
- Siswa berhenti atau nonaktif: tagihan biaya kursus bulan sesudah bulan ini yang belum dibayar ditawarkan untuk dibatalkan, sebatas hak keringanan programnya. Tagihan sampai bulan berjalan tetap.
- Pembelian buku yang uangnya kembali penuh ditutup sendiri, dan dibuka lagi bila uang kembalinya dibatalkan. Urutan kunci: `pembelian_buku`, lalu `pengeluaran`.
- Level, jadwal, diskon, gratis, dan program baru hanya bisa diubah selama siswa dan programnya aktif (`siswaHarusAktif`). Menghentikan program siswa nonaktif tetap boleh. Program yang sudah berhenti tidak diubah; siswa yang ikut lagi ditambahkan programnya.
- Tanggal ujian terkunci setelah ada nilai. Bila tanggalnya salah, nilainya dikosongkan dulu.
- Tagihan yang gratis karena diskon penuh menampilkan "Kurangi diskon", bukan "Diskon / beasiswa".

## Akun guru, data guru, dan data gaji (2026-12-27, tanpa migrasi)
- Disetujui pemilik: data guru diisi sekali. Nama dan email akun mengikuti master guru setelah perubahannya disetujui (`syncGuruAccount`), jadi nama tidak bisa diubah dari Profil atau Akun pengguna. Akun yang juga SA, Principal, atau HR & Keuangan hanya ikut berubah bila SA yang menyetujui.
- Setiap akun yang diberi peran Guru lewat Akun pengguna punya data guru (`pastikanDataGuru`). Untuk guru baru, portal mengarahkan ke formulir Guru.
- Tab Data gaji memuat semua akun portal yang aktif; yang belum diisi bertanda "Belum diisi". Data gaji tetap terpisah dari master guru karena Admin dan Staff tidak boleh melihat gaji.
- Akun nonaktif dengan tanggal berhenti kosong masuk antrean HR & Keuangan (`berhenti_kosong`). Tanggalnya tidak diisi sendiri, karena hari kerja terakhir bisa berbeda dari hari akunnya dinonaktifkan.

## Batas pendaftaran online dan jejak perubahan rekening (2026-12-27, tanpa migrasi)
- Pendaftaran dari web umum dibatasi bersama untuk semua pengunjung (`MAKS_DAFTAR_ONLINE`: 40 per jam, 150 per hari), selain batas per alamat IP. Pendaftaran dari portal tidak dihitung dan tidak dibatasi.
- Email dan nama akun Guru yang juga Admin hanya ikut berubah bila Admin atau SA yang menyetujui.
- Periksa dulu di payroll dan THR menyebut orang yang rekeningnya berbeda dari slip terbit terakhirnya. Riwayat data gaji mencatat nama kolom yang berubah, tanpa isinya; riwayat pengaturan mencatat info pembayaran lama dan baru.
- Jawaban API berisi data pribadi, gaji, dan bukti bayar memakai `Cache-Control: no-store`.

## Tabel yang seragam (2026-12-27, tanpa migrasi)
- Semua tabel dan daftar 8 baris per halaman (`BARIS`), di laptop dan HP. Daftar dari server memakai `usePaged`; yang datanya sudah dimuat seluruhnya memakai `Potong` (`paging.tsx`). Pengecualian: lembar isian satu kelas (absensi, hitung stok) dan tabel di laporan yang dicetak, yang tetap lengkap di kertas.
- Urutan, ditetapkan di API: catatan kejadian terbaru di atas; antrean yang menunggu (saringan status menunggu) paling lama di atas; ujian yang akan datang mulai dari yang terdekat; jadwal menurut hari dan jam; siswa, guru, akun, dan sekolah menurut nama; buku dan tarif menurut level.
- Tagihan: terbaru di atas, kecuali saat dipakai menagih atau membayar (saringan Belum lunas dan Terlambat, tagihan satu siswa, akun siswa): yang belum lunas di atas, mulai dari jatuh tempo paling lama.
- Judul kolom tetap terlihat saat digulir di semua tabel. Tabel yang lebih lebar dari tempatnya digeser di wadahnya sendiri (`data-geser`), dan judulnya diturunkan oleh `judulKolom.ts` karena sticky tidak bekerja di wadah seperti itu.

## Pendaftaran di portal langsung jadi, tanpa persetujuan data (2027-01-02, tanpa migrasi)
- Keputusan pemilik: pendaftaran yang diinput di portal tidak memerlukan persetujuan, formulirnya satu halaman penuh yang dikelompokkan, dan persetujuan data dihapus dari portal dan web. Ini menggantikan aturan lama tentang `setuju`, persetujuan lisan, dan larangan Front Office atau Staff menyetujui buatannya sendiri. Pendaftaran dari web tetap disetujui satu per satu; pendaftaran lama buatan staf yang masih menunggu tetap diputuskan orang lain.
- `POST /registrasi` membuat pendaftaran dan siswanya dalam satu transaksi (`insertRegistrasi` dengan `lanjut`, lalu `terima`). Persetujuan pendaftaran web memanggil `terima` yang sama, jadi aturan jadwal, buku, diskon, dan pembayarannya tidak bisa berbeda.
- Halaman: `/registrasi/baru` (`DaftarBaru`), di luar `Layout`. Isian data pendaftar tetap dari `RegistrasiForm` yang sama dengan web; isian keputusan staf (`IsianStaf`) hanya ada di portal dan berbagi komponen dengan `ApprovePanel` (`KeputusanDaftar.tsx`). Cara bayar dan buku hanya diisi sekali.
- Pilihan Claude: Staff tidak mencatat uang, jadi tagihannya terbuka sampai Front Office mencatat pembayarannya. Front Office tetap wajib mengisi minimal biaya registrasi bila tidak ada bukti. Pembebasan biaya dan buku gratis tetap hanya Admin dan SA (Koordinator Program tidak menginput pendaftaran).
- Keputusan pemilik: Front Office juga boleh memberi diskon biaya kursus saat mendaftarkan atau menyetujui pendaftaran (`diskon_daftar`), dengan alasan. Haknya hanya di pendaftaran; diskon tagihan dan mengubah diskon siswa tetap memakai `keringanan`.
- Izin info promo dipertahankan karena pesan promosi disaring menurut izin itu. Kolom `registrasi.setuju_at`, `setuju_cara`, `setuju_nama`, dan `setuju_petugas` tidak diisi dan tidak ditampilkan lagi; catatan lamanya tidak dihapus.

## Tambah program langsung ditagih, dan urutan formulir staf (2027-01-02, tanpa migrasi)
- Keputusan pemilik: menambah program di data siswa menampilkan biaya kursus dan buku di halaman yang sama, dan tagihannya langsung dibuat. `POST /siswa/:id/enrollments` kini menyimpan program, jadwal, diskon, tagihan pertama, dan pembayarannya dalam satu transaksi; `GET /siswa/:id/program-baru` memberi rinciannya. Komponen isiannya sama dengan pendaftaran (`KeputusanDaftar`, `RingkasanBiaya`), jadi aturannya sama: biaya registrasi tidak ditagih lagi, pertemuan gratis Coding tetap berlaku, Placement Test belum ditagih, stok habis menolak.
- Pilihan Claude: uang yang diterima boleh langsung dicatat di situ dan boleh dikosongkan. Diskon saat menambah program memakai hak `diskon_daftar`, sama seperti pendaftaran. Buku yang sudah pernah ditagihkan ke siswa itu tidak ditawarkan lagi.
- Keputusan pemilik: di portal, kelompok Akun untuk masuk tepat setelah Data wali. Di web akun tetap di langkah terakhir; isiannya sama.
- Setiap buku di isian staf memakai pilihan Beli, Tidak beli, Gratis. Gratis terkunci untuk peran tanpa hak `keringanan`. Di web tetap centang, karena pendaftar hanya membeli atau tidak.
- Tanggal bertumpuk di HP: browser HP menaruh teks tanggal di `::-webkit-date-and-time-value`, bukan `::-webkit-datetime-edit`, jadi dulu tidak ikut disembunyikan.

## Buku gratis oleh Front Office, dan email siswa otomatis atau sama (2027-01-02, migrasi 037)
- Keputusan pemilik: Front Office boleh menggratiskan buku. Haknya `buku_gratis`, terpisah dari `keringanan`, dan tetap wajib alasan. Berlaku saat mendaftar, menyetujui pendaftaran, menambah program, dan ganti level. Pembebasan biaya registrasi, program gratis, dan diskon tagihan tidak berubah. Staff tetap tidak bisa.
- Keputusan pemilik: email siswa otomatis memakai nomor urut @ecc.id, dan email yang sama boleh dipakai beberapa siswa. Nomor urutnya dibaca sebagai nomor induk (`ecc20270001@ecc.id`), karena sudah unik dan tercetak di data siswa.
- `siswa.email` adalah kontak dan boleh sama; `users.email` adalah email untuk masuk dan tetap unik di semua akun. Bila email pendaftar sudah menjadi akun lain, akun siswa baru memakai email otomatis. Dengan begitu kakak dan adik tidak bisa membuka akun satu sama lain karena password yang kebetulan sama, dan batas salah password per akun tetap berlaku.
- Email untuk masuk tampil setelah pendaftaran disimpan, di biodata siswa, di Data saya, dan di Cek status (perlu kode dan email pendaftarannya).
- Di web email tetap wajib karena dipakai untuk Cek status. Pendaftaran ganda ditolak menurut nama, tanggal lahir, dan emailnya; tanpa email, cukup nama dan tanggal lahir.

## Popup ringkasan uang, dan ringkasan tutup buku (2027-01-02, tanpa migrasi)
- Keputusan pemilik: semua tombol yang terkait pembayaran atau keuangan memakai popup konfirmasi berisi ringkasan tagihan atau uang yang diterima. Di portal lewat `konfirmasiUang` (isi: `RingkasUang` di `packages/ui`); di web lewat `useKonfirmasi`. Tombol uang yang baru wajib memakainya.
- Tagihan bulanan: `generate-bulanan` dengan `cek: true` hanya menghitung, tanpa memakai nomor tagihan.
- Keputusan pemilik: sebelum buku ditutup, popup menampilkan modal, isi laci, pengeluaran, cash, transfer, QRIS, dan selisihnya beserta penjelasannya. Ini mengubah aturan lama bahwa Front Office baru melihat angka sistem setelah menutup; uang tetap dihitung dan diisi dulu.
- Pilihan Claude: penjelasan selisih wajib diisi sebelum buku bisa ditutup (`POST /tutup-buku` menolak tanpa `catatan`). Setiap kali ringkasan dibuka, hitungannya dicatat di riwayat (`tutup_buku_hitung`); yang memeriksa melihat hitungan yang diganti sesudah selisihnya tampil.
- `selisih` ikut dikirim saat menutup. Bila ada uang yang dicatat orang lain sesudah popup terbuka, penutupan ditolak dan ringkasannya dibuka ulang.
