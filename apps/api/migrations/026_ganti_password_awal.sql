-- Password dibuatkan orang lain: pemilik akun wajib menggantinya saat pertama masuk. Akun yang sudah ada tidak terpengaruh.
ALTER TABLE users ADD COLUMN IF NOT EXISTS ganti_password boolean NOT NULL DEFAULT false;
