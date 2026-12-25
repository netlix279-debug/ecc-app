import { CUTI_MAKS_BULAN } from '@ecc/shared';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { env } from '../../config';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { batasi } from '../../core/limit';
import { verifyPassword } from '../../core/security';
import { emailId } from '../../core/validators';
import { completeReset, requestReset } from './reset';
import { changePassword, loadProfil, login, logout, refresh, startSession, updateProfile } from './service';

const COOKIE = 'ecc_rt';
const cookieOptions = () => ({
  httpOnly: true,
  secure: env.NODE_ENV === 'production' || env.COOKIE_SAMESITE === 'none',
  sameSite: env.COOKIE_SAMESITE,
  path: '/api/auth',
});
const setRefreshCookie = (res: Response, token: string) =>
  res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86_400_000 });

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

export function authRoutes(db: Db) {
  const r = Router();
  // Yang dihitung hanya password salah, per akun: satu orang yang salah ketik tidak mengunci orang lain di jaringan yang sama.
  // Batas per IP yang lebih longgar menahan percobaan ke banyak akun sekaligus.
  const max = env.LOGIN_RATE_LIMIT_MAX;
  const salah = (status: number) => (res: Response) => res.statusCode === status;
  const akunLogin = (req: Request) => `${req.ip}|${String(req.body?.email ?? '').trim().toLowerCase().slice(0, 200)}`;
  const loginLimiter = [batasi({ limit: max * 10, gagal: salah(401) }), batasi({ limit: max, key: akunLogin, gagal: salah(401) })];
  const passwordLimiter = batasi({ limit: max, key: (req) => req.auth!.userId, gagal: salah(400) });

  r.post('/login', loginLimiter, h(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const result = await login(db, email, password, req.ip);
    if (!result) {
      // Pendaftar yang belum disetujui belum punya akun. Pesan khusus hanya diberikan bila password yang diketik cocok dengan pendaftarannya,
      // sehingga email orang lain tidak bisa ditebak statusnya.
      const [reg] = await db.query<{ status: string; password_hash: string | null }>(
        `SELECT status, password_hash FROM registrasi WHERE lower(email) = lower($1) AND status IN ('pending','needs_revision','rejected') AND password_hash IS NOT NULL ORDER BY created_at DESC LIMIT 1`, [email]);
      if (reg && (await verifyPassword(password, reg.password_hash!))) {
        if (reg.status === 'rejected') throw new AppError(403, 'REGISTRATION_REJECTED', 'Pendaftaran Anda tidak disetujui, jadi akun belum dibuat. Silakan hubungi admin.');
        throw new AppError(403, 'REGISTRATION_PENDING', 'Pendaftaran Anda belum disetujui. Anda bisa masuk setelah admin menyetujui pendaftaran. Cek perkembangannya di halaman Cek status.');
      }
      const [cuti] = await db.query<{ password_hash: string }>(
        `SELECT u.password_hash FROM users u JOIN siswa s ON s.user_id = u.id JOIN cuti_siswa c ON c.siswa_id = s.id AND c.nonaktif_at IS NOT NULL AND c.daftar_ulang_at IS NULL
          WHERE lower(u.email) = lower($1) AND u.deleted_at IS NULL AND u.status = 'inactive' LIMIT 1`, [email]);
      if (cuti && (await verifyPassword(password, cuti.password_hash)))
        throw new AppError(403, 'CUTI_LEWAT', `Akun Anda nonaktif karena cuti lebih dari ${CUTI_MAKS_BULAN} bulan. Hubungi admin untuk membayar pendaftaran lagi, lalu akun ini aktif kembali.`);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Email atau password salah.');
    }
    setRefreshCookie(res, result.refreshToken);
    res.json({ accessToken: result.accessToken, user: result.user });
  }));

  const resetLimiter = batasi({ limit: max });
  r.post('/forgot', resetLimiter, h(async (req, res) => {
    const { email } = z.object({ email: emailId }).strict().parse(req.body);
    await requestReset(db, email, req.ip);
    res.status(204).end();
  }));
  r.post('/reset', resetLimiter, h(async (req, res) => {
    const { token, password } = z.object({ token: z.string().min(1).max(200), password: z.string().min(8).max(72) }).strict().parse(req.body);
    const { portal } = await completeReset(db, token, password, req.ip);
    // Tautan reset dibuka di portal. Untuk siswa, sertakan alamat web (asal lain di CORS_ORIGINS) agar bisa langsung ke halaman masuknya.
    const lain = env.CORS_ORIGINS.filter((o) => o !== req.headers.origin);
    res.json({ portal, ...(!portal && req.headers.origin && lain.length === 1 ? { masuk: `${lain[0]!.replace(/\/$/, '')}/masuk` } : {}) });
  }));

  r.post('/refresh', h(async (req, res) => {
    const token = req.cookies?.[COOKIE] as string | undefined;
    const result = token ? await refresh(db, token, req.ip) : null;
    if (!result) {
      res.clearCookie(COOKIE, cookieOptions());
      throw new AppError(401, 'UNAUTHENTICATED', 'Sesi berakhir, silakan login lagi.');
    }
    setRefreshCookie(res, result.refreshToken);
    res.json({ accessToken: result.accessToken, user: result.user });
  }));

  r.post('/logout', h(async (req, res) => {
    const token = req.cookies?.[COOKIE] as string | undefined;
    if (token) await logout(db, token, req.ip);
    res.clearCookie(COOKIE, cookieOptions());
    res.status(204).end();
  }));

  r.get('/me', authenticate(db), h(async (req, res) => {
    res.json({ user: await loadProfil(db, req.auth!.userId) });
  }));

  r.patch('/me', authenticate(db), h(async (req, res) => {
    const { name } = z.object({ name: z.string().trim().min(1).max(120) }).strict().parse(req.body);
    await updateProfile(db, req.auth!.userId, name, req.ip);
    res.json({ user: await loadProfil(db, req.auth!.userId) });
  }));

  r.post('/password', authenticate(db), passwordLimiter, h(async (req, res) => {
    const { current, next } = z.object({ current: z.string().min(1), next: z.string().min(8).max(72) }).strict().parse(req.body);
    if (next === current) throw invalid('Password baru harus berbeda dari password saat ini.', 'next');
    if (!(await changePassword(db, req.auth!.userId, current, next, req.ip)))
      throw new AppError(400, 'WRONG_PASSWORD', 'Password saat ini salah.');
    const session = await startSession(db, req.auth!.userId);
    if (!session) throw new AppError(401, 'UNAUTHENTICATED', 'Sesi berakhir, silakan login lagi.');
    setRefreshCookie(res, session.refreshToken);
    res.json({ accessToken: session.accessToken, user: session.user });
  }));

  return r;
}
