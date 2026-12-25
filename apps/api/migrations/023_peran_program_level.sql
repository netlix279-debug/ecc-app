-- Peran baru: Koordinator Program, Koordinator Level, Front Office, HR & Keuangan. Koordinator hanya mengakses program atau level yang dipegangnya.
INSERT INTO roles (code, name) VALUES
  ('KoorProgram', 'Koordinator Program'),
  ('KoorLevel', 'Koordinator Level'),
  ('FrontOffice', 'Front Office'),
  ('HRKeuangan', 'HR & Keuangan')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE user_program (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  program_id smallint NOT NULL REFERENCES programs(id),
  PRIMARY KEY (user_id, program_id)
);
CREATE TABLE user_level (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level_id uuid NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, level_id)
);

-- Program yang diajar guru. Diisi dari jadwal yang sudah ada; kosong = belum ditentukan, hanya terlihat oleh peran yang melihat semua program.
ALTER TABLE guru ADD COLUMN program_ids smallint[] NOT NULL DEFAULT '{}';
UPDATE guru g SET program_ids = x.ids
  FROM (SELECT guru_id, array_agg(DISTINCT program_id ORDER BY program_id) AS ids FROM jadwal GROUP BY guru_id) x WHERE x.guru_id = g.id;

-- Buku menempel pada level, level menempel pada program.
UPDATE buku b SET program_id = l.program_id FROM levels l WHERE l.id = b.level_id AND b.program_id IS NULL;
-- Staff menginput buku tanpa harga; harga diisi sebelum disetujui.
ALTER TABLE buku ALTER COLUMN harga_jual DROP NOT NULL, ALTER COLUMN harga_beli DROP NOT NULL;
ALTER TABLE buku ADD CONSTRAINT buku_harga_disetujui CHECK (status <> 'approved' OR (harga_jual IS NOT NULL AND harga_beli IS NOT NULL));

-- Tagihan lain-lain menyimpan programnya. Jenis lain mengikuti enrollment, buku, atau ujiannya.
ALTER TABLE tagihan ADD COLUMN program_id smallint REFERENCES programs(id);

-- Jangkauan pembuat pesan saat pesan dibuat (dipakai lagi saat pesan disetujui dan dikirim), dan program para penerimanya.
ALTER TABLE pesan ADD COLUMN batas jsonb, ADD COLUMN program_ids smallint[] NOT NULL DEFAULT '{}';

-- Usulan tarif. harga NULL = usulan menghapus tarif itu.
CREATE TABLE tarif_usulan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id smallint NOT NULL REFERENCES programs(id),
  level_id uuid REFERENCES levels(id) ON DELETE CASCADE,
  tipe text NOT NULL CHECK (tipe IN ('bulanan','paket4','paket6')),
  harga bigint CHECK (harga IS NULL OR harga >= 0),
  harga_lama bigint,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  reason text,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE UNIQUE INDEX tarif_usulan_pending_uq ON tarif_usulan (program_id, COALESCE(level_id, '00000000-0000-0000-0000-000000000000'::uuid), tipe) WHERE status = 'pending';
