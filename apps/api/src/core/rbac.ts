import type { RequestHandler } from 'express';
import { can, type Action, type Module, type Role, type Scope } from '@ecc/shared';
import { AppError } from './errors';

export interface AuthContext { userId: string; roles: Role[] }

declare module 'express-serve-static-core' {
  interface Request { auth?: AuthContext; scope?: Scope }
}

/** Mulai Fase 1, `req.auth` diisi middleware authenticate. Scope dipakai service untuk membatasi data (own/kelas/all). */
export const authorize = (module: Module, action: Action): RequestHandler => (req, _res, next) => {
  if (!req.auth) return next(new AppError(401, 'UNAUTHENTICATED', 'Belum login.'));
  const scope = can(req.auth.roles, module, action);
  if (!scope) return next(new AppError(403, 'FORBIDDEN', 'Anda tidak memiliki akses.'));
  req.scope = scope;
  next();
};
