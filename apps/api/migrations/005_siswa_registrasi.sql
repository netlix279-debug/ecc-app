CREATE TABLE settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL
);
INSERT INTO settings (key, value) VALUES ('biaya_registrasi', '0'), ('info_pembayaran', '');

CREATE SEQUENCE siswa_no_seq;
CREATE TABLE siswa (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  no_induk text NOT NULL UNIQUE,
  user_id uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  nama text NOT NULL,
  tgl_lahir date NOT NULL,
  jenis_kelamin text CHECK (jenis_kelamin IN ('L','P')),
  alamat text,
  hp text,
  email text NOT NULL,
  sekolah text,
  wali_nama text,
  wali_hp text,
  wali_hubungan text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX siswa_email_uq ON siswa (lower(email));

-- siswa mengambil 1+ program; gratis = diatur Admin (promo "gratis 1 program"), dihitung di modul keuangan (Fase 6)
CREATE TABLE enrollment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  siswa_id uuid NOT NULL REFERENCES siswa(id) ON DELETE CASCADE,
  program_id smallint NOT NULL REFERENCES programs(id),
  level_id uuid NOT NULL REFERENCES levels(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','selesai','berhenti')),
  gratis boolean NOT NULL DEFAULT false,
  catatan text,
  mulai date NOT NULL DEFAULT current_date,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX enrollment_active_uq ON enrollment (siswa_id, program_id) WHERE status = 'active';
CREATE INDEX enrollment_level_idx ON enrollment (program_id, level_id) WHERE status = 'active';

-- pendaftaran: publik atau dibuat Staff; bayar dulu, approval = verifikasi pembayaran
CREATE TABLE registrasi (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kode text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','needs_revision','cancelled')),
  nama text NOT NULL,
  tgl_lahir date NOT NULL,
  jenis_kelamin text CHECK (jenis_kelamin IN ('L','P')),
  alamat text,
  hp text,
  email text NOT NULL,
  sekolah text,
  wali_nama text,
  wali_hp text,
  wali_hubungan text,
  password_hash text,
  biaya bigint NOT NULL DEFAULT 0 CHECK (biaya >= 0),
  dibebaskan boolean NOT NULL DEFAULT false,
  dibebaskan_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  bukti_nama text,
  bukti_tipe text,
  bukti_data bytea,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reason text,
  siswa_id uuid REFERENCES siswa(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE INDEX registrasi_status_idx ON registrasi (status, created_at DESC);
CREATE TABLE registrasi_program (
  registrasi_id uuid NOT NULL REFERENCES registrasi(id) ON DELETE CASCADE,
  program_id smallint NOT NULL REFERENCES programs(id),
  level_id uuid NOT NULL REFERENCES levels(id),
  PRIMARY KEY (registrasi_id, program_id)
);
