-- Payroll, slip gaji, dan petugas ujian.
-- Aturan dasarnya: slip yang sudah terbit tidak pernah berubah, dan satu pertemuan atau satu tugas ujian hanya dibayar satu kali.

-- Slip hanya terbuka setelah HR & Keuangan memastikan orangnya. Kosong = terkunci; semua akun mulai terkunci,
-- dan terkunci lagi setiap kali passwordnya diganti lewat orang lain.
ALTER TABLE users ADD COLUMN slip_dibuka_at timestamptz, ADD COLUMN slip_dibuka_oleh uuid REFERENCES users(id) ON DELETE SET NULL;

-- Siapa yang mengajar dan berapa menit, dicatat saat absensinya pertama diisi. Jadwal yang diubah sesudahnya tidak menggeser honor pertemuan lama.
ALTER TABLE absensi ADD COLUMN guru_id uuid REFERENCES guru(id) ON DELETE SET NULL, ADD COLUMN menit int;
UPDATE absensi a SET guru_id = j.guru_id, menit = extract(epoch FROM j.jam_selesai - j.jam_mulai)::int / 60 FROM jadwal j WHERE j.id = a.jadwal_id;
CREATE FUNCTION isi_guru_absensi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT a.guru_id, a.menit INTO NEW.guru_id, NEW.menit FROM absensi a WHERE a.jadwal_id = NEW.jadwal_id AND a.tanggal = NEW.tanggal AND a.menit IS NOT NULL LIMIT 1;
  IF NEW.menit IS NULL THEN
    SELECT j.guru_id, extract(epoch FROM j.jam_selesai - j.jam_mulai)::int / 60 INTO NEW.guru_id, NEW.menit FROM jadwal j WHERE j.id = NEW.jadwal_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER absensi_guru BEFORE INSERT ON absensi FOR EACH ROW EXECUTE FUNCTION isi_guru_absensi();

-- Petugas ujian: siapa mengerjakan apa. Nominalnya hanya ada di Payroll.
CREATE TABLE ujian_petugas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ujian_id uuid NOT NULL REFERENCES ujian(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tugas text NOT NULL CHECK (tugas IN ('soal','penguji','pengawas')),
  -- pembuat soal: banyaknya naskah
  naskah smallint NOT NULL DEFAULT 1 CHECK (naskah BETWEEN 1 AND 20),
  -- pembuat soal: naskahnya selesai; pengawas: hadir. Penguji mengikuti nilai yang terisi
  selesai_at timestamptz,
  ditandai_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  ditunjuk_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ujian_id, user_id, tugas)
);
CREATE INDEX ujian_petugas_user_idx ON ujian_petugas (user_id);
-- penguji yang menilai siswa ini, dipakai bila satu ujian punya beberapa penguji
ALTER TABLE ujian_peserta ADD COLUMN penguji_id uuid REFERENCES ujian_petugas(id) ON DELETE SET NULL;

-- Data gaji. NIK, NPWP, dan rekening hanya disimpan di sini, tidak di data guru atau akun.
CREATE TABLE payroll_pegawai (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id),
  -- tetap terisi walau akun gurunya dihapus lalu dibuat lagi, supaya honornya tidak hilang
  guru_id uuid UNIQUE REFERENCES guru(id) ON DELETE SET NULL,
  jabatan text,
  mulai date NOT NULL,
  selesai date CHECK (selesai IS NULL OR selesai >= mulai),
  nik text,
  npwp text,
  bank text,
  no_rekening text,
  atas_nama text,
  bpjs_kesehatan boolean NOT NULL DEFAULT false,
  bpjs_tk boolean NOT NULL DEFAULT false,
  bpjs_jp boolean NOT NULL DEFAULT false,
  -- upah yang dilaporkan ke BPJS; kosong = gaji pokok dan tunjangan tetap
  bpjs_dasar bigint CHECK (bpjs_dasar IS NULL OR bpjs_dasar >= 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Nominal yang berlaku mulai bulan tertentu. Yang lama tetap ada, jadi hitungan bulan lama tidak berubah.
CREATE TABLE payroll_tarif (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pegawai_id uuid NOT NULL REFERENCES payroll_pegawai(id) ON DELETE CASCADE,
  -- jatah_jam: jam mengajar yang sudah termasuk gaji pokok; insentif_*: menggantikan nominal umum di pengaturan
  jenis text NOT NULL CHECK (jenis IN ('gaji_pokok','tunjangan','jatah_jam','honor_jam','insentif_soal','insentif_penguji','insentif_pengawas')),
  program_id smallint REFERENCES programs(id),
  nominal bigint NOT NULL CHECK (nominal >= 0),
  berlaku date NOT NULL CHECK (extract(day FROM berlaku) = 1),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (program_id IS NULL OR jenis = 'honor_jam')
);
CREATE UNIQUE INDEX payroll_tarif_uq ON payroll_tarif (pegawai_id, jenis, coalesce(program_id, 0), berlaku);

CREATE TABLE payroll_pinjaman (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pegawai_id uuid NOT NULL REFERENCES payroll_pegawai(id),
  jumlah bigint NOT NULL CHECK (jumlah > 0),
  -- 0 = cicilannya sedang ditunda
  cicilan bigint NOT NULL CHECK (cicilan >= 0),
  mulai date NOT NULL CHECK (extract(day FROM mulai) = 1),
  keterangan text NOT NULL,
  batal boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payroll_pinjaman_idx ON payroll_pinjaman (pegawai_id);

CREATE TABLE payroll (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bulan date NOT NULL UNIQUE CHECK (extract(day FROM bulan) = 1),
  status text NOT NULL DEFAULT 'disiapkan' CHECK (status IN ('disiapkan','diajukan','disetujui')),
  -- alasan dikembalikan
  catatan text,
  dibuka_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  diajukan_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  diajukan_at timestamptz,
  -- slip pegawai disetujui Principal; slip Principal disetujui SA
  umum_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  umum_at timestamptz,
  principal_oleh uuid REFERENCES users(id) ON DELETE SET NULL,
  principal_at timestamptz,
  pengeluaran_id uuid REFERENCES pengeluaran(id)
);

CREATE TABLE payroll_slip (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_id uuid NOT NULL REFERENCES payroll(id) ON DELETE CASCADE,
  pegawai_id uuid NOT NULL REFERENCES payroll_pegawai(id),
  -- salinan saat dihitung, supaya slip lama tidak ikut berubah
  nama text NOT NULL,
  jabatan text NOT NULL,
  bank text,
  no_rekening text,
  atas_nama text,
  -- slip Principal disetujui SA
  oleh_sa boolean NOT NULL,
  dilihat_at timestamptz,
  UNIQUE (payroll_id, pegawai_id)
);
CREATE INDEX payroll_slip_pegawai_idx ON payroll_slip (pegawai_id);

CREATE TABLE payroll_baris (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slip_id uuid NOT NULL REFERENCES payroll_slip(id) ON DELETE CASCADE,
  -- perusahaan = ditanggung ECC, tidak mengubah yang diterima
  arah text NOT NULL CHECK (arah IN ('tambah','kurang','perusahaan')),
  jenis text NOT NULL,
  keterangan text NOT NULL,
  hitungan text,
  jumlah bigint NOT NULL CHECK (jumlah >= 0),
  -- dihitung portal; diganti seluruhnya setiap kali dihitung ulang
  otomatis boolean NOT NULL,
  pinjaman_id uuid REFERENCES payroll_pinjaman(id),
  tanda text,
  urutan int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payroll_baris_slip_idx ON payroll_baris (slip_id);
CREATE INDEX payroll_baris_pinjaman_idx ON payroll_baris (pinjaman_id) WHERE pinjaman_id IS NOT NULL;

-- Pertemuan yang dibayar di satu slip. Kuncinya membuat satu pertemuan tidak bisa dibayar dua kali.
-- Tanpa FK ke jadwal, supaya jadwal lama tetap bisa dihapus tanpa mengubah slip.
CREATE TABLE payroll_jam (
  jadwal_id uuid NOT NULL,
  tanggal date NOT NULL,
  slip_id uuid NOT NULL REFERENCES payroll_slip(id) ON DELETE CASCADE,
  kelas text NOT NULL,
  pengganti boolean NOT NULL,
  menit int NOT NULL CHECK (menit > 0),
  menit_jatah int NOT NULL DEFAULT 0 CHECK (menit_jatah BETWEEN 0 AND menit),
  tarif bigint NOT NULL,
  jumlah bigint NOT NULL,
  PRIMARY KEY (jadwal_id, tanggal)
);
CREATE INDEX payroll_jam_slip_idx ON payroll_jam (slip_id);

-- Tugas ujian yang dibayar di satu slip. Penguji dibayar per siswa, jadi barisnya per siswa.
CREATE TABLE payroll_insentif (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slip_id uuid NOT NULL REFERENCES payroll_slip(id) ON DELETE CASCADE,
  petugas_id uuid NOT NULL REFERENCES ujian_petugas(id),
  siswa_id uuid,
  jumlah bigint NOT NULL
);
CREATE UNIQUE INDEX payroll_insentif_uq ON payroll_insentif (petugas_id, coalesce(siswa_id, '00000000-0000-0000-0000-000000000000'));
CREATE INDEX payroll_insentif_slip_idx ON payroll_insentif (slip_id);

-- Slip yang sudah disetujui dijaga database juga, supaya tidak ada jalur yang bisa mengubahnya.
CREATE FUNCTION jaga_slip_terbit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s uuid;
BEGIN
  s := CASE WHEN TG_OP = 'DELETE' THEN OLD.slip_id ELSE NEW.slip_id END;
  IF EXISTS (SELECT 1 FROM payroll_slip x JOIN payroll p ON p.id = x.payroll_id WHERE x.id = s AND p.status = 'disetujui') THEN
    RAISE EXCEPTION 'Slip yang sudah terbit tidak bisa diubah';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER payroll_baris_jaga BEFORE INSERT OR UPDATE OR DELETE ON payroll_baris FOR EACH ROW EXECUTE FUNCTION jaga_slip_terbit();
CREATE TRIGGER payroll_jam_jaga BEFORE INSERT OR UPDATE OR DELETE ON payroll_jam FOR EACH ROW EXECUTE FUNCTION jaga_slip_terbit();
CREATE TRIGGER payroll_insentif_jaga BEFORE INSERT OR UPDATE OR DELETE ON payroll_insentif FOR EACH ROW EXECUTE FUNCTION jaga_slip_terbit();
