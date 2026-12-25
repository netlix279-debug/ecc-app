-- Pengeluaran, tutup buku, dan koreksi pembayaran.
-- Aturan dasarnya: uang yang harinya sudah ditutup tidak pernah diubah. Yang baru dicatat sesudahnya masuk ke hari buku berikutnya,
-- dan salah catat dibetulkan dengan baris pembalik.

-- Satu baris. Semua tanggal sampai `tutup_sampai` sudah ditutup. Barisnya juga menjadi kunci antara mencatat uang dan menutup buku.
CREATE TABLE kas_kunci (
  satu boolean PRIMARY KEY DEFAULT true CHECK (satu),
  tutup_sampai date
);
INSERT INTO kas_kunci DEFAULT VALUES;

-- Satu tutup buku mencakup semua hari sejak tutup buku sebelumnya (`dari`) sampai `tanggal`, jadi hari yang terlewat tidak hilang.
CREATE TABLE tutup_buku (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dari date NOT NULL,
  tanggal date NOT NULL CHECK (tanggal >= dari),
  kas_awal bigint NOT NULL,
  uang_fisik bigint NOT NULL CHECK (uang_fisik >= 0),
  -- uang di loket yang pembayarannya memang belum tercatat, misalnya pendaftaran yang belum disetujui
  belum_tercatat bigint NOT NULL DEFAULT 0 CHECK (belum_tercatat >= 0 AND belum_tercatat <= uang_fisik),
  disetor bigint NOT NULL DEFAULT 0 CHECK (disetor >= 0 AND disetor <= uang_fisik),
  tunai_masuk bigint NOT NULL,
  tunai_keluar bigint NOT NULL,
  qris bigint NOT NULL,
  transfer bigint NOT NULL,
  selisih bigint NOT NULL,
  catatan text,
  status text NOT NULL CHECK (status IN ('cocok','perlu_diperiksa','diperiksa','dibuka')),
  ditutup_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  ditutup_at timestamptz NOT NULL DEFAULT now(),
  diperiksa_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  diperiksa_at timestamptz,
  hasil text,
  dibuka_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  dibuka_at timestamptz,
  dibuka_alasan text
);
CREATE UNIQUE INDEX tutup_buku_tanggal_uq ON tutup_buku (tanggal) WHERE status <> 'dibuka';

CREATE SEQUENCE pengeluaran_no_seq;
CREATE TABLE pengeluaran (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor text NOT NULL UNIQUE,
  kategori text NOT NULL,
  program_id smallint REFERENCES programs(id),
  keterangan text NOT NULL,
  penerima text,
  jumlah bigint NOT NULL CHECK (jumlah > 0),
  sumber text NOT NULL CHECK (sumber IN ('loket','kas_kantor','rekening')),
  periode date CHECK (periode IS NULL OR extract(day FROM periode) = 1),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','paid','rejected','cancelled')),
  alasan text,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  CHECK ((kategori = 'gaji') = (periode IS NOT NULL))
);
CREATE INDEX pengeluaran_status_idx ON pengeluaran (status, created_at DESC);
CREATE INDEX pengeluaran_pengaju_idx ON pengeluaran (requested_by);
-- gaji dicatat satu angka per bulan
CREATE UNIQUE INDEX pengeluaran_gaji_uq ON pengeluaran (periode) WHERE kategori = 'gaji' AND status IN ('pending','approved','paid');

CREATE TABLE pengeluaran_bukti (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pengeluaran_id uuid NOT NULL REFERENCES pengeluaran(id) ON DELETE CASCADE,
  nama text NOT NULL,
  tipe text NOT NULL CHECK (tipe IN ('image/jpeg','image/png','application/pdf')),
  data bytea NOT NULL,
  diunggah_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pengeluaran_bukti_idx ON pengeluaran_bukti (pengeluaran_id);

-- Uang yang benar-benar keluar. Jumlah negatif = pembalik salah catat, atau uang yang kembali.
CREATE TABLE pengeluaran_bayar (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pengeluaran_id uuid NOT NULL REFERENCES pengeluaran(id) ON DELETE CASCADE,
  jumlah bigint NOT NULL,
  sumber text NOT NULL CHECK (sumber IN ('loket','kas_kantor','rekening')),
  tanggal date NOT NULL,
  catatan text,
  dicatat_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pengeluaran_bayar_idx ON pengeluaran_bayar (pengeluaran_id);

-- Permintaan membetulkan uang yang sudah tercatat. Berlaku setelah disetujui orang lain.
CREATE TABLE koreksi_kas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pembayaran_id uuid REFERENCES pembayaran(id) ON DELETE CASCADE,
  pengeluaran_bayar_id uuid REFERENCES pengeluaran_bayar(id) ON DELETE CASCADE,
  jenis text NOT NULL CHECK (jenis IN ('salah_catat','uang_kembali')),
  -- salah_catat: jumlah yang benar (0 = seharusnya tidak ada). uang_kembali: jumlah yang dikembalikan
  jumlah bigint NOT NULL CHECK (jumlah >= 0),
  cara text NOT NULL,
  tagihan_id uuid REFERENCES tagihan(id) ON DELETE CASCADE,
  alasan text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  reason text,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  CHECK ((pembayaran_id IS NULL) <> (pengeluaran_bayar_id IS NULL))
);
CREATE UNIQUE INDEX koreksi_kas_bayar_uq ON koreksi_kas (pembayaran_id) WHERE status = 'pending';
CREATE UNIQUE INDEX koreksi_kas_keluar_uq ON koreksi_kas (pengeluaran_bayar_id) WHERE status = 'pending';

-- tanggal = kapan uangnya dibayar; tanggal_buku = hari buku yang memuatnya, dipakai tutup buku dan laporan uang.
-- hitung_tutup = false: baris koreksi untuk hari yang sudah ditutup. Uangnya tidak bergerak, jadi tidak ikut hitungan tutup buku berikutnya;
-- tutup_id menunjuk tutup buku yang dijelaskannya.
ALTER TABLE pembayaran DROP CONSTRAINT pembayaran_jumlah_check;
ALTER TABLE pembayaran
  ADD COLUMN tanggal_buku date,
  ADD COLUMN koreksi_id uuid REFERENCES koreksi_kas(id) ON DELETE SET NULL,
  ADD COLUMN membalik uuid REFERENCES pembayaran(id) ON DELETE CASCADE,
  ADD COLUMN hitung_tutup boolean NOT NULL DEFAULT true,
  ADD COLUMN tutup_id uuid REFERENCES tutup_buku(id),
  ADD CONSTRAINT pembayaran_jumlah_check CHECK (CASE WHEN membalik IS NULL THEN jumlah > 0 ELSE jumlah < 0 END);
UPDATE pembayaran SET tanggal_buku = tanggal;
ALTER TABLE pembayaran ALTER COLUMN tanggal_buku SET NOT NULL;
CREATE INDEX pembayaran_buku_idx ON pembayaran (tanggal_buku);
CREATE INDEX pembayaran_membalik_idx ON pembayaran (membalik) WHERE membalik IS NOT NULL;

ALTER TABLE pengeluaran_bayar
  ADD COLUMN tanggal_buku date NOT NULL,
  ADD COLUMN koreksi_id uuid REFERENCES koreksi_kas(id) ON DELETE SET NULL,
  ADD COLUMN membalik uuid REFERENCES pengeluaran_bayar(id) ON DELETE CASCADE,
  ADD COLUMN hitung_tutup boolean NOT NULL DEFAULT true,
  ADD COLUMN tutup_id uuid REFERENCES tutup_buku(id),
  ADD CONSTRAINT pengeluaran_bayar_jumlah_check CHECK (CASE WHEN membalik IS NULL THEN jumlah > 0 ELSE jumlah < 0 END);
CREATE INDEX pengeluaran_bayar_buku_idx ON pengeluaran_bayar (tanggal_buku);
CREATE INDEX pengeluaran_bayar_membalik_idx ON pengeluaran_bayar (membalik) WHERE membalik IS NOT NULL;

-- Diisi database, supaya tidak ada jalur pencatatan yang bisa memasukkan uang ke hari yang sudah ditutup.
-- FOR SHARE membuat pencatatan menunggu tutup buku yang sedang berjalan, dan sebaliknya.
CREATE FUNCTION isi_tanggal_buku() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sampai date;
BEGIN
  SELECT tutup_sampai INTO sampai FROM kas_kunci FOR SHARE;
  NEW.tanggal_buku := coalesce(NEW.tanggal_buku, NEW.tanggal);
  IF NEW.tanggal_buku <= sampai THEN
    NEW.tanggal_buku := greatest(sampai + 1, (now() AT TIME ZONE 'Asia/Jakarta')::date);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pembayaran_tanggal_buku BEFORE INSERT ON pembayaran FOR EACH ROW EXECUTE FUNCTION isi_tanggal_buku();
CREATE TRIGGER pengeluaran_bayar_tanggal_buku BEFORE INSERT ON pengeluaran_bayar FOR EACH ROW EXECUTE FUNCTION isi_tanggal_buku();
