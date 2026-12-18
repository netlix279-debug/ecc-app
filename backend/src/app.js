import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import { api } from './routes.js';
import { school } from './school.js';

export const app = express();
app.set('trust proxy', 1);
app.use(cors({ origin: (process.env.CORS_ORIGINS || '').split(',').filter(Boolean), credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.get(['/health', '/api/health'], (_, res) => res.json({ ok: true }));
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
  if (!process.env.DATABASE_URL || !process.env.JWT_SECRET)
    return res.status(500).json({ message: 'Server belum dikonfigurasi: isi DATABASE_URL dan JWT_SECRET.' });
  console.error(err);
  res.status(500).json({ message: 'Terjadi kesalahan pada server.' });
});
