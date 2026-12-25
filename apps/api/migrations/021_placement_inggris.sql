-- Placement Test hanya untuk program Bahasa Inggris. Dinonaktifkan, bukan dihapus, karena siswa dan pendaftaran lama mungkin masih memakainya.
UPDATE levels SET status = 'inactive', updated_at = now()
 WHERE lower(nama) = 'placement test' AND program_id IN (SELECT id FROM programs WHERE code <> 'inggris');
