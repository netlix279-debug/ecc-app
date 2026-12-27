import './core/zod-id';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config';
import type { Db } from './core/db';
import { errorHandler, notFound } from './core/errors';
import { createRealtime } from './core/realtime';
import { accessRoutes } from './modules/access/routes';
import { auditRoutes } from './modules/audit/routes';
import { authRoutes } from './modules/auth/routes';
import { pesanRoutes } from './modules/pesan/routes';
import { perubahanRoutes } from './modules/siswa/perubahan';
import { raportRoutes } from './modules/raport/routes';
import { dashboardRoutes } from './modules/dashboard/routes';
import { keuanganRoutes } from './modules/keuangan/routes';
import { pengeluaranRoutes } from './modules/kas/pengeluaran';
import { tutupBukuRoutes } from './modules/kas/tutup';
import { opnameRoutes } from './modules/buku/opname';
import { pembelianRoutes } from './modules/buku/pembelian';
import { cutiRoutes } from './modules/cuti/routes';
import { alertRoutes } from './modules/alert/routes';
import { cariRoutes } from './modules/cari/routes';
import { kalenderRoutes } from './modules/kalender/routes';
import { payrollRoutes } from './modules/payroll/routes';
import { pertemuanRoutes } from './modules/pertemuan/routes';
import { akademikRoutes } from './modules/akademik/routes';
import { publicRoutes, registrasiRoutes } from './modules/siswa/registrasi';
import { sekolahRoutes } from './modules/sekolah/routes';
import { siswaRoutes } from './modules/siswa/routes';
import { approvalRoutes, masterRoutes } from './modules/master/routes';

export function createApp({ db, tahanMs }: { db: Db; tahanMs?: number }) {
  const app = express();
  app.disable('x-powered-by');
  // Pengunjung lewat beberapa proxy (Vercel, lalu Render), jadi alamat aslinya yang paling kiri di X-Forwarded-For, bukan proxy terakhir.
  // Alamat itu bisa dipalsukan oleh yang memanggil API langsung; karena itu batas login per akun (modules/auth/routes.ts) tidak bergantung padanya.
  app.set('trust proxy', (env.TRUST_PROXY ?? (env.NODE_ENV === 'production' ? 1 : 0)) > 0);
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
  app.use(express.json({ limit: '4mb' }));
  app.use(cookieParser());
  // data pribadi dan gaji tidak boleh tersimpan di browser, misalnya di komputer yang dipakai bersama
  app.use(['/api/auth', '/api/payroll', '/api/siswa', '/api/siswa-perubahan', '/api/registrasi', '/api/raport', '/api/access'], (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.get('/health', (_req, res) => res.json({ ok: true }));
  const realtime = createRealtime(db, tahanMs);
  app.use(realtime.catat);
  app.use('/api/realtime', realtime.rute());
  app.use('/api/auth', authRoutes(db));
  app.use('/api/access', accessRoutes(db));
  app.use('/api/audit', auditRoutes(db));
  app.use('/api/master', masterRoutes(db));
  app.use('/api/approvals', approvalRoutes(db));
  app.use('/api/public', publicRoutes(db));
  app.use('/api/registrasi', registrasiRoutes(db));
  app.use('/api/siswa', siswaRoutes(db));
  app.use('/api/sekolah', sekolahRoutes(db));
  app.use('/api/akademik', akademikRoutes(db));
  app.use('/api/keuangan', keuanganRoutes(db));
  app.use('/api/pengeluaran', pengeluaranRoutes(db));
  app.use('/api/payroll', payrollRoutes(db));
  app.use('/api/tutup-buku', tutupBukuRoutes(db));
  app.use('/api/opname-buku', opnameRoutes(db));
  app.use('/api/pembelian-buku', pembelianRoutes(db));
  app.use('/api/raport', raportRoutes(db));
  app.use('/api/dashboard', dashboardRoutes(db));
  app.use('/api/pesan', pesanRoutes(db));
  app.use('/api/siswa-perubahan', perubahanRoutes(db));
  app.use('/api/kalender', kalenderRoutes(db));
  app.use('/api/pertemuan', pertemuanRoutes(db));
  app.use('/api/cuti', cutiRoutes(db));
  app.use('/api/cari', cariRoutes(db));
  app.use('/api/alert', alertRoutes(db));
  // modul domain berikutnya didaftarkan di sini (siswa, guru, jadwal, ...)
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
