-- Metode pembayaran tunai/QRIS/transfer di pendaftaran dan konfirmasi siswa, bukti bayar opsional, dan jatuh tempo tidak sebelum tanggal daftar.
ALTER TABLE registrasi ADD COLUMN metode text CHECK (metode IN ('transfer','qris','tunai'));

ALTER TABLE pembayaran_klaim DROP CONSTRAINT pembayaran_klaim_metode_check;
ALTER TABLE pembayaran_klaim ADD CONSTRAINT pembayaran_klaim_metode_check CHECK (metode IN ('transfer','qris','tunai'));
ALTER TABLE pembayaran_klaim ALTER COLUMN bukti_nama DROP NOT NULL, ALTER COLUMN bukti_tipe DROP NOT NULL, ALTER COLUMN bukti_data DROP NOT NULL;
ALTER TABLE pembayaran_klaim ADD CONSTRAINT pembayaran_klaim_bukti_check CHECK ((bukti_data IS NULL) = (bukti_nama IS NULL) AND (bukti_data IS NULL) = (bukti_tipe IS NULL));

-- Tagihan lama yang jatuh temponya sebelum siswa mendaftar: digeser ke 7 hari setelah tanggal daftar (WIB).
WITH d AS (
  SELECT s.id, (COALESCE((SELECT min(r.created_at) FROM registrasi r WHERE r.siswa_id = s.id), s.created_at) AT TIME ZONE 'Asia/Jakarta')::date AS daftar FROM siswa s
)
UPDATE tagihan t SET jatuh_tempo = d.daftar + 7 FROM d WHERE d.id = t.siswa_id AND NOT t.batal AND t.jatuh_tempo < d.daftar;
