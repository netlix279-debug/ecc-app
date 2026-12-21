-- Bukti bayar tagihan yang diunggah siswa; baru menjadi pembayaran setelah diverifikasi staf.
CREATE TABLE pembayaran_klaim (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tagihan_id uuid NOT NULL REFERENCES tagihan(id) ON DELETE CASCADE,
  diajukan_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  jumlah bigint NOT NULL CHECK (jumlah > 0),
  metode text NOT NULL CHECK (metode IN ('transfer','qris')),
  tanggal date NOT NULL,
  catatan text,
  bukti_nama text NOT NULL,
  bukti_tipe text NOT NULL CHECK (bukti_tipe IN ('image/jpeg','image/png','application/pdf')),
  bukti_data bytea NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','disetujui','ditolak')),
  alasan_tolak text,
  diputuskan_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  diputuskan_at timestamptz,
  pembayaran_id uuid REFERENCES pembayaran(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- satu tagihan hanya boleh punya satu klaim yang menunggu
CREATE UNIQUE INDEX pembayaran_klaim_pending_uq ON pembayaran_klaim (tagihan_id) WHERE status = 'pending';
CREATE INDEX pembayaran_klaim_status_idx ON pembayaran_klaim (status, created_at DESC);

INSERT INTO settings (key, value) VALUES ('kontak_wa', '') ON CONFLICT (key) DO NOTHING;
