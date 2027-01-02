-- Email siswa boleh sama, mis. kakak dan adik memakai email wali (keputusan pemilik). Email untuk masuk tetap unik di tabel users.
DROP INDEX siswa_email_uq;
CREATE INDEX siswa_email_idx ON siswa (lower(email));
