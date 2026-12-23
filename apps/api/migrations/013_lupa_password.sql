-- Lupa password portal: paling banyak satu baris per akun.
-- requested_at terisi = permintaan menunggu Admin/SA; token_hash terisi = tautan reset sekali pakai yang masih beredar.
CREATE TABLE password_reset (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  requested_at timestamptz,
  token_hash text UNIQUE,
  expires_at timestamptz,
  CHECK ((token_hash IS NULL) = (expires_at IS NULL))
);
