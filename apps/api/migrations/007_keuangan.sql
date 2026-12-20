-- Fase 6: tarif, tagihan, pembayaran. Status tagihan (lunas/sebagian/belum bayar) selalu dihitung dari pembayaran.
CREATE TABLE tarif (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id smallint NOT NULL REFERENCES programs(id),
  level_id uuid REFERENCES levels(id) ON DELETE CASCADE,
  tipe text NOT NULL CHECK (tipe IN ('bulanan','paket4','paket6')),
  harga bigint NOT NULL CHECK (harga >= 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX tarif_uq ON tarif (program_id, COALESCE(level_id, '00000000-0000-0000-0000-000000000000'::uuid), tipe);

CREATE SEQUENCE tagihan_no_seq;
CREATE TABLE tagihan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor text NOT NULL UNIQUE,
  siswa_id uuid NOT NULL REFERENCES siswa(id) ON DELETE CASCADE,
  jenis text NOT NULL CHECK (jenis IN ('course_fee','buku','ujian')),
  enrollment_id uuid REFERENCES enrollment(id) ON DELETE SET NULL,
  buku_id uuid REFERENCES buku(id) ON DELETE SET NULL,
  ujian_id uuid REFERENCES ujian(id) ON DELETE SET NULL,
  qty int NOT NULL DEFAULT 1 CHECK (qty >= 1),
  periode_mulai date,
  periode_bulan int CHECK (periode_bulan IS NULL OR periode_bulan >= 1),
  deskripsi text NOT NULL,
  jumlah_kotor bigint NOT NULL CHECK (jumlah_kotor >= 0),
  diskon bigint NOT NULL DEFAULT 0 CHECK (diskon >= 0),
  diskon_alasan text,
  jumlah bigint NOT NULL CHECK (jumlah >= 0),
  jatuh_tempo date NOT NULL,
  batal boolean NOT NULL DEFAULT false,
  batal_alasan text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (diskon <= jumlah_kotor AND jumlah = jumlah_kotor - diskon)
);
CREATE INDEX tagihan_siswa_idx ON tagihan (siswa_id, created_at DESC);
CREATE INDEX tagihan_enr_idx ON tagihan (enrollment_id) WHERE jenis = 'course_fee' AND NOT batal;

CREATE TABLE pembayaran (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tagihan_id uuid NOT NULL REFERENCES tagihan(id) ON DELETE CASCADE,
  jumlah bigint NOT NULL CHECK (jumlah > 0),
  metode text NOT NULL CHECK (metode IN ('transfer','qris','tunai')),
  tanggal date NOT NULL DEFAULT current_date,
  catatan text,
  dicatat_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pembayaran_tagihan_idx ON pembayaran (tagihan_id);
