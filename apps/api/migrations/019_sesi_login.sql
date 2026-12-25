-- Satu sesi login = satu `sesi_id`, diteruskan setiap kali refresh token dirotasi. Access token membawa id ini, jadi berakhir bersama sesinya.
ALTER TABLE refresh_tokens ADD COLUMN sesi_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE INDEX refresh_tokens_sesi_idx ON refresh_tokens (sesi_id) WHERE revoked_at IS NULL;
