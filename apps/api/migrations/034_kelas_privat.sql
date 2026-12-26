-- Kelas privat: dibayar per paket 8 pertemuan (tarif privat8 = harga satu paket), bukan per bulan.
ALTER TABLE tarif DROP CONSTRAINT tarif_tipe_check, ADD CONSTRAINT tarif_tipe_check CHECK (tipe IN ('bulanan','paket23','paket4plus','privat8','ujian'));
ALTER TABLE tarif_usulan DROP CONSTRAINT tarif_usulan_tipe_check, ADD CONSTRAINT tarif_usulan_tipe_check CHECK (tipe IN ('bulanan','paket2','paket3','paket4','paket5','paket6','paket23','paket4plus','privat8','ujian'));
ALTER TABLE registrasi_program DROP CONSTRAINT registrasi_program_tipe_check, ADD CONSTRAINT registrasi_program_tipe_check CHECK (tipe IN ('bulanan','paket2','paket3','paket4','paket5','paket6','privat8'));

ALTER TABLE enrollment ADD COLUMN privat boolean NOT NULL DEFAULT false;
-- Banyaknya pertemuan yang dibeli di tagihan paket privat. Tagihan ini tidak punya periode bulan.
ALTER TABLE tagihan ADD COLUMN pertemuan int CHECK (pertemuan > 0);

-- pengganti_jadwal dan pengganti_tanggal: baris ini satu pertemuan pengganti (tanggal_mulai = tanggal_selesai) dari pertemuan privat yang dijadwal ulang.
ALTER TABLE jadwal ADD COLUMN privat boolean NOT NULL DEFAULT false,
  ADD COLUMN pengganti_jadwal uuid REFERENCES jadwal(id) ON DELETE CASCADE, ADD COLUMN pengganti_tanggal date,
  ADD CONSTRAINT jadwal_pengganti_check CHECK ((pengganti_jadwal IS NULL) = (pengganti_tanggal IS NULL) AND (pengganti_jadwal IS NULL OR (privat AND tanggal_mulai = tanggal_selesai)));
CREATE UNIQUE INDEX jadwal_pengganti_uq ON jadwal (pengganti_jadwal, pengganti_tanggal) WHERE status = 'approved' AND pengganti_jadwal IS NOT NULL;

-- Harga dari dokumen 2026-2027: 1.200.000 per 8 pertemuan untuk Bahasa Inggris dan Bimbel, semua level. Hanya bila harga dokumen itu sudah diisi; Coding tidak disebut di dokumen.
INSERT INTO tarif (program_id, level_id, tipe, harga)
  SELECT p.id, NULL, 'privat8', 1200000 FROM programs p WHERE p.code IN ('inggris', 'bimbel') AND EXISTS (SELECT 1 FROM settings WHERE key = 'standar_2026_2027');
