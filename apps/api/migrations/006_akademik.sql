CREATE TABLE komponen_nilai (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level_id uuid NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
  nama text NOT NULL,
  bobot numeric(5,2) NOT NULL CHECK (bobot > 0 AND bobot <= 100),
  urutan int NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX komponen_level_nama_uq ON komponen_nilai (level_id, lower(nama));

CREATE TABLE nilai (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  siswa_id uuid NOT NULL REFERENCES siswa(id) ON DELETE CASCADE,
  komponen_id uuid NOT NULL REFERENCES komponen_nilai(id) ON DELETE CASCADE,
  nilai numeric(5,2) NOT NULL CHECK (nilai >= 0 AND nilai <= 100),
  input_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (siswa_id, komponen_id)
);

CREATE TABLE absensi (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jadwal_id uuid NOT NULL REFERENCES jadwal(id) ON DELETE CASCADE,
  siswa_id uuid NOT NULL REFERENCES siswa(id) ON DELETE CASCADE,
  tanggal date NOT NULL,
  status text NOT NULL CHECK (status IN ('hadir','izin','sakit','alpa')),
  catatan text,
  input_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (jadwal_id, siswa_id, tanggal)
);
CREATE INDEX absensi_tanggal_idx ON absensi (tanggal DESC);

CREATE TABLE ujian (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama text NOT NULL,
  jenis text NOT NULL CHECK (jenis IN ('ujian','tryout')),
  program_id smallint NOT NULL REFERENCES programs(id),
  level_id uuid REFERENCES levels(id),
  tanggal date NOT NULL,
  biaya bigint NOT NULL DEFAULT 0 CHECK (biaya >= 0),
  aktif boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ujian_peserta (
  ujian_id uuid NOT NULL REFERENCES ujian(id) ON DELETE CASCADE,
  siswa_id uuid NOT NULL REFERENCES siswa(id) ON DELETE CASCADE,
  nilai numeric(5,2) CHECK (nilai IS NULL OR (nilai >= 0 AND nilai <= 100)),
  catatan text,
  didaftarkan_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ujian_id, siswa_id)
);
