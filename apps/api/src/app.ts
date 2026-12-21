import './core/zod-id';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config';
import type { Db } from './core/db';
import { errorHandler, notFound } from './core/errors';
import { accessRoutes } from './modules/access/routes';
import { auditRoutes } from './modules/audit/routes';
import { authRoutes } from './modules/auth/routes';
import { pesanRoutes } from './modules/pesan/routes';
import { perubahanRoutes } from './modules/siswa/perubahan';
import { raportRoutes } from './modules/raport/routes';
import { dashboardRoutes } from './modules/dashboard/routes';
import { keuanganRoutes } from './modules/keuangan/routes';
import { akademikRoutes } from './modules/akademik/routes';
import { publicRoutes, registrasiRoutes } from './modules/siswa/registrasi';
import { siswaRoutes } from './modules/siswa/routes';
import { approvalRoutes, masterRoutes } from './modules/master/routes';

export function createApp({ db }: { db: Db }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY ?? (env.NODE_ENV === 'production' ? 1 : 0));
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
  app.use(express.json({ limit: '4mb' }));
  app.use(cookieParser());
  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes(db));
  app.use('/api/access', accessRoutes(db));
  app.use('/api/audit', auditRoutes(db));
  app.use('/api/master', masterRoutes(db));
  app.use('/api/approvals', approvalRoutes(db));
  app.use('/api/public', publicRoutes(db));
  app.use('/api/registrasi', registrasiRoutes(db));
  app.use('/api/siswa', siswaRoutes(db));
  app.use('/api/akademik', akademikRoutes(db));
  app.use('/api/keuangan', keuanganRoutes(db));
  app.use('/api/raport', raportRoutes(db));
  app.use('/api/dashboard', dashboardRoutes(db));
  app.use('/api/pesan', pesanRoutes(db));
  app.use('/api/siswa-perubahan', perubahanRoutes(db));
  // modul domain berikutnya didaftarkan di sini (siswa, guru, jadwal, ...)
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
