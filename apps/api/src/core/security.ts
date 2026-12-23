import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config';

export const hashPassword = (password: string) => bcrypt.hash(password, env.BCRYPT_COST);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);
/** Hash dibuat dengan tingkat pengacakan lain dari yang berlaku sekarang. */
export const perluHashUlang = (hash: string) => bcrypt.getRounds(hash) !== env.BCRYPT_COST;

export const signAccessToken = (userId: string, sesiId: string) =>
  jwt.sign({ sub: userId, sid: sesiId }, env.JWT_SECRET, { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS });

export function verifyAccessToken(token: string): { userId: string; sesiId: string } | null {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET);
    return typeof payload === 'object' && typeof payload.sub === 'string' && typeof payload.sid === 'string' ? { userId: payload.sub, sesiId: payload.sid } : null;
  } catch {
    return null;
  }
}

/** Tanda "perangkat ini pernah berhasil masuk" untuk daftar email tertentu. Hanya memengaruhi batas percobaan login, tidak memberi akses apa pun. */
export interface Perangkat { id: string; email: string[] }
export const signPerangkat = (p: Perangkat, hari: number) => jwt.sign({ perangkat: p.id, email: p.email }, env.JWT_SECRET, { expiresIn: `${hari}d` });
export function verifyPerangkat(token: string | undefined): Perangkat | null {
  try {
    const p = token ? jwt.verify(token, env.JWT_SECRET) : null;
    return p && typeof p === 'object' && typeof p.perangkat === 'string' && Array.isArray(p.email) ? { id: p.perangkat, email: p.email.map(String) } : null;
  } catch {
    return null;
  }
}

export const newRefreshToken = () => randomBytes(32).toString('base64url');
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
