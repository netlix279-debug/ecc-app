-- Pengecualian satu pertemuan (jadwal + tanggal). Jadwal utama tidak berubah; tanpa baris di sini berarti pertemuan berjalan biasa.
-- guru_pengganti_id terisi = diajar guru pengganti; NULL = pertemuan ditiadakan.
CREATE TABLE pertemuan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jadwal_id uuid NOT NULL REFERENCES jadwal(id) ON DELETE CASCADE,
  tanggal date NOT NULL,
  guru_pengganti_id uuid REFERENCES guru(id) ON DELETE CASCADE,
  alasan text NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (jadwal_id, tanggal)
);
CREATE INDEX pertemuan_pengganti_idx ON pertemuan (guru_pengganti_id, tanggal);
