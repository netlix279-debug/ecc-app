CREATE TABLE programs (
  id smallserial PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL
);
INSERT INTO programs (code, name) VALUES ('inggris', 'Bahasa Inggris'), ('bimbel', 'Bimbel'), ('coding', 'Coding');

-- status entitas: draft | pending | approved | rejected | inactive
CREATE TABLE levels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id smallint NOT NULL REFERENCES programs(id),
  nama text NOT NULL,
  urutan int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected','inactive')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX levels_program_nama_uq ON levels (program_id, lower(nama));

CREATE TABLE buku (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  judul text NOT NULL,
  penerbit text NOT NULL,
  harga_jual bigint NOT NULL CHECK (harga_jual >= 0),
  harga_beli bigint NOT NULL CHECK (harga_beli >= 0),
  stok int NOT NULL DEFAULT 0 CHECK (stok >= 0),
  program_id smallint REFERENCES programs(id),
  level_id uuid REFERENCES levels(id),
  hp_sales text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected','inactive')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ruang (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kode text NOT NULL,
  nama text,
  kapasitas int CHECK (kapasitas IS NULL OR kapasitas > 0),
  aktif boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ruang_kode_uq ON ruang (lower(kode));

CREATE TABLE guru (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama text NOT NULL,
  email text NOT NULL,
  hp text,
  alamat text,
  user_id uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected','inactive')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX guru_email_uq ON guru (lower(email));

CREATE TABLE jadwal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id smallint NOT NULL REFERENCES programs(id),
  level_id uuid NOT NULL REFERENCES levels(id),
  guru_id uuid NOT NULL REFERENCES guru(id),
  ruang_id uuid NOT NULL REFERENCES ruang(id),
  hari smallint NOT NULL CHECK (hari BETWEEN 1 AND 7),
  jam_mulai time NOT NULL,
  jam_selesai time NOT NULL,
  tanggal_mulai date NOT NULL,
  tanggal_selesai date NOT NULL,
  catatan text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected','inactive')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (jam_selesai > jam_mulai),
  CHECK (tanggal_selesai >= tanggal_mulai)
);

-- Pengajuan approval. action: create | update | deactivate | activate
-- status: pending | approved | rejected | needs_revision | cancelled
CREATE TABLE approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('level','buku','guru','jadwal')),
  entity_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('create','update','deactivate','activate')),
  summary text NOT NULL,
  payload_before jsonb,
  payload_after jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','needs_revision','cancelled')),
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
-- satu pengajuan pending per entitas
CREATE UNIQUE INDEX approval_one_pending_uq ON approval_requests (entity_type, entity_id) WHERE status = 'pending';
CREATE INDEX approval_status_idx ON approval_requests (status, created_at DESC);
