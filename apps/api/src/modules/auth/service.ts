import { randomUUID } from 'node:crypto';
import { JENIS_UJIAN_PROGRAM, scopesOf, type JenisUjian, type Role } from '@ecc/shared';
import { env } from '../../config';
import { audit } from '../../core/audit';
import type { Db } from '../../core/db';
import { hashPassword, newRefreshToken, perluHashUlang, sha256, signAccessToken, verifyPassword } from '../../core/security';

export interface AuthUser {
  id: string; name: string; email: string; roles: Role[];
  /** hanya berisi bila akun memegang peran koordinatornya */
  program_ids: number[]; level_ids: string[];
  /** password masih buatan orang lain */
  ganti_password: boolean;
}

/** `sesiId` = hanya bila sesi login itu masih berlaku. */
export async function loadAuthUser(db: Db, id: string, sesiId?: string): Promise<AuthUser | null> {
  const rows = await db.query<AuthUser>(
    `SELECT u.id, u.name, u.email, u.ganti_password, COALESCE(array_agg(r.code) FILTER (WHERE r.code IS NOT NULL), '{}')::text[] AS roles,
            CASE WHEN bool_or(r.code = 'KoorProgram') THEN ARRAY(SELECT up.program_id::int FROM user_program up WHERE up.user_id = u.id ORDER BY 1) ELSE '{}'::int[] END AS program_ids,
            CASE WHEN bool_or(r.code = 'KoorLevel') THEN ARRAY(SELECT ul.level_id::text FROM user_level ul WHERE ul.user_id = u.id ORDER BY 1) ELSE '{}'::text[] END AS level_ids
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
      WHERE u.id = $1 AND u.status = 'active' AND u.deleted_at IS NULL
        AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM refresh_tokens t WHERE t.sesi_id = $2::uuid AND t.user_id = u.id AND t.revoked_at IS NULL AND t.expires_at > now()))
      GROUP BY u.id`,
    [id, sesiId ?? null],
  );
  return rows[0] ?? null;
}

/** Data akun untuk layar: ditambah tanda punya data guru (namanya diubah di sana) dan jenis ujian di program yang dipegang, diajar, diikuti (siswa), atau ditugaskan kepadanya, dipakai untuk nama menu Ujian / Try Out. */
async function profil<T extends AuthUser | null>(db: Db, u: T): Promise<T & { jenis_ujian?: JenisUjian[]; data_guru?: boolean }> {
  if (!u) return u as T & { jenis_ujian?: JenisUjian[] };
  // guru membaca semua daftar ujian, tetapi nama menunya mengikuti kelasnya
  const semua = scopesOf(u.roles.filter((r) => r !== 'Guru' && r !== 'Siswa'), 'ujian', 'read').includes('all');
  const program = await db.query<{ code: string }>(
    `SELECT p.code FROM programs p WHERE $1 OR p.id = ANY($2::int[]) OR p.id IN (SELECT program_id FROM levels WHERE id = ANY($3::uuid[]))
        OR p.id IN (SELECT j.program_id FROM jadwal j JOIN guru g ON g.id = j.guru_id WHERE g.user_id = $4 AND j.status = 'approved')
        OR p.id IN (SELECT e.program_id FROM enrollment e JOIN siswa s ON s.id = e.siswa_id WHERE s.user_id = $4 AND e.status = 'active')
        OR p.id IN (SELECT x.program_id FROM ujian x JOIN ujian_petugas up ON up.ujian_id = x.id WHERE up.user_id = $4 AND x.aktif) ORDER BY p.id`, [semua, u.program_ids, u.level_ids, u.id]);
  const guru = await db.query('SELECT 1 FROM guru WHERE user_id = $1', [u.id]);
  return { ...u, data_guru: guru.length > 0, jenis_ujian: [...new Set(program.flatMap((p) => JENIS_UJIAN_PROGRAM[p.code] ?? []))] };
}
export const loadProfil = async (db: Db, id: string) => profil(db, await loadAuthUser(db, id));

/** Membuat refresh token dan access token satu sesi. `sesiId` diisi saat rotasi agar sesinya tetap sama. */
async function issueTokens(db: Db, userId: string, sesiId: string = randomUUID()) {
  const token = newRefreshToken();
  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, sesi_id) VALUES ($1, $2, now() + make_interval(days => $3::int), $4)`,
    [userId, sha256(token), env.REFRESH_TOKEN_TTL_DAYS, sesiId],
  );
  return { refreshToken: token, accessToken: signAccessToken(userId, sesiId) };
}

// dihitung saat server menyala, supaya login pertama tidak menunggu dua kali
export const dummyHash = hashPassword('dummy-password');

export async function login(db: Db, email: string, password: string, ip?: string) {
  const [u] = await db.query<{ id: string; password_hash: string; status: string }>(
    'SELECT id, password_hash, status FROM users WHERE lower(email) = lower($1) AND deleted_at IS NULL',
    [email],
  );
  // bandingkan hash palsu bila user tidak ada, agar waktu respons tidak membocorkan keberadaan akun
  const valid = await verifyPassword(password, u?.password_hash ?? (await dummyHash));
  if (!u || !valid || u.status !== 'active') {
    await audit(db, { action: 'login_failed', entity: 'user', entityId: u?.id, meta: { email }, ip });
    return null;
  }
  const user = await loadProfil(db, u.id);
  if (!user) return null;
  const token = await issueTokens(db, u.id);
  // password lama diacak ulang dengan tingkat yang berlaku sekarang; tidak menimpa password yang baru saja diganti di tempat lain
  const hashBaru = perluHashUlang(u.password_hash) ? await hashPassword(password) : null;
  await db.query('UPDATE users SET last_login_at = now(), password_hash = CASE WHEN password_hash = $2 THEN COALESCE($3, password_hash) ELSE password_hash END WHERE id = $1', [u.id, u.password_hash, hashBaru]);
  await audit(db, { actorId: u.id, action: 'login', entity: 'user', entityId: u.id, ip });
  return { user, ...token };
}

/** Token lama yang baru saja dirotasi masih diterima selama ini: halaman yang dimuat ulang sebelum jawabannya sampai belum menerima token barunya. */
const JEDA_ROTASI_DETIK = 30;

/**
 * Rotasi refresh token. Token yang sudah dicabut dipakai lagi = indikasi pencurian: semua sesi user dicabut.
 * Kecuali baru saja dirotasi dan sesinya masih berjalan; token yang menggantikannya dicabut, jadi satu sesi tetap satu token.
 */
export async function refresh(db: Db, token: string, ip?: string) {
  return db.transaction(async (tx) => {
    // bergiliran per akun, supaya dua permintaan bersamaan tidak saling dianggap pencurian atau menghasilkan dua token aktif
    await tx.query('SELECT id FROM users WHERE id = (SELECT user_id FROM refresh_tokens WHERE token_hash = $1) FOR NO KEY UPDATE', [sha256(token)]);
    const [row] = await tx.query<{ user_id: string; sesi_id: string; dicabut: boolean; kedaluwarsa: boolean; baru_dirotasi: boolean }>(
      `SELECT user_id, sesi_id, revoked_at IS NOT NULL AS dicabut, expires_at < now() AS kedaluwarsa,
              coalesce(revoked_at > clock_timestamp() - make_interval(secs => $2::int), false) AS baru_dirotasi
         FROM refresh_tokens WHERE token_hash = $1`,
      [sha256(token), JEDA_ROTASI_DETIK],
    );
    if (!row) return null;
    const cabut = (kolom: 'user_id' | 'sesi_id', id: string) =>
      tx.query<{ id: string }>(`UPDATE refresh_tokens SET revoked_at = now() WHERE ${kolom} = $1 AND revoked_at IS NULL RETURNING id`, [id]);
    if (row.dicabut) {
      const berjalan = row.baru_dirotasi && !row.kedaluwarsa && (await cabut('sesi_id', row.sesi_id)).length > 0;
      if (!berjalan) {
        await cabut('user_id', row.user_id);
        await audit(tx, { actorId: row.user_id, action: 'refresh_reuse_detected', entity: 'user', entityId: row.user_id, ip });
        return null;
      }
    }
    if (row.kedaluwarsa) return null;
    const user = await loadProfil(tx, row.user_id);
    if (!user) return null;
    await cabut('sesi_id', row.sesi_id);
    return { user, ...(await issueTokens(tx, row.user_id, row.sesi_id)) };
  });
}

export async function logout(db: Db, token: string, ip?: string) {
  const rows = await db.query<{ user_id: string }>(
    'UPDATE refresh_tokens SET revoked_at = now() WHERE sesi_id = (SELECT sesi_id FROM refresh_tokens WHERE token_hash = $1) AND revoked_at IS NULL RETURNING user_id',
    [sha256(token)],
  );
  if (rows[0]) await audit(db, { actorId: rows[0].user_id, action: 'logout', entity: 'user', entityId: rows[0].user_id, ip });
}

export async function updateProfile(db: Db, userId: string, name: string, ip?: string) {
  await db.query('UPDATE users SET name = $2, updated_at = now() WHERE id = $1', [userId, name.trim()]);
  await audit(db, { actorId: userId, action: 'profile_update', entity: 'user', entityId: userId, ip });
}

/** Membatalkan permintaan dan tautan reset yang masih beredar, dipanggil setiap kali password atau role akun berubah. */
export const clearReset = (db: Db, userId: string) => db.query('DELETE FROM password_reset WHERE user_id = $1', [userId]);

/** Mengganti password sendiri. Semua sesi (refresh token) dicabut; pemanggil menerbitkan sesi baru. */
export async function changePassword(db: Db, userId: string, current: string, next: string, ip?: string): Promise<boolean> {
  const [u] = await db.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [userId]);
  if (!u || !(await verifyPassword(current, u.password_hash))) return false;
  const hash = await hashPassword(next);
  await db.transaction(async (tx) => {
    await tx.query('UPDATE users SET password_hash = $2, ganti_password = false, updated_at = now() WHERE id = $1', [userId, hash]);
    await tx.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
    await clearReset(tx, userId);
    await audit(tx, { actorId: userId, action: 'password_change', entity: 'user', entityId: userId, ip });
  });
  return true;
}

export async function startSession(db: Db, userId: string) {
  const user = await loadProfil(db, userId);
  if (!user) return null;
  return { user, ...(await issueTokens(db, userId)) };
}
