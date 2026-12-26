-- Stock opname dan pembelian buku.
-- Aturan dasarnya: stok buku yang sudah disetujui hanya berubah lewat penjualan, buku datang, dan stock opname.

-- Satu hitungan fisik per program. Yang diterapkan adalah selisihnya, supaya buku yang terjual selagi menunggu persetujuan tetap dihitung.
CREATE TABLE opname_buku (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id smallint NOT NULL REFERENCES programs(id),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','selesai','batal')),
  dibuat_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  diajukan_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  diajukan_at timestamptz,
  diputus_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  diputus_at timestamptz,
  -- alasan dikembalikan untuk dihitung ulang
  alasan text
);
CREATE UNIQUE INDEX opname_buku_berjalan_uq ON opname_buku (program_id) WHERE status IN ('draft','pending');

-- stok_sistem = stok di aplikasi pada saat buku ini dihitung, bukan saat opname dimulai atau diajukan.
CREATE TABLE opname_buku_item (
  opname_id uuid NOT NULL REFERENCES opname_buku(id) ON DELETE CASCADE,
  buku_id uuid NOT NULL REFERENCES buku(id),
  stok_sistem integer NOT NULL,
  stok_fisik integer NOT NULL CHECK (stok_fisik >= 0),
  alasan text,
  dihitung_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  dihitung_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (opname_id, buku_id)
);
CREATE INDEX opname_buku_item_buku_idx ON opname_buku_item (buku_id);

-- Uang, nomor, persetujuan, nota, dan pembayarannya ada di pengeluaran; di sini hanya bukunya.
CREATE TABLE pembelian_buku (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pengeluaran_id uuid NOT NULL UNIQUE REFERENCES pengeluaran(id),
  biaya_lain bigint NOT NULL DEFAULT 0 CHECK (biaya_lain >= 0),
  catatan text,
  -- sisa pesanan yang tidak akan datang
  ditutup_alasan text,
  ditutup_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  ditutup_at timestamptz
);
CREATE TABLE pembelian_buku_item (
  pembelian_id uuid NOT NULL REFERENCES pembelian_buku(id) ON DELETE CASCADE,
  buku_id uuid NOT NULL REFERENCES buku(id),
  qty integer NOT NULL CHECK (qty > 0),
  harga bigint NOT NULL CHECK (harga >= 0),
  PRIMARY KEY (pembelian_id, buku_id)
);
CREATE INDEX pembelian_buku_item_buku_idx ON pembelian_buku_item (buku_id);

-- Satu baris per kedatangan. Menyimpannya langsung menambah stok; yang salah catat dibatalkan, tidak dihapus.
CREATE TABLE penerimaan_buku (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pembelian_id uuid NOT NULL REFERENCES pembelian_buku(id) ON DELETE CASCADE,
  tanggal date NOT NULL,
  catatan text,
  dicatat_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  dibatalkan_alasan text,
  dibatalkan_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  dibatalkan_at timestamptz
);
CREATE INDEX penerimaan_buku_idx ON penerimaan_buku (pembelian_id);
CREATE TABLE penerimaan_buku_item (
  penerimaan_id uuid NOT NULL REFERENCES penerimaan_buku(id) ON DELETE CASCADE,
  buku_id uuid NOT NULL REFERENCES buku(id),
  qty integer NOT NULL CHECK (qty > 0),
  PRIMARY KEY (penerimaan_id, buku_id)
);
