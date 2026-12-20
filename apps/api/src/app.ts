import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config';
import { errorHandler, notFound } from './core/errors';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS }));
  app.use(express.json({ limit: '1mb' }));
  app.get('/health', (_req, res) => res.json({ ok: true }));
  // modul domain didaftarkan di sini mulai Fase 1 (app.use('/api/auth', ...), dst.)
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
