import type { RequestHandler } from 'express';
import { scopesOf, type Action, type Module, type Role, type Scope } from '@ecc/shared';
import { AppError } from './errors';

export interface AuthContext { userId: string; roles: Role[]; program_ids: number[]; level_ids: string[] }

declare module 'express-serve-static-core' {
  interface Request { auth?: AuthContext; scope?: Scope; scopes?: Scope[] }
}

/** Mulai Fase 1, `req.auth` diisi middleware authenticate. `scopes` = semua cakupan yang dimiliki, `scope` = yang terluas; service membatasi data dengannya (core/scope.ts). */
export const authorize = (module: Module, action: Action): RequestHandler => (req, _res, next) => {
  if (!req.auth) return next(new AppError(401, 'UNAUTHENTICATED', 'Belum login.'));
  const scopes = scopesOf(req.auth.roles, module, action);
  if (!scopes.length) return next(new AppError(403, 'FORBIDDEN', 'Anda tidak memiliki akses.'));
  req.scopes = scopes;
  req.scope = scopes[0];
  next();
};
