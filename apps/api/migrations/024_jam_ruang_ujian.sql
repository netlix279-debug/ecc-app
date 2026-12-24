-- Jam dan ruang ujian atau try out. Data lama tanpa jam tetap berlaku dan tampil di kalender tanpa jam.
ALTER TABLE ujian ADD COLUMN jam_mulai time, ADD COLUMN jam_selesai time, ADD COLUMN ruang_id uuid REFERENCES ruang(id);
ALTER TABLE ujian ADD CONSTRAINT ujian_jam CHECK ((jam_mulai IS NULL) = (jam_selesai IS NULL) AND (jam_mulai IS NULL OR jam_selesai > jam_mulai)),
  ADD CONSTRAINT ujian_ruang_jam CHECK (ruang_id IS NULL OR jam_mulai IS NOT NULL);
CREATE INDEX ujian_tanggal_idx ON ujian (tanggal);
