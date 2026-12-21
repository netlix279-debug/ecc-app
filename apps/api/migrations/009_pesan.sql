-- Fase 7: pesan & blast (umum dan tagihan) dengan approval, outbox penerima, serta pengajuan ubah data siswa.
CREATE TABLE pesan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jenis text NOT NULL CHECK (jenis IN ('umum','tagihan')),
  judul text NOT NULL CHECK (length(judul) BETWEEN 1 AND 150),
  isi text NOT NULL CHECK (length(isi) BETWEEN 1 AND 2000),
  kanal text[] NOT NULL CHECK (kanal <@ ARRAY['inapp','wa','email']::text[] AND cardinality(kanal) >= 1),
  target jsonb NOT NULL DEFAULT '{}'::jsonb,
  batas_guru_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','rejected','cancelled','terkirim')),
  reason text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  sent_at timestamptz,
  jumlah_siswa int,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pesan_status_idx ON pesan (status, created_at DESC);

CREATE TABLE pesan_penerima (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pesan_id uuid NOT NULL REFERENCES pesan(id) ON DELETE CASCADE,
  siswa_id uuid NOT NULL REFERENCES siswa(id) ON DELETE CASCADE,
  kanal text NOT NULL CHECK (kanal IN ('inapp','wa','email')),
  untuk text NOT NULL DEFAULT 'siswa' CHECK (untuk IN ('siswa','wali')),
  tujuan text,
  isi text NOT NULL,
  status text NOT NULL CHECK (status IN ('terkirim','gagal')),
  error text,
  sent_at timestamptz NOT NULL DEFAULT now(),
  dibaca_at timestamptz
);
CREATE INDEX pesan_penerima_pesan_idx ON pesan_penerima (pesan_id, status);
CREATE INDEX pesan_penerima_siswa_idx ON pesan_penerima (siswa_id, sent_at DESC) WHERE kanal = 'inapp';

CREATE TABLE siswa_perubahan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  siswa_id uuid NOT NULL REFERENCES siswa(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  reason text,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX siswa_perubahan_pending_uq ON siswa_perubahan (siswa_id) WHERE status = 'pending';
