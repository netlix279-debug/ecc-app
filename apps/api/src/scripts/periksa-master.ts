import 'dotenv/config';
import { env } from '../config';
import { createPool, pgDb } from '../core/db';
import { rahasiakanDatabase } from './galat';
import { DUMMY_DOMAIN } from './dummy';

/** Hanya membaca. Mencetak jumlah data yang terhubung ke level, buku, dan tarif; tanpa nama orang, karena log Actions bisa dibaca siapa saja. */
if (!env.DATABASE_URL) throw new Error('Isi DATABASE_URL di apps/api/.env');
rahasiakanDatabase(env.DATABASE_URL);
const pool = createPool(env.DATABASE_URL);
const db = pgDb(pool);
const contoh = `email LIKE '%${DUMMY_DOMAIN}'`;
console.log('Jumlah data:', (await db.query(`SELECT
  (SELECT count(*)::int FROM siswa WHERE ${contoh}) AS siswa_contoh, (SELECT count(*)::int FROM siswa WHERE NOT (${contoh})) AS siswa_lain,
  (SELECT count(*)::int FROM registrasi WHERE status IN ('pending','needs_revision')) AS pendaftaran_terbuka, (SELECT count(*)::int FROM registrasi) AS pendaftaran,
  (SELECT count(*)::int FROM tarif) AS tarif, (SELECT count(*)::int FROM tarif_usulan WHERE status = 'pending') AS usulan_tarif,
  (SELECT count(*)::int FROM buku WHERE created_by IS NULL) AS buku_contoh, (SELECT count(*)::int FROM buku WHERE created_by IS NOT NULL) AS buku_lain,
  (SELECT count(*)::int FROM jadwal WHERE created_by IS NULL) AS jadwal_contoh, (SELECT count(*)::int FROM jadwal WHERE created_by IS NOT NULL) AS jadwal_lain,
  (SELECT count(*)::int FROM tagihan WHERE buku_id IS NOT NULL) AS tagihan_buku, (SELECT count(*)::int FROM tagihan) AS tagihan, (SELECT count(*)::int FROM pembayaran) AS pembayaran,
  (SELECT count(*)::int FROM approval_requests WHERE status = 'pending' AND entity_type IN ('level','buku','jadwal')) AS persetujuan_terbuka`))[0]);
console.table(await db.query(`SELECT p.code AS program, l.nama AS level, l.status,
  (SELECT count(*)::int FROM enrollment x WHERE x.level_id = l.id AND x.status = 'active') AS siswa_aktif, (SELECT count(*)::int FROM enrollment x WHERE x.level_id = l.id AND x.status <> 'active') AS siswa_selesai,
  (SELECT count(*)::int FROM registrasi_program x WHERE x.level_id = l.id) AS pendaftaran, (SELECT count(*)::int FROM jadwal x WHERE x.level_id = l.id) AS jadwal,
  (SELECT count(*)::int FROM ujian x WHERE x.level_id = l.id) AS ujian, (SELECT count(*)::int FROM raport x WHERE x.level_id = l.id) AS raport,
  (SELECT count(*)::int FROM komponen_nilai x WHERE x.level_id = l.id) AS komponen, (SELECT count(*)::int FROM buku x WHERE x.level_id = l.id) AS buku, (SELECT count(*)::int FROM user_level x WHERE x.level_id = l.id) AS koordinator
  FROM levels l JOIN programs p ON p.id = l.program_id ORDER BY p.id, l.urutan`));
await pool.end();
