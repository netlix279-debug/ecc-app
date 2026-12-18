import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import { api } from './routes.js';
import { school } from './school.js';
import { db, pool } from './db.js';
import { ensureSetup } from './setup-lib.js';

export const app = express();
app.set('trust proxy', 1);
app.use(cors({ origin: (process.env.CORS_ORIGINS || '').split(',').filter(Boolean), credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
// Diagnostik deploy: cek env & koneksi DB tanpa membocorkan rahasia
app.get(['/health', '/api/health'], async (_, res) => {
  const out = { ok: true, dbEnv: db.key, jwtSecret: !!process.env.JWT_SECRET };
  if (!db.url) return res.status(500).json({ ...out, ok: false, db: 'Connection string Postgres tidak ditemukan di env.' });
  try {
    await ensureSetup();
    const { rows: [r] } = await pool.query(
      "SELECT count(*)::int AS users, count(*) FILTER (WHERE r.name='super_admin')::int AS super_admins FROM users u JOIN roles r ON r.id=u.role_id");
    res.json({ ...out, db: 'ok', ...r });
  } catch (e) {
    res.status(500).json({ ...out, ok: false, db: e.message });
  }
});

// Pastikan tabel & akun admin ada (sekali per instance), lalu lanjut ke route API
app.use('/api', (req, res, next) => {
  if (!db.url) return res.status(500).json({ message: 'Server belum dikonfigurasi: database (DATABASE_URL) belum diatur.' });
  ensureSetup().then(() => next(), (e) => {
    console.error('Setup database gagal:', e);
    res.status(503).json({ message: 'Database belum siap: ' + e.message });
  });
});
app.use('/api/school', school);
app.use('/api', api);
app.use('/api', (req, res) => res.status(404).json({ message: 'Endpoint tidak ditemukan.' }));

const PG_ERRORS = {
  23505: (e) => (e.constraint === 'users_email_key' ? 'Email sudah terdaftar.' : 'Data dengan nilai unik yang sama sudah ada.'),
  23503: (e) => (e.message.includes('update or delete')
    ? 'Data ini masih dipakai di data lain, hapus/pindahkan dulu data terkait.'
    : 'Data terkait (kelas/guru/mapel/dll.) tidak ditemukan.'),
  23514: () => 'Ada nilai yang tidak memenuhi aturan (mis. jam selesai sebelum jam mulai).',
  '22P02': () => 'Format data tidak valid.',
};
app.use((err, req, res, next) => {
  const pg = PG_ERRORS[err.code];
  if (pg) return res.status(err.code === '23505' ? 409 : 400).json({ message: pg(err) });
  if (!process.env.JWT_SECRET)
    return res.status(500).json({ message: 'Server belum dikonfigurasi: isi env JWT_SECRET di Vercel lalu redeploy.' });
  console.error(err);
  res.status(500).json({ message: 'Terjadi kesalahan pada server.' });
});
