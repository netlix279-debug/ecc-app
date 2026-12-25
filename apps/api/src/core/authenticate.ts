import type { RequestHandler } from 'express';
import { AppError } from './errors';
import type { Db } from './db';
import { verifyAccessToken } from './security';
import { loadAuthUser } from '../modules/auth/service';

/**
 * Memverifikasi access token, lalu memuat role terbaru dari DB (perubahan role/status langsung berlaku).
 * Akun yang passwordnya dibuatkan orang lain hanya bisa memakai /api/auth sampai passwordnya diganti.
 */
export const authenticate = (db: Db): RequestHandler => async (req, _res, next) => {
  try {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const id = token ? verifyAccessToken(token) : null;
    const user = id ? await loadAuthUser(db, id) : null;
    if (!user) return next(new AppError(401, 'UNAUTHENTICATED', 'Belum login atau sesi berakhir.'));
    if (user.ganti_password && req.baseUrl !== '/api/auth') return next(new AppError(403, 'GANTI_PASSWORD', 'Ganti password Anda dulu sebelum melanjutkan.'));
    req.auth = { userId: user.id, roles: user.roles, program_ids: user.program_ids, level_ids: user.level_ids };
    next();
  } catch (e) {
    next(e);
  }
};
