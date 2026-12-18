import jwt from 'jsonwebtoken';
import { pool } from './db.js';

const COOKIE = 'ecc_token';

export const signIn = (res, id) => {
  const token = jwt.sign({ sub: id }, process.env.JWT_SECRET, { expiresIn: '8h' });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 8 * 3600 * 1000,
  });
};
export const signOut = (res) => res.clearCookie(COOKIE);

// Role & permission dibaca dari DB di setiap request, jadi perubahan RBAC langsung berlaku.
export async function loadUser(id) {
  const { rows } = await pool.query(
    `SELECT u.id, u.name, u.email, u.is_active, u.avatar_url, r.id AS role_id, r.name AS role,
            COALESCE(array_agg(p.code) FILTER (WHERE p.code IS NOT NULL), '{}') AS permissions
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id
      WHERE u.id = $1
      GROUP BY u.id, r.id`,
    [id]
  );
  return rows[0];
}

export async function authenticate(req, res, next) {
  let user;
  try {
    const token = req.cookies?.[COOKIE];
    if (!token) return res.status(401).json({ message: 'Belum login.' });
    const { sub } = jwt.verify(token, process.env.JWT_SECRET);
    user = await loadUser(sub);
  } catch {
    return res.status(401).json({ message: 'Sesi tidak valid.' });
  }
  if (!user || !user.is_active) return res.status(401).json({ message: 'Sesi tidak valid.' });
  req.user = user;
  next();
}

// authorize('users.read', ...) -> semua permission harus dimiliki
export const authorize = (...codes) => (req, res, next) =>
  codes.every((c) => req.user.permissions.includes(c))
    ? next()
    : res.status(403).json({ message: 'Anda tidak memiliki akses.' });
