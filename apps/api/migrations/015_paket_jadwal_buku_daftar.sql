-- Pilihan pembayaran course fee saat daftar (bulanan / paket 4 / paket 6), keputusan per buku, dan jadwal yang diikuti siswa.
ALTER TABLE registrasi_program ADD COLUMN tipe text NOT NULL DEFAULT 'bulanan' CHECK (tipe IN ('bulanan','paket4','paket6'));

-- beli: ditagihkan. tidak: tidak membeli (termasuk buku wajib). gratis: ditagihkan Rp 0, ditetapkan Admin/SA saat persetujuan.
ALTER TABLE registrasi_buku ADD COLUMN pilihan text NOT NULL DEFAULT 'beli' CHECK (pilihan IN ('beli','tidak','gratis'));

CREATE TABLE enrollment_jadwal (
  enrollment_id uuid NOT NULL REFERENCES enrollment(id) ON DELETE CASCADE,
  jadwal_id uuid NOT NULL REFERENCES jadwal(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (enrollment_id, jadwal_id)
);
CREATE INDEX enrollment_jadwal_jadwal_idx ON enrollment_jadwal (jadwal_id);
