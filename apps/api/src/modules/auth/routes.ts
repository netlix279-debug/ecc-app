import { Router, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../../config';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError } from '../../core/errors';
import { h } from '../../core/http';
import { loadAuthUser, login, logout, refresh } from './service';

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
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: env.LOGIN_RATE_LIMIT_MAX, standardHeaders: true, legacyHeaders: false });

  r.post('/login', limiter, h(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const result = await login(db, email, password, req.ip);
    if (!result) throw new AppError(401, 'INVALID_CREDENTIALS', 'Email atau password salah.');
    setRefreshCookie(res, result.refreshToken);
    res.json({ accessToken: result.accessToken, user: result.user });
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
    res.json({ user: await loadAuthUser(db, req.auth!.userId) });
  }));

  return r;
}
