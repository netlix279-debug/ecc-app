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
