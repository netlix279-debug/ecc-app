-- Fase 6b: raport. Dibuat sebagai draft (snapshot nilai + absensi), dicatat guru, diterbitkan Admin/SA.
CREATE TABLE raport (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  siswa_id uuid NOT NULL REFERENCES siswa(id) ON DELETE CASCADE,
  program_id smallint NOT NULL REFERENCES programs(id),
  level_id uuid NOT NULL REFERENCES levels(id),
  periode text NOT NULL CHECK (length(periode) BETWEEN 1 AND 80),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','terbit')),
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  rata_rata numeric(5,2),
  catatan text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  diterbitkan_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  diterbitkan_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (siswa_id, program_id, level_id, periode)
);
CREATE INDEX raport_status_idx ON raport (status, created_at DESC);
