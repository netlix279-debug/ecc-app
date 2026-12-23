-- Cuti siswa mulai pada tanggal_mulai, tetapi bebas biayanya per bulan kalender karena tagihannya per bulan: `bulan_mulai` = bulan bebas biaya pertama.
-- Cuti yang mulai di tengah bulan bebas biaya mulai tanggal 1 bulan berikutnya. `lama` = jumlah bulan yang tidak ditagih, mulai `bulan_mulai`:
-- mengikuti rencana, bertambah bila siswa belum kembali, dan berkurang bila kembali lebih awal (0 = kembali di bulan yang sama).
-- tanggal_mulai dan tanggal_kembali menentukan pertemuan yang tidak diikuti. nonaktif_at terisi = lewat batas; daftar_ulang_at = sudah membayar pendaftaran lagi.
CREATE TABLE cuti_siswa (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  siswa_id uuid NOT NULL REFERENCES siswa(id) ON DELETE CASCADE,
  bulan_mulai date NOT NULL CHECK (extract(day FROM bulan_mulai) = 1),
  lama smallint NOT NULL CHECK (lama BETWEEN 0 AND 2),
  alasan text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  tanggal_mulai date NOT NULL,
  tanggal_kembali date,
  nonaktif_at timestamptz,
  daftar_ulang_at timestamptz,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE UNIQUE INDEX cuti_siswa_pending_uq ON cuti_siswa (siswa_id) WHERE status = 'pending';
CREATE INDEX cuti_siswa_siswa_idx ON cuti_siswa (siswa_id, bulan_mulai DESC);

-- Cuti guru dan staf, per tanggal.
CREATE TABLE cuti_pegawai (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tanggal_mulai date NOT NULL,
  tanggal_selesai date NOT NULL,
  alasan text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK (tanggal_selesai >= tanggal_mulai)
);
CREATE UNIQUE INDEX cuti_pegawai_pending_uq ON cuti_pegawai (user_id) WHERE status = 'pending';
CREATE INDEX cuti_pegawai_user_idx ON cuti_pegawai (user_id, tanggal_mulai);

-- Bulan yang dilewati tagihan ini karena cuti. Masa berlakunya mundur sebanyak bulan itu, jadi paket yang sudah dibayar tidak hangus.
ALTER TABLE tagihan ADD COLUMN bulan_dilewati date[] NOT NULL DEFAULT '{}';
