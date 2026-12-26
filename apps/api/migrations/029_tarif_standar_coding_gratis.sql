-- Tarif mengikuti dokumen Classifying Standard: paket 2 sampai 6 bulan (harga total), dan biaya ujian atau try out per level.
ALTER TABLE tarif DROP CONSTRAINT tarif_tipe_check, ADD CONSTRAINT tarif_tipe_check CHECK (tipe IN ('bulanan','paket2','paket3','paket4','paket5','paket6','ujian'));
ALTER TABLE tarif_usulan DROP CONSTRAINT tarif_usulan_tipe_check, ADD CONSTRAINT tarif_usulan_tipe_check CHECK (tipe IN ('bulanan','paket2','paket3','paket4','paket5','paket6','ujian'));
ALTER TABLE registrasi_program DROP CONSTRAINT registrasi_program_tipe_check, ADD CONSTRAINT registrasi_program_tipe_check CHECK (tipe IN ('bulanan','paket2','paket3','paket4','paket5','paket6'));

-- dapat_coding: siswa level ini mendapat pertemuan gratis di level program lain yang pertemuan_gratis-nya lebih dari 0.
ALTER TABLE levels ADD COLUMN dapat_coding boolean NOT NULL DEFAULT false, ADD COLUMN pertemuan_gratis int NOT NULL DEFAULT 0 CHECK (pertemuan_gratis BETWEEN 0 AND 100);

-- Jatah pertemuan gratis siswa. Biaya kursusnya tidak ditagih sampai berbayar_sejak terisi.
ALTER TABLE enrollment ADD COLUMN pertemuan_gratis int CHECK (pertemuan_gratis > 0), ADD COLUMN berbayar_sejak date;

-- Buku boleh terdaftar walau harganya belum diisi. Buku seperti itu belum bisa dipilih, dijual, atau ditagihkan.
ALTER TABLE buku DROP CONSTRAINT buku_harga_disetujui;
