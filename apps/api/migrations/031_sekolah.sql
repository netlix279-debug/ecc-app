-- Daftar sekolah untuk formulir pendaftaran. Data siswa tetap menyimpan nama sekolahnya; ejaan resminya mengikuti daftar ini.
-- sekolah_kunci menyamakan ejaan: "SMP Negeri 53  Jakarta" = "SMPN 53 Jakarta", "Al-Anwariyah" = "al anwariyah".
-- Aturannya harus sama dengan kunciSekolah di packages/shared/src/sekolah.ts.
CREATE FUNCTION sekolah_kunci(nama text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(btrim(regexp_replace(lower(coalesce(nama, '')), '[^a-z0-9]+', ' ', 'g')), '(^| )(sd|smp|sma|smk|ma|mi|mts) (negeri|n)( |$)', '\1\2n\4', 'g')
$$;

CREATE TABLE sekolah (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama text NOT NULL CHECK (length(btrim(nama)) BETWEEN 3 AND 120),
  jenjang text NOT NULL CHECK (jenjang IN ('TK','SD','MI','SMP','MTs','SMA','SMK','MA','Kampus')),
  aktif boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX sekolah_nama_unik ON sekolah (sekolah_kunci(nama));

INSERT INTO sekolah (nama, jenjang) SELECT 'SDN Cilincing ' || lpad(n::text, 2, '0') || ' Pagi', 'SD' FROM generate_series(1, 10) n;
INSERT INTO sekolah (nama, jenjang) SELECT 'SMPN ' || n || ' Jakarta', 'SMP' FROM unnest(ARRAY[53,121,136,143,162,173,200,244,266]) n;
INSERT INTO sekolah (nama, jenjang) SELECT 'SMAN ' || n || ' Jakarta', 'SMA' FROM unnest(ARRAY[52,73,75,92,115]) n;
INSERT INTO sekolah (nama, jenjang) VALUES
  ('MTsN 5 Jakarta','MTs'), ('MTsN 38 Jakarta','MTs'), ('MTs Al-Anwariyah','MTs'), ('MTs Al Kautsar','MTs'), ('MTs Al Mubasyirin','MTs'),
  ('SMA Hang Tuah 1 Jakarta','SMA'), ('SMA Al-Khairiyah','SMA'), ('SMA Dharma Putra','SMA'),
  ('SMKN 4 Jakarta','SMK'), ('SMKN 49 Jakarta','SMK'), ('SMK Muhammadiyah 12 Jakarta','SMK'), ('SMK PGRI 11 Jakarta','SMK'), ('SMK Pelayaran Jakarta','SMK'),
  ('MAN 5 Jakarta','MA'), ('MAN 21 Jakarta','MA'), ('MA Tahfizh Baitul Huda','MA'), ('MA Al Wathoniyah 14','MA'), ('MA Al Wathoniyah 43','MA');

-- Kelas kini dipilih (Kelas 1 sampai 12). Tulisan lama yang jelas artinya disamakan, misalnya "5 SD" dan "2 SMA"; yang lain dibiarkan.
CREATE FUNCTION pg_temp.kelas_baku(k text) RETURNS text LANGUAGE sql AS $$
  SELECT CASE
    WHEN t ~ '^(kelas )?([1-9]|1[0-2])$' THEN 'Kelas ' || a
    WHEN t ~ '^(kelas )?[1-6] (sd|mi)$' THEN 'Kelas ' || a
    WHEN t ~ '^(kelas )?[7-9] (smp|mts)$' OR t ~ '^(kelas )?1[0-2] (sma|smk|ma)$' THEN 'Kelas ' || a
    WHEN t ~ '^(kelas )?[1-3] (smp|mts)$' THEN 'Kelas ' || (a::int + 6)
    WHEN t ~ '^(kelas )?[1-3] (sma|smk|ma)$' THEN 'Kelas ' || (a::int + 9)
    ELSE k END
  FROM (SELECT lower(regexp_replace(btrim(k), '\s+', ' ', 'g')) AS t, substring(k from '\d+') AS a) x
$$;
UPDATE siswa SET kelas_sekolah = pg_temp.kelas_baku(kelas_sekolah) WHERE kelas_sekolah IS DISTINCT FROM pg_temp.kelas_baku(kelas_sekolah);
UPDATE registrasi SET kelas_sekolah = pg_temp.kelas_baku(kelas_sekolah) WHERE kelas_sekolah IS DISTINCT FROM pg_temp.kelas_baku(kelas_sekolah);
UPDATE siswa s SET sekolah = d.nama FROM sekolah d WHERE sekolah_kunci(s.sekolah) = sekolah_kunci(d.nama) AND s.sekolah <> d.nama;
UPDATE registrasi r SET sekolah = d.nama FROM sekolah d WHERE sekolah_kunci(r.sekolah) = sekolah_kunci(d.nama) AND r.sekolah <> d.nama;

-- Isian kecamatan dihapus dari semua halaman (keputusan pemilik). Kolomnya dibiarkan supaya data lama tidak hilang; pengajuan yang menunggu dibersihkan.
UPDATE siswa_perubahan SET payload = payload - 'kecamatan' WHERE status = 'pending' AND payload ? 'kecamatan';
UPDATE siswa_perubahan SET status = 'cancelled', reason = 'Isian kecamatan tidak dipakai lagi' WHERE status = 'pending' AND payload = '{}'::jsonb;
