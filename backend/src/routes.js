import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from './db.js';
import { authenticate, authorize, signIn, signOut, loadUser } from './auth.js';

export const api = Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const EMAIL = /^\S+@\S+\.\S+$/;
const bad = (res, message) => res.status(400).json({ message });

// Hanya super_admin yang boleh memberi / mengubah akun ber-role super_admin.
async function roleGuard(actor, roleId) {
  const { rows: [r] } = await pool.query('SELECT name FROM roles WHERE id=$1', [roleId]);
  if (!r) return { code: 400, msg: 'Role tidak ditemukan.' };
  if (r.name === 'super_admin' && actor.role !== 'super_admin')
    return { code: 403, msg: 'Hanya super_admin yang dapat memberi role ini.' };
  return null;
}

/* ---------- Auth ---------- */
api.post('/auth/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const { rows: [u] } = await pool.query('SELECT id, password_hash, is_active FROM users WHERE email=$1', [email]);
  const ok = u && u.is_active && (await bcrypt.compare(String(req.body.password || ''), u.password_hash));
  if (!ok) return res.status(401).json({ message: 'Email atau password salah.' });
  signIn(res, u.id);
  res.json({ user: await loadUser(u.id) });
}));
api.post('/auth/logout', (req, res) => { signOut(res); res.status(204).end(); });
api.get('/auth/me', authenticate, (req, res) => res.json({ user: req.user }));

/* ---------- Profil sendiri (semua user yang login) ---------- */
api.patch('/me', authenticate, wrap(async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return bad(res, 'Nama wajib diisi.');
  await pool.query('UPDATE users SET name=$2, updated_at=now() WHERE id=$1', [req.user.id, name]);
  res.json({ user: await loadUser(req.user.id) });
}));
api.post('/me/password', authenticate, wrap(async (req, res) => {
  const { current, next } = req.body;
  if (String(next || '').length < 8) return bad(res, 'Password baru minimal 8 karakter.');
  const { rows: [u] } = await pool.query('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!(await bcrypt.compare(String(current || ''), u.password_hash))) return bad(res, 'Password saat ini salah.');
  await pool.query('UPDATE users SET password_hash=$2, updated_at=now() WHERE id=$1', [req.user.id, await bcrypt.hash(next, 12)]);
  res.status(204).end();
}));

/* ---------- Info sekolah ringkas (semua user yang login, mis. untuk Portal User) ---------- */
api.get('/school-info', authenticate, wrap(async (req, res) => {
  const { rows: [s] } = await pool.query(
    `SELECT p.name, p.address, p.phone, p.email, p.headmaster,
            (SELECT name || ' · Semester ' || semester FROM academic_years WHERE is_active LIMIT 1) AS active_year
       FROM school_profile p WHERE p.id=1`);
  res.json({ school: s || null });
}));

/* ---------- Dashboard ---------- */
api.get('/dashboard', authenticate, authorize('dashboard.view'), wrap(async (req, res) => {
  const { rows: [t] } = await pool.query(
    'SELECT count(*)::int AS total, count(*) FILTER (WHERE is_active)::int AS active FROM users');
  const { rows: byRole } = await pool.query(
    `SELECT r.name AS role, count(u.id)::int AS users
       FROM roles r LEFT JOIN users u ON u.role_id=r.id GROUP BY r.id ORDER BY r.id`);
  res.json({ ...t, byRole });
}));

/* ---------- Users ---------- */
api.get('/users', authenticate, authorize('users.read'), wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT u.id, u.name, u.email, u.is_active, u.created_at, r.id AS role_id, r.name AS role
       FROM users u JOIN roles r ON r.id=u.role_id ORDER BY u.id`);
  res.json({ users: rows });
}));

api.post('/users', authenticate, authorize('users.create'), wrap(async (req, res) => {
  const { name, email, password, role_id } = req.body;
  if (!String(name || '').trim() || !EMAIL.test(email || '') || String(password || '').length < 8 || !Number.isInteger(+role_id))
    return bad(res, 'Nama, email valid, password (min. 8 karakter), dan role wajib diisi.');
  const deny = await roleGuard(req.user, +role_id);
  if (deny) return res.status(deny.code).json({ message: deny.msg });
  const { rows: [u] } = await pool.query(
    'INSERT INTO users(name,email,password_hash,role_id) VALUES($1,$2,$3,$4) RETURNING id',
    [name.trim(), email.trim().toLowerCase(), await bcrypt.hash(password, 12), +role_id]);
  res.status(201).json({ id: u.id });
}));

api.patch('/users/:id', authenticate, authorize('users.update'), wrap(async (req, res) => {
  const id = +req.params.id;
  const b = req.body;
  const { rows: [t] } = await pool.query(
    'SELECT u.id, r.name AS role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1', [id]);
  if (!t) return res.status(404).json({ message: 'User tidak ditemukan.' });
  if (t.role === 'super_admin' && req.user.role !== 'super_admin')
    return res.status(403).json({ message: 'Hanya super_admin yang dapat mengubah akun ini.' });
  if (id === req.user.id && (b.is_active === false || (b.role_id !== undefined && +b.role_id !== req.user.role_id)))
    return bad(res, 'Tidak bisa menonaktifkan atau mengganti role akun sendiri.');
  if (b.role_id !== undefined) {
    const deny = await roleGuard(req.user, +b.role_id);
    if (deny) return res.status(deny.code).json({ message: deny.msg });
  }
  if (b.email !== undefined && !EMAIL.test(b.email)) return bad(res, 'Email tidak valid.');
  if (b.name !== undefined && !String(b.name).trim()) return bad(res, 'Nama wajib diisi.');
  if (b.password !== undefined && String(b.password).length < 8) return bad(res, 'Password minimal 8 karakter.');
  await pool.query(
    `UPDATE users SET name=COALESCE($2,name), email=COALESCE($3,email), role_id=COALESCE($4,role_id),
            is_active=COALESCE($5,is_active), password_hash=COALESCE($6,password_hash), updated_at=now()
      WHERE id=$1`,
    [id, b.name?.trim() ?? null, b.email?.trim().toLowerCase() ?? null, b.role_id !== undefined ? +b.role_id : null,
     b.is_active ?? null, b.password ? await bcrypt.hash(b.password, 12) : null]);
  res.status(204).end();
}));

api.delete('/users/:id', authenticate, authorize('users.delete'), wrap(async (req, res) => {
  const id = +req.params.id;
  if (id === req.user.id) return bad(res, 'Tidak bisa menghapus akun sendiri.');
  const { rows: [t] } = await pool.query(
    'SELECT r.name AS role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1', [id]);
  if (!t) return res.status(404).json({ message: 'User tidak ditemukan.' });
  if (t.role === 'super_admin' && req.user.role !== 'super_admin')
    return res.status(403).json({ message: 'Hanya super_admin yang dapat menghapus akun ini.' });
  await pool.query('DELETE FROM users WHERE id=$1', [id]);
  res.status(204).end();
}));

/* ---------- Roles & permissions ---------- */
api.get('/roles/options', authenticate, authorize('users.read'), wrap(async (req, res) => {
  const { rows } = await pool.query('SELECT id, name FROM roles ORDER BY id');
  res.json({ roles: rows });
}));

api.get('/roles', authenticate, authorize('roles.read'), wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT r.id, r.name, r.description,
            (SELECT count(*)::int FROM users u WHERE u.role_id=r.id) AS user_count,
            COALESCE((SELECT array_agg(permission_id) FROM role_permissions WHERE role_id=r.id), '{}') AS permission_ids
       FROM roles r ORDER BY r.id`);
  res.json({ roles: rows });
}));

api.get('/permissions', authenticate, authorize('roles.read'), wrap(async (req, res) => {
  const { rows } = await pool.query('SELECT id, code, description, module FROM permissions ORDER BY module, id');
  res.json({ permissions: rows });
}));

api.put('/roles/:id/permissions', authenticate, authorize('roles.manage'), wrap(async (req, res) => {
  const id = +req.params.id;
  const ids = Array.isArray(req.body.permissionIds) ? req.body.permissionIds.map(Number).filter(Number.isInteger) : null;
  if (!ids) return bad(res, 'permissionIds harus berupa array.');
  const { rows: [r] } = await pool.query('SELECT name FROM roles WHERE id=$1', [id]);
  if (!r) return res.status(404).json({ message: 'Role tidak ditemukan.' });
  if (r.name === 'super_admin') return bad(res, 'Permission super_admin tidak dapat diubah.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM role_permissions WHERE role_id=$1', [id]);
    await client.query(
      'INSERT INTO role_permissions(role_id, permission_id) SELECT $1, id FROM permissions WHERE id = ANY($2::int[])', [id, ids]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  res.status(204).end();
}));
