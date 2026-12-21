-- Paket 13: penanda buku wajib/opsional, diskon course fee melekat ke enrollment, tagihan registrasi, pilihan buku opsional saat daftar.
ALTER TABLE buku ADD COLUMN wajib boolean NOT NULL DEFAULT false;

ALTER TABLE enrollment
  ADD COLUMN diskon_cf bigint NOT NULL DEFAULT 0 CHECK (diskon_cf >= 0),
  ADD COLUMN diskon_cf_alasan text;

ALTER TABLE tagihan DROP CONSTRAINT tagihan_jenis_check;
ALTER TABLE tagihan ADD CONSTRAINT tagihan_jenis_check CHECK (jenis IN ('course_fee','buku','ujian','registrasi'));

CREATE TABLE registrasi_buku (
  registrasi_id uuid NOT NULL REFERENCES registrasi(id) ON DELETE CASCADE,
  buku_id uuid NOT NULL REFERENCES buku(id) ON DELETE CASCADE,
  PRIMARY KEY (registrasi_id, buku_id)
);
