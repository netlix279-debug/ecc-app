-- Kelas privat menjadi level tersendiri, untuk sekarang hanya di Bahasa Inggris (keputusan pemilik).
ALTER TABLE levels ADD COLUMN privat boolean NOT NULL DEFAULT false;

INSERT INTO levels (program_id, nama, urutan, privat, status)
  SELECT id, 'Private', 99, true, 'approved' FROM programs WHERE code = 'inggris'
  ON CONFLICT (program_id, lower(nama)) DO UPDATE SET privat = true, status = 'approved';

-- Siswa dan jadwal di level privat selalu bertanda privat; keluar dari level itu berarti kembali ke kelas biasa.
-- Tanda privat di level biasa (dari sebelum migrasi ini) dibiarkan supaya siswanya tidak berubah tagihannya.
CREATE FUNCTION ikut_level_privat() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT privat FROM levels WHERE id = NEW.level_id) THEN NEW.privat := true;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.level_id <> OLD.level_id AND (SELECT privat FROM levels WHERE id = OLD.level_id) THEN NEW.privat := false; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER enrollment_level_privat BEFORE INSERT OR UPDATE OF level_id, privat ON enrollment FOR EACH ROW EXECUTE FUNCTION ikut_level_privat();
CREATE TRIGGER jadwal_level_privat BEFORE INSERT OR UPDATE OF level_id, privat ON jadwal FOR EACH ROW EXECUTE FUNCTION ikut_level_privat();
