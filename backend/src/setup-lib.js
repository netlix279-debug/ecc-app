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
  // Manajemen Sekolah
  ['school.read', 'Lihat profil sekolah, tahun ajaran & kelas', 'Sekolah'],
  ['school.manage', 'Kelola profil sekolah, tahun ajaran & kelas', 'Sekolah'],
  ['students.read', 'Lihat data siswa', 'Sekolah'],
  ['students.manage', 'Kelola data siswa', 'Sekolah'],
  ['teachers.read', 'Lihat data guru', 'Sekolah'],
  ['teachers.manage', 'Kelola data guru', 'Sekolah'],
  ['subjects.read', 'Lihat mapel, pengampu & jadwal', 'Sekolah'],
  ['subjects.manage', 'Kelola mapel, pengampu & jadwal', 'Sekolah'],
  ['attendance.read', 'Lihat absensi', 'Sekolah'],
  ['attendance.manage', 'Input absensi', 'Sekolah'],
  ['grades.read', 'Lihat nilai', 'Sekolah'],
  ['grades.manage', 'Input nilai', 'Sekolah'],
];
const all = PERMS.map((p) => p[0]);
const schoolRead = ['school.read', 'students.read', 'teachers.read', 'subjects.read', 'attendance.read', 'grades.read'];
const ROLES = {
  super_admin: ['Akses penuh', all],
  admin: ['Administrator', all.filter((c) => c !== 'roles.manage')],
  staff: ['Staf portal admin (read-only)', ['portal.access', 'dashboard.view', 'users.read', ...schoolRead]],
  guru: ['Guru: lihat data sekolah, input absensi & nilai',
    ['portal.access', 'dashboard.view', ...schoolRead, 'attendance.manage', 'grades.manage']],
  user: ['Pengguna portal user', []],
};


// Naikkan angka ini setiap kali PERMS/ROLES/schema berubah, agar instance yang berjalan
// otomatis menjalankan ulang setup pada request pertama.
export const SETUP_VERSION = 2;

/** Buat/migrasi tabel, sinkron permission & role, dan seed super_admin. Idempoten & aman paralel. */
export async function runSetup(log = console.log) {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(727001)'); // cegah dua instance setup bersamaan
    await client.query(fs.readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8'));

    const newPerms = new Set();
    for (const [code, description, module] of PERMS) {
      const { rows } = await client.query(
        `INSERT INTO permissions(code,description,module) VALUES($1,$2,$3)
         ON CONFLICT (code) DO UPDATE SET description=$2, module=$3
         RETURNING (xmax = 0) AS inserted`,
        [code, description, module]);
      if (rows[0].inserted) newPerms.add(code);
    }

    const grantTo = (roleId, code) => client.query(
      'INSERT INTO role_permissions(role_id, permission_id) SELECT $1::int, id FROM permissions WHERE code=$2 ON CONFLICT DO NOTHING',
      [roleId, code]);

    for (const [name, [description, defaults]] of Object.entries(ROLES)) {
      const { rows: created } = await client.query(
        'INSERT INTO roles(name,description,is_system) VALUES($1,$2,true) ON CONFLICT (name) DO NOTHING RETURNING id', [name, description]);
      const { rows: [r] } = await client.query('SELECT id FROM roles WHERE name=$1', [name]);
      // super_admin selalu sinkron; role baru dapat semua default-nya;
      // role lama hanya diberi permission yang baru ditambahkan (setelan yang sudah diubah admin tidak ditimpa).
      const grant = name === 'super_admin' || created.length ? defaults : defaults.filter((c) => newPerms.has(c));
      for (const code of grant) await grantTo(r.id, code);
    }

    const email = (process.env.SEED_ADMIN_EMAIL || 'admin@ecc.local').toLowerCase();
    const { rows: [exists] } = await client.query('SELECT 1 FROM users WHERE email=$1', [email]);
    if (!exists) {
      await client.query(
        'INSERT INTO users(name,email,password_hash,role_id) VALUES($1,$2,$3,(SELECT id FROM roles WHERE name=$4))',
        ['Super Admin', email, await bcrypt.hash(process.env.SEED_ADMIN_PASSWORD || 'ChangeMe123!', 12), 'super_admin']);
      log('Akun super_admin dibuat:', email, '- segera ganti password-nya.');
    }
    await client.query(`INSERT INTO app_meta(key,value) VALUES('setup_version',$1)
                        ON CONFLICT (key) DO UPDATE SET value=$1`, [String(SETUP_VERSION)]);
    log('Setup database selesai.');
  } finally {
    await client.query('SELECT pg_advisory_unlock(727001)').catch(() => {});
    client.release();
  }
}

let pending = null;
/** Dipanggil di awal request API: jalankan setup sekali per instance bila DB belum sesuai versi. */
export function ensureSetup() {
  pending ||= (async () => {
    const { rows: [t] } = await pool.query(`SELECT to_regclass('public.app_meta') IS NOT NULL AS ok`);
    const v = t.ok ? (await pool.query(`SELECT value FROM app_meta WHERE key='setup_version'`)).rows[0]?.value : null;
    if (v !== String(SETUP_VERSION)) await runSetup((...a) => console.log('[setup]', ...a));
  })().catch((e) => { pending = null; throw e; });
  return pending;
}
