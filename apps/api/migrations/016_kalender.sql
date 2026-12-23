-- Kalender: libur dan kegiatan akademik yang diisi staf. Pertemuan kelas TIDAK disalin ke sini, melainkan
-- dibaca dari tabel jadwal saat kalender dibuka; pertemuan pada tanggal libur ditandai tidak masuk.
-- audiens: publik (semua orang, termasuk yang belum login) | siswa (siswa dan staf) | staf (hanya akun portal)
CREATE TABLE kegiatan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  judul text NOT NULL,
  jenis text NOT NULL CHECK (jenis IN ('libur','kegiatan')),
  tanggal_mulai date NOT NULL,
  tanggal_selesai date NOT NULL,
  keterangan text,
  audiens text NOT NULL DEFAULT 'siswa' CHECK (audiens IN ('publik','siswa','staf')),
  aktif boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (tanggal_selesai >= tanggal_mulai),
  CHECK (jenis <> 'libur' OR audiens <> 'staf')
);
CREATE INDEX kegiatan_tanggal_idx ON kegiatan (tanggal_mulai, tanggal_selesai);
