-- Riwayat absensi per siswa: rekap siswa, hitungan pertemuan gratis, dan daftar yang sering tidak masuk.
CREATE INDEX absensi_siswa_idx ON absensi (siswa_id, tanggal DESC);
-- riwayat program seorang siswa; indeks yang ada hanya memuat pendaftaran yang masih aktif
CREATE INDEX enrollment_siswa_idx ON enrollment (siswa_id);
