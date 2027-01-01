import { scopesOf, type Role, type Scope } from '@ecc/shared';
import { z } from 'zod';
import type { Db } from '../../core/db';
import { AppError } from '../../core/errors';
import type { AuthContext } from '../../core/rbac';
import { batasEnrollment, batasSiswa, batasTagihan } from '../../core/scope';
import { TAGIHAN_SQL } from '../keuangan/service';

export const targetSchema = z.object({
  tipe: z.enum(['semua', 'program', 'level', 'siswa'], { error: 'Pilih target penerima' }),
  program_id: z.coerce.number().int().positive().optional(),
  level_id: z.guid().optional(),
  siswa_ids: z.array(z.guid()).max(500).optional(),
  hanya_lewat_jatuh_tempo: z.boolean().default(false),
  /** pesan promosi: hanya untuk siswa yang setuju menerima info promo */
  promosi: z.boolean().optional(),
});
export type Target = z.infer<typeof targetSchema>;

export interface Penerima { id: string; nama: string; no_induk: string; user_id: string | null; program: string | null; total_sisa: number; rincian: string }

/** Jangkauan pembuat pesan, disimpan bersama pesannya supaya yang dikirim nanti tetap sebatas yang boleh ia jangkau. null = semua siswa. */
export interface Jangkauan { scopes: Scope[]; program_ids: number[]; level_ids: string[]; userId: string }
/** Guru: siswa kelasnya. Koordinator: siswa program atau levelnya. */
export function jangkauan(a: AuthContext, jenis: 'umum' | 'tagihan'): Jangkauan | null {
  const scopes = scopesOf(a.roles as readonly Role[], jenis === 'umum' ? 'siswa' : 'blast_tagihan', jenis === 'umum' ? 'read' : 'create').filter((x) => x !== 'own');
  return scopes.includes('all') ? null : { scopes, program_ids: a.program_ids, level_ids: a.level_ids, userId: a.userId };
}
const authDari = (j: Jangkauan): AuthContext => ({ userId: j.userId, roles: [], program_ids: j.program_ids, level_ids: j.level_ids });

/** Siswa aktif yang menjadi sasaran, sebatas jangkauan pembuatnya. Tagihan: hanya yang masih punya sisa, dan hanya tagihan program yang dijangkau. */
export async function resolvePenerima(db: Db, jenis: 'umum' | 'tagihan', t: Target, j: Jangkauan | null): Promise<Penerima[]> {
  const args: unknown[] = [];
  const w: string[] = [`s.status = 'active'`];
  // promosi hanya ke siswa yang setuju menerimanya (keputusan pemilik); pesan lain dan pengingat tagihan tetap ke semua
  if (jenis === 'umum' && t.promosi) w.push('s.setuju_promosi = true');
  // siswa yang sudah berhenti dari programnya masih bisa ditagih, tetapi tidak lagi menerima pesan umum
  if (j) w.push(batasSiswa(authDari(j), j.scopes, 's', args, jenis === 'umum' ? `e.status = 'active'` : 'true') ?? 'true');
  if (t.tipe === 'program' || t.tipe === 'level') {
    if (!t.program_id) throw new AppError(400, 'VALIDATION', 'Pilih program.');
    args.push(t.program_id); let c = `e.program_id = $${args.length}`;
    if (t.tipe === 'level') { if (!t.level_id) throw new AppError(400, 'VALIDATION', 'Pilih level.'); args.push(t.level_id); c += ` AND e.level_id = $${args.length}`; }
    w.push(`EXISTS (SELECT 1 FROM enrollment e WHERE e.siswa_id = s.id AND e.status = 'active' AND ${c})`);
  }
  if (t.tipe === 'siswa') {
    if (!t.siswa_ids?.length) throw new AppError(400, 'VALIDATION', 'Pilih minimal satu siswa.');
    args.push(t.siswa_ids); w.push(`s.id = ANY($${args.length}::uuid[])`);
  }
  const siswa = await db.query<Omit<Penerima, 'total_sisa' | 'rincian'>>(
    `SELECT s.id, s.nama, s.no_induk, s.user_id,
            (SELECT string_agg(p.name, ', ' ORDER BY p.id) FROM enrollment e JOIN programs p ON p.id = e.program_id WHERE e.siswa_id = s.id AND e.status = 'active') AS program
       FROM siswa s WHERE ${w.join(' AND ')} ORDER BY s.nama`, args);
  const argsT: unknown[] = [siswa.map((x) => x.id)];
  const bt = jenis === 'tagihan' && j ? batasTagihan(authDari(j), j.scopes, argsT) : null;
  const tagihan = jenis === 'tagihan' && siswa.length ? await db.query<{ siswa_id: string; deskripsi: string; jatuh_tempo: string; sisa: number }>(
    `SELECT t.siswa_id, t.deskripsi, t.jatuh_tempo, t.sisa FROM (${TAGIHAN_SQL}) t WHERE t.siswa_id = ANY($1::uuid[]) AND NOT t.batal AND t.sisa > 0
        ${t.hanya_lewat_jatuh_tempo ? `AND t.jatuh_tempo::date < (now() AT TIME ZONE 'Asia/Jakarta')::date` : ''} ${bt ? `AND ${bt}` : ''} ORDER BY t.jatuh_tempo, t.nomor`, argsT) : [];
  const per = new Map<string, typeof tagihan>();
  for (const x of tagihan) per.set(x.siswa_id, [...(per.get(x.siswa_id) ?? []), x]);
  const out: Penerima[] = siswa.map((x) => {
    const milik = per.get(x.id) ?? [];
    return { ...x, total_sisa: milik.reduce((n, m) => n + m.sisa, 0), rincian: milik.map((m) => `- ${m.deskripsi}: ${rupiah(m.sisa)} (jatuh tempo ${m.jatuh_tempo})`).join('\n') };
  });
  return jenis === 'tagihan' ? out.filter((p) => p.total_sisa > 0) : out;
}

/**
 * Program yang disentuh pesan ini, untuk menentukan Koordinator Program mana yang melihat dan boleh menyetujuinya. 0 = ada penerima tanpa program,
 * sehingga hanya penyetuju semua program yang bisa memutuskan.
 */
export async function programPenerima(db: Db, jenis: 'umum' | 'tagihan', t: Target, j: Jangkauan | null, siswaIds: string[]): Promise<number[]> {
  const args: unknown[] = [siswaIds];
  const w = [jenis === 'tagihan' ? 'true' : `e.status = 'active'`];
  if (jenis === 'umum' && t.program_id && (t.tipe === 'program' || t.tipe === 'level')) { args.push(t.program_id); w.push(`e.program_id = $${args.length}`); }
  if (j) w.push(batasEnrollment(authDari(j), j.scopes, args) ?? 'true');
  return (await db.query<{ id: number }>(
    `SELECT DISTINCT coalesce(e.program_id, 0)::int AS id FROM unnest($1::uuid[]) x(id) LEFT JOIN enrollment e ON e.siswa_id = x.id AND ${w.join(' AND ')} ORDER BY 1`, args)).map((x) => x.id);
}

const rupiah = (n: number) => 'Rp ' + Math.round(n).toLocaleString('id-ID');
/** Mengisi placeholder {nama} {no_induk} {program} {total_tagihan} {rincian}. */
export function render(isi: string, p: Penerima): string {
  return isi.replace(/\{(nama|no_induk|program|total_tagihan|rincian)\}/g, (_m, k: string) =>
    k === 'nama' ? p.nama : k === 'no_induk' ? p.no_induk : k === 'program' ? (p.program ?? '-') : k === 'total_tagihan' ? rupiah(p.total_sisa) : p.rincian);
}

/** Pesan yang dibuat sebelum ada `batas` hanya menyimpan id gurunya. */
export const jangkauanPesan = (p: { batas: Jangkauan | null; batas_guru_user_id: string | null }): Jangkauan | null =>
  p.batas ?? (p.batas_guru_user_id ? { scopes: ['kelas'], program_ids: [], level_ids: [], userId: p.batas_guru_user_id } : null);

/** Mengirim pesan yang disetujui ke kotak masuk (in-app) tiap siswa. Siswa tanpa akun login dicatat gagal. */
export async function dispatchPesan(db: Db, pesan: { id: string; jenis: 'umum' | 'tagihan'; judul: string; isi: string; target: Target; batas: Jangkauan | null; batas_guru_user_id: string | null }) {
  const penerima = await resolvePenerima(db, pesan.jenis, targetSchema.parse(pesan.target), jangkauanPesan(pesan));
  const ok = penerima.filter((p) => p.user_id).length, gagal = penerima.length - ok;
  // satu perintah untuk semua penerima: satu perintah per siswa terlalu lama bila databasenya jauh dari server
  await db.query(
    `INSERT INTO pesan_penerima (pesan_id, siswa_id, kanal, untuk, isi, status, error)
     SELECT $1, x.id, 'inapp', 'siswa', x.isi, CASE WHEN x.akun THEN 'terkirim' ELSE 'gagal' END, CASE WHEN NOT x.akun THEN 'Siswa belum punya akun' END
       FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, isi text, akun boolean)`,
    [pesan.id, JSON.stringify(penerima.map((p) => ({ id: p.id, isi: render(pesan.isi, p), akun: !!p.user_id })))]);
  await db.query(`UPDATE pesan SET status = 'terkirim', sent_at = now(), jumlah_siswa = $2 WHERE id = $1`, [pesan.id, penerima.length]);
  return { siswa: penerima.length, terkirim: ok, gagal };
}
