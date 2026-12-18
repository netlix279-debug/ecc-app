import 'dotenv/config';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import { pool } from './db.js';

// [kode, deskripsi, modul]  -> tambahkan permission modul baru di sini
const PERMS = [
  ['portal.access', 'Masuk Portal Admin', 'Portal'],
  ['dashboard.view', 'Lihat dashboard', 'Dashboard'],
  ['users.read', 'Lihat daftar user', 'Users'],
  ['users.create', 'Tambah user', 'Users'],
  ['users.update', 'Ubah user', 'Users'],
  ['users.delete', 'Hapus user', 'Users'],
  ['roles.read', 'Lihat role & permission', 'Roles'],
  ['roles.manage', 'Atur permission role', 'Roles'],
  ['settings.manage', 'Kelola pengaturan', 'System'],
  ['audit.read', 'Lihat audit log', 'System'],
];
const all = PERMS.map((p) => p[0]);
const ROLES = {
  super_admin: ['Akses penuh', all],
  admin: ['Administrator', all.filter((c) => c !== 'roles.manage')],
  staff: ['Staf portal admin (read-only)', ['portal.access', 'dashboard.view', 'users.read']],
  user: ['Pengguna portal user', []],
};

await pool.query(fs.readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8'));
for (const [code, description, module] of PERMS)
  await pool.query(
    'INSERT INTO permissions(code,description,module) VALUES($1,$2,$3) ON CONFLICT (code) DO UPDATE SET description=$2, module=$3',
    [code, description, module]);

for (const [name, [description, defaults]] of Object.entries(ROLES)) {
  const { rows: created } = await pool.query(
    'INSERT INTO roles(name,description,is_system) VALUES($1,$2,true) ON CONFLICT (name) DO NOTHING RETURNING id', [name, description]);
  const { rows: [r] } = await pool.query('SELECT id FROM roles WHERE name=$1', [name]);
  // super_admin selalu sinkron; role lain hanya diberi default saat pertama dibuat
  const grant = name === 'super_admin' || created.length ? defaults : [];
  for (const code of grant)
    await pool.query(
      'INSERT INTO role_permissions(role_id, permission_id) SELECT $1::int, id FROM permissions WHERE code=$2 ON CONFLICT DO NOTHING', [r.id, code]);
}

const email = (process.env.SEED_ADMIN_EMAIL || 'admin@ecc.local').toLowerCase();
const { rows: [exists] } = await pool.query('SELECT 1 FROM users WHERE email=$1', [email]);
if (!exists) {
  await pool.query(
    'INSERT INTO users(name,email,password_hash,role_id) VALUES($1,$2,$3,(SELECT id FROM roles WHERE name=$4))',
    ['Super Admin', email, await bcrypt.hash(process.env.SEED_ADMIN_PASSWORD || 'ChangeMe123!', 12), 'super_admin']);
  console.log('Akun super_admin dibuat:', email, '- segera ganti password-nya.');
}
console.log('Setup database selesai.');
await pool.end();
