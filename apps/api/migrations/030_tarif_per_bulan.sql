-- Tarif biaya kursus disimpan sebagai harga per bulan menurut lamanya: 1 bulan (bulanan), 2-3 bulan (paket23), dan lebih dari 3 bulan (paket4plus).
-- Harga total paket dihitung aplikasi: harga per bulan dikali jumlah bulannya. Tagihan yang sudah dibuat tidak berubah.
ALTER TABLE tarif DROP CONSTRAINT tarif_tipe_check;
INSERT INTO tarif (program_id, level_id, tipe, harga, created_by)
  SELECT DISTINCT ON (program_id, level_id) program_id, level_id, 'paket23', round(harga / substr(tipe, 6)::numeric), created_by FROM tarif WHERE tipe IN ('paket2','paket3') ORDER BY program_id, level_id, tipe;
INSERT INTO tarif (program_id, level_id, tipe, harga, created_by)
  SELECT DISTINCT ON (program_id, level_id) program_id, level_id, 'paket4plus', round(harga / substr(tipe, 6)::numeric), created_by FROM tarif WHERE tipe IN ('paket4','paket5','paket6') ORDER BY program_id, level_id, tipe;
DELETE FROM tarif WHERE tipe IN ('paket2','paket3','paket4','paket5','paket6');
ALTER TABLE tarif ADD CONSTRAINT tarif_tipe_check CHECK (tipe IN ('bulanan','paket23','paket4plus','ujian'));

-- riwayat usulan lama tetap memakai jenis lama; yang masih menunggu berisi harga total, jadi dibatalkan
UPDATE tarif_usulan SET status = 'cancelled', reason = 'Tarif paket kini diisi per bulan', decided_at = now() WHERE status = 'pending' AND tipe LIKE 'paket%';
ALTER TABLE tarif_usulan DROP CONSTRAINT tarif_usulan_tipe_check, ADD CONSTRAINT tarif_usulan_tipe_check CHECK (tipe IN ('bulanan','paket2','paket3','paket4','paket5','paket6','paket23','paket4plus','ujian'));
