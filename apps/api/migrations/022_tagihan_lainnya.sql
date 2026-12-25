-- Tagihan lain-lain (keterangan dan nominal diisi staf), di luar biaya kursus, buku, ujian, dan registrasi.
ALTER TABLE tagihan DROP CONSTRAINT tagihan_jenis_check;
ALTER TABLE tagihan ADD CONSTRAINT tagihan_jenis_check CHECK (jenis IN ('course_fee','buku','ujian','registrasi','lainnya'));
