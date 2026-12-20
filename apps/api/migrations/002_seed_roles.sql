INSERT INTO roles (code, name) VALUES
  ('SA', 'Super Admin'),
  ('Admin', 'Admin'),
  ('Guru', 'Guru'),
  ('Staff', 'Staff'),
  ('Principal', 'Principal'),
  ('Siswa', 'Siswa')
ON CONFLICT (code) DO NOTHING;
