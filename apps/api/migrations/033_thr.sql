-- THR (Tunjangan Hari Raya): satu hitungan untuk satu hari raya, dengan persetujuan yang sama seperti payroll.
-- Slip yang sudah terbit tidak pernah berubah.
CREATE TABLE thr (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hari_raya text NOT NULL CHECK (hari_raya IN ('idul_fitri','natal','nyepi','waisak','imlek')),
  tanggal date NOT NULL,
  status text NOT NULL DEFAULT 'disiapkan' CHECK (status IN ('disiapkan','diajukan','disetujui')),
  -- alasan dikembalikan
  catatan text,
  dibuka_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  diajukan_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  diajukan_at timestamptz,
  umum_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  umum_at timestamptz,
  principal_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  principal_at timestamptz,
  pengeluaran_id uuid REFERENCES pengeluaran(id),
  UNIQUE (hari_raya, tanggal)
);
-- hanya satu yang berjalan, supaya orang yang sama tidak masuk dua hitungan sekaligus
CREATE UNIQUE INDEX thr_berjalan_uq ON thr ((true)) WHERE status <> 'disetujui';

CREATE TABLE thr_slip (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thr_id uuid NOT NULL REFERENCES thr(id) ON DELETE CASCADE,
  pegawai_id uuid NOT NULL REFERENCES payroll_pegawai(id),
  -- salinan saat dihitung, supaya slip lama tidak ikut berubah
  nama text NOT NULL,
  jabatan text NOT NULL,
  bank text,
  no_rekening text,
  atas_nama text,
  mulai date NOT NULL,
  -- slip Principal disetujui SA
  oleh_sa boolean NOT NULL,
  -- yang tidak ikut tetap tercatat dengan sebabnya, supaya terlihat saat disetujui
  ikut boolean NOT NULL,
  sebab text,
  -- bulan penuh sampai hari raya
  masa int NOT NULL CHECK (masa >= 0),
  -- tetap = gaji pokok dan tunjangan tetap; rata = rata-rata upah dari payroll
  dasar text NOT NULL CHECK (dasar IN ('tetap','rata')),
  bulan_data int NOT NULL DEFAULT 0,
  upah bigint NOT NULL CHECK (upah >= 0),
  jumlah bigint NOT NULL CHECK (jumlah >= 0),
  tanda text,
  -- pilihan HR & Keuangan; NULL = mengikuti hitungan portal
  ikut_manual boolean,
  upah_manual bigint CHECK (upah_manual > 0),
  alasan text,
  dilihat_at timestamptz,
  UNIQUE (thr_id, pegawai_id),
  CHECK (alasan IS NOT NULL OR (ikut_manual IS NULL AND upah_manual IS NULL))
);
CREATE INDEX thr_slip_pegawai_idx ON thr_slip (pegawai_id);

-- Tambahan dan potongan yang ditulis HR & Keuangan
CREATE TABLE thr_baris (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slip_id uuid NOT NULL REFERENCES thr_slip(id) ON DELETE CASCADE,
  arah text NOT NULL CHECK (arah IN ('tambah','kurang')),
  jenis text NOT NULL,
  keterangan text NOT NULL,
  jumlah bigint NOT NULL CHECK (jumlah > 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX thr_baris_slip_idx ON thr_baris (slip_id);

CREATE FUNCTION jaga_thr_terbit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t uuid;
BEGIN
  IF TG_TABLE_NAME = 'thr_slip' THEN
    -- tanda sudah dibaca tidak mengubah isi slip
    IF TG_OP = 'UPDATE' AND to_jsonb(NEW) - 'dilihat_at' = to_jsonb(OLD) - 'dilihat_at' THEN RETURN NEW; END IF;
    t := CASE WHEN TG_OP = 'DELETE' THEN OLD.thr_id ELSE NEW.thr_id END;
  ELSE
    SELECT s.thr_id INTO t FROM thr_slip s WHERE s.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.slip_id ELSE NEW.slip_id END;
  END IF;
  IF EXISTS (SELECT 1 FROM thr WHERE id = t AND status = 'disetujui') THEN
    RAISE EXCEPTION 'Slip yang sudah terbit tidak bisa diubah';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER thr_slip_jaga BEFORE INSERT OR UPDATE OR DELETE ON thr_slip FOR EACH ROW EXECUTE FUNCTION jaga_thr_terbit();
CREATE TRIGGER thr_baris_jaga BEFORE INSERT OR UPDATE OR DELETE ON thr_baris FOR EACH ROW EXECUTE FUNCTION jaga_thr_terbit();
