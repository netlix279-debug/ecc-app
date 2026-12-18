import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import { api } from './routes.js';

if (!process.env.DATABASE_URL || !process.env.JWT_SECRET) {
  console.error('Isi DATABASE_URL dan JWT_SECRET di backend/.env');
  process.exit(1);
}

const app = express();
app.use(cors({ origin: (process.env.CORS_ORIGINS || '').split(',').filter(Boolean), credentials: true }));
app.use(express.json());
app.use(cookieParser());
app.get('/health', (_, res) => res.json({ ok: true }));
app.use('/api', api);
app.use((err, req, res, next) => {
  if (err.code === '23505') return res.status(409).json({ message: 'Email sudah terdaftar.' });
  console.error(err);
  res.status(500).json({ message: 'Terjadi kesalahan pada server.' });
});
app.listen(process.env.PORT || 4000, () => console.log('API berjalan di port', process.env.PORT || 4000));
