import { randomBytes } from 'node:crypto';
import { ASAL_INFO, TUJUAN_KURSUS, WALI_HUBUNGAN, checkTglLahir } from '@ecc/shared';
import { z } from 'zod';
import { audit } from '../../core/audit';
import type { Db } from '../../core/db';
import { AppError, conflict, invalid } from '../../core/errors';
import { hashPassword } from '../../core/security';
import { emailId, namaOrang, phoneId, tanggalId } from '../../core/validators';
import { isPlacement, jatahGratis } from '../keuangan/service';

const phone = phoneId;
const opt = (s: z.ZodTypeAny) => z.preprocess((v) => (v === '' ? null : v), s.nullable().default(null));

/** Data program siswa (level, jadwal, diskon, gratis, program baru) hanya bisa diubah selama siswanya aktif. */
export const siswaHarusAktif = (status: string) => { if (status !== 'active') throw conflict('Siswa ini nonaktif. Minta Admin atau SA mengaktifkannya dulu.'); };

export const biodataShape = {
  nama: namaOrang(),
  tgl_lahir: tanggalId,
  jenis_kelamin: z.enum(['L', 'P']).nullable().default(null),
  alamat: opt(z.string().trim().max(300)),
  hp: opt(phone),
  email: emailId,
  sekolah: opt(z.string().trim().max(120)),
  kelas_sekolah: opt(z.string().trim().max(60)),
  asal_info: z.preprocess((v) => (v === '' ? null : v), z.enum(ASAL_INFO).nullable().default(null)),
  tujuan_kursus: z.preprocess((v) => (v === '' ? null : v), z.enum(TUJUAN_KURSUS).nullable().default(null)),
  wali_nama: opt(namaOrang('Nama wali')),
  wali_hp: opt(phone),
  wali_hubungan: z.preprocess((v) => (v === '' ? null : v), z.enum(WALI_HUBUNGAN).nullable().default(null)),
};
export const biodataSchema = z.object(biodataShape);
export type Biodata = z.infer<typeof biodataSchema>;

export function ageOn(tgl: string, today = new Date()): number {
  const [y, m, d] = tgl.split('-').map(Number) as [number, number, number];
  let age = today.getFullYear() - y;
  if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) age--;
  return age;
}

/**
 * Aturan: umur 2 sampai 60 tahun; siswa di bawah 18 tahun wajib punya data wali (nama + HP).
 * `lahirTetap` = tanggal lahirnya tidak diubah, jadi data lama di luar batas umur tidak menghalangi perubahan isian lain.
 */
export function validateBiodata(b: Biodata, lahirTetap = false) {
  const salah = lahirTetap ? null : checkTglLahir(b.tgl_lahir);
  if (salah) throw invalid(salah, 'tgl_lahir');
  const age = ageOn(b.tgl_lahir);
  if (age < 18 && !b.wali_nama) throw invalid('Wajib diisi untuk siswa di bawah 18 tahun.', 'wali_nama');
  if (age < 18 && !b.wali_hp) throw invalid('Wajib diisi untuk siswa di bawah 18 tahun.', 'wali_hp');
  if (age < 18 && !b.wali_hubungan) throw invalid('Wajib dipilih untuk siswa di bawah 18 tahun.', 'wali_hubungan');
}

export const programPick = z.object({ program_id: z.number().int().positive(), level_id: z.guid() });

/** `sudahDaftar`: pendaftaran lama dengan Placement Test selain Bahasa Inggris (kini nonaktif) tetap bisa disetujui; levelnya lalu ditetapkan staf. */
export async function assertLevelsValid(db: Db, picks: { program_id: number; level_id: string }[], sudahDaftar = false) {
  if (new Set(picks.map((p) => p.program_id)).size !== picks.length) throw invalid('Satu program hanya boleh dipilih sekali.', 'programs');
  for (const p of picks) {
    const [l] = await db.query<{ program_id: number; status: string; nama: string }>('SELECT program_id, status, nama FROM levels WHERE id = $1', [p.level_id]);
    const buka = l?.status === 'approved' || (sudahDaftar && l?.status === 'inactive' && isPlacement(l.nama));
    if (!l || !buka || l.program_id !== p.program_id) throw invalid('Program atau level tidak valid.', 'programs');
  }
}

export async function emailTaken(db: Db, email: string, exceptSiswaId?: string): Promise<boolean> {
  const [r] = await db.query<{ n: number }>(
    `SELECT (SELECT count(*) FROM users WHERE lower(email) = $1 AND deleted_at IS NULL)
          + (SELECT count(*) FROM siswa WHERE lower(email) = $1 AND ($2::uuid IS NULL OR id <> $2))
          + (SELECT count(*) FROM registrasi WHERE lower(email) = $1 AND status IN ('pending','needs_revision'))  AS n`,
    [email.toLowerCase(), exceptSiswaId ?? null],
  );
  return Number(r!.n) > 0;
}

export async function nextNoInduk(db: Db): Promise<string> {
  const [r] = await db.query<{ n: string }>(`SELECT nextval('siswa_no_seq')::text AS n`);
  return `ECC${new Date().getFullYear()}${r!.n.padStart(4, '0')}`;
}

export const newKode = () => 'REG-' + randomBytes(5).toString('hex').toUpperCase();

/** Membuat siswa + (opsional) akun login Siswa + enrollment. Dipanggil saat registrasi disetujui. */
export async function createSiswa(
  tx: Db, b: Biodata, picks: { program_id: number; level_id: string; privat?: boolean }[],
  o: { passwordHash?: string | null; gantiPassword?: boolean; actorId: string | null; ip?: string; promosi?: boolean },
): Promise<string> {
  const [dup] = await tx.query<{ n: number }>(
    `SELECT (SELECT count(*) FROM users WHERE lower(email) = $1 AND deleted_at IS NULL) + (SELECT count(*) FROM siswa WHERE lower(email) = $1) AS n`, [b.email]);
  if (Number(dup!.n) > 0) throw conflict('Email sudah dipakai akun atau siswa lain.', 'email');
  let userId: string | null = null;
  if (o.passwordHash) {
    const [u] = await tx.query<{ id: string }>(`INSERT INTO users (name, email, password_hash, ganti_password) VALUES ($1, $2, $3, $4) RETURNING id`, [b.nama, b.email, o.passwordHash, o.gantiPassword ?? false]);
    userId = u!.id;
    await tx.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = 'Siswa'`, [userId]);
  }
  const noInduk = await nextNoInduk(tx);
  const [s] = await tx.query<{ id: string }>(
    `INSERT INTO siswa (no_induk, user_id, nama, tgl_lahir, jenis_kelamin, alamat, hp, email, sekolah, wali_nama, wali_hp, wali_hubungan, created_by,
                        kelas_sekolah, asal_info, tujuan_kursus, setuju_promosi, setuju_promosi_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,CASE WHEN $17::boolean THEN now() END) RETURNING id`,
    [noInduk, userId, b.nama, b.tgl_lahir, b.jenis_kelamin, b.alamat, b.hp, b.email, b.sekolah, b.wali_nama, b.wali_hp, b.wali_hubungan, o.actorId,
     b.kelas_sekolah, b.asal_info, b.tujuan_kursus, !!o.promosi],
  );
  for (const p of picks)
    await tx.query('INSERT INTO enrollment (siswa_id, program_id, level_id, pertemuan_gratis, privat) VALUES ($1,$2,$3,$4,$5)', [s!.id, p.program_id, p.level_id, p.privat ? null : await jatahGratis(tx, p.level_id, picks.map((x) => x.level_id)), !!p.privat]);
  await audit(tx, { actorId: o.actorId, action: 'siswa_create', entity: 'siswa', entityId: s!.id, ip: o.ip });
  return s!.id;
}

export const hashOptional = (pw?: string) => (pw ? hashPassword(pw) : Promise.resolve(null));

export async function getSetting(db: Db, key: string): Promise<string> {
  const [r] = await db.query<{ value: string }>('SELECT value FROM settings WHERE key = $1', [key]);
  return r?.value ?? '';
}
