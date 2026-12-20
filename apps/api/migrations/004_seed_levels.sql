INSERT INTO levels (program_id, nama, urutan, status)
SELECT p.id, v.nama, v.urutan, 'approved'
FROM programs p
JOIN (VALUES
  ('inggris', 'Beginner', 1), ('inggris', 'Elementary', 2), ('inggris', 'Intermediate', 3),
  ('inggris', 'Upper Intermediate', 4), ('inggris', 'Advanced', 5),
  ('coding', 'Dasar', 1), ('coding', 'Menengah', 2), ('coding', 'Lanjutan', 3),
  ('bimbel', 'Calistung', 1),
  ('bimbel', 'SD Kelas 1', 2), ('bimbel', 'SD Kelas 2', 3), ('bimbel', 'SD Kelas 3', 4),
  ('bimbel', 'SD Kelas 4', 5), ('bimbel', 'SD Kelas 5', 6), ('bimbel', 'SD Kelas 6', 7),
  ('bimbel', 'SMP Kelas 1', 8), ('bimbel', 'SMP Kelas 2', 9), ('bimbel', 'SMP Kelas 3', 10),
  ('bimbel', 'SMA Kelas 1', 11), ('bimbel', 'SMA Kelas 2', 12), ('bimbel', 'SMA Kelas 3', 13)
) AS v(code, nama, urutan) ON v.code = p.code;
