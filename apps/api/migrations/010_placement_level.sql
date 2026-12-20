-- Level "Placement Test" per program, untuk calon siswa yang belum tahu levelnya.
-- Setelah tes penempatan, Admin memindahkan siswa ke level yang sesuai.
INSERT INTO levels (program_id, nama, urutan, status)
SELECT id, 'Placement Test', 0, 'approved' FROM programs
ON CONFLICT DO NOTHING;
