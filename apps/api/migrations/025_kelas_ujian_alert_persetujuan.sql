-- Ujian untuk kelas tertentu. Tanpa baris = semua kelas di level ujian itu.
-- RESTRICT supaya jadwal yang dipakai ujian tidak bisa hilang lalu diam-diam membuat ujiannya berlaku untuk semua kelas.
CREATE TABLE ujian_jadwal (
  ujian_id uuid NOT NULL REFERENCES ujian(id) ON DELETE CASCADE,
  jadwal_id uuid NOT NULL REFERENCES jadwal(id) ON DELETE RESTRICT,
  PRIMARY KEY (ujian_id, jadwal_id)
);
CREATE INDEX ujian_jadwal_jadwal_idx ON ujian_jadwal (jadwal_id);

-- Data pendaftaran yang boleh dikosongkan. Pilihannya ada di packages/shared.
ALTER TABLE registrasi ADD COLUMN kelas_sekolah text, ADD COLUMN kecamatan text, ADD COLUMN asal_info text, ADD COLUMN tujuan_kursus text;
ALTER TABLE siswa ADD COLUMN kelas_sekolah text, ADD COLUMN kecamatan text, ADD COLUMN asal_info text, ADD COLUMN tujuan_kursus text;

-- Persetujuan penggunaan data: kapan, lewat apa, siapa yang menyetujui, dan petugas yang membacakan bila lisan.
-- Pendaftaran lama tetap kosong.
ALTER TABLE registrasi
  ADD COLUMN setuju_at timestamptz,
  ADD COLUMN setuju_cara text CHECK (setuju_cara IN ('formulir','lisan')),
  ADD COLUMN setuju_nama text,
  ADD COLUMN setuju_petugas uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN setuju_promosi boolean NOT NULL DEFAULT false;
-- Izin promosi terpisah, dan bisa dicabut kapan saja.
ALTER TABLE siswa ADD COLUMN setuju_promosi boolean NOT NULL DEFAULT false, ADD COLUMN setuju_promosi_at timestamptz;

-- Nilai terakhir tiap bulan. Tabel nilai hanya menyimpan nilai terbaru, jadi tanpa ini rata-ratanya tidak bisa dibandingkan antarwaktu.
CREATE TABLE nilai_bulanan (
  siswa_id uuid NOT NULL REFERENCES siswa(id) ON DELETE CASCADE,
  komponen_id uuid NOT NULL REFERENCES komponen_nilai(id) ON DELETE CASCADE,
  bulan date NOT NULL CHECK (extract(day FROM bulan) = 1),
  nilai numeric(5,2) NOT NULL,
  PRIMARY KEY (siswa_id, komponen_id, bulan)
);
CREATE INDEX nilai_bulanan_bulan_idx ON nilai_bulanan (bulan);
INSERT INTO nilai_bulanan (siswa_id, komponen_id, bulan, nilai)
  SELECT siswa_id, komponen_id, date_trunc('month', updated_at AT TIME ZONE 'Asia/Jakarta')::date, nilai FROM nilai;

-- Aturan alert di Beranda dan lonceng. Jenis, arti batas, dan peran yang bisa menerimanya ada di packages/shared/src/alert.ts.
CREATE TABLE alert_aturan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jenis text NOT NULL,
  aktif boolean NOT NULL DEFAULT true,
  batas int CHECK (batas BETWEEN 1 AND 365),
  batas2 int CHECK (batas2 BETWEEN 1 AND 365),
  peran text[] NOT NULL CHECK (cardinality(peran) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL
);
INSERT INTO alert_aturan (jenis, batas, batas2, peran) VALUES
  ('buku_ujian', 30, NULL, '{KoorProgram,Admin}'),
  ('stok_buku', 5, NULL, '{KoorProgram,Admin,Staff}'),
  ('siswa_absen', 2, 3, '{KoorLevel}'),
  ('ujian_siap', 7, NULL, '{KoorProgram}'),
  ('jadwal_berakhir', 30, NULL, '{KoorProgram,Staff}'),
  ('tanpa_koordinator', NULL, NULL, '{SA,Admin}'),
  ('menunggu_lama', 2, NULL, '{FrontOffice}');
