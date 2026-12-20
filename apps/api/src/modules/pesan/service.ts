import { z } from 'zod';
import type { Db } from '../../core/db';
import { AppError } from '../../core/errors';
import { guruKelasSiswa } from '../../core/scope';

export const targetSchema = z.object({
  tipe: z.enum(['semua', 'program', 'level', 'siswa'], { errorMap: () => ({ message: 'Pilih target penerima' }) }),
  program_id: z.coerce.number().int().positive().optional(),
  level_id: z.string().uuid().optional(),
  siswa_ids: z.array(z.string().uuid()).max(500).optional(),
  hanya_lewat_jatuh_tempo: z.boolean().default(false),
});
export type Target = z.infer<typeof targetSchema>;

export interface Penerima { id: string; nama: string; no_induk: string; user_id: string | null; program: string | null; total_sisa: number; rincian: string }

/** Siswa aktif yang menjadi sasaran; Guru hanya boleh menjangkau siswa kelasnya (batasGuru = user id guru). Tagihan: hanya yang masih punya sisa. */
export async function resolvePenerima(db: Db, jenis: 'umum' | 'tagihan', t: Target, batasGuru: string | null): Promise<Penerima[]> {
  const args: unknown[] = [];
  const w: string[] = [`s.status = 'active'`];
  if (batasGuru) { args.push(batasGuru); w.push(guruKelasSiswa('s', `$${args.length}`)); }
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
  const lewat = t.hanya_lewat_jatuh_tempo ? `AND t.jatuh_tempo < (now() AT TIME ZONE 'Asia/Jakarta')::date` : '';
  const tagihanSub = `(SELECT t.deskripsi, t.jatuh_tempo, (t.jumlah - COALESCE((SELECT sum(p.jumlah) FROM pembayaran p WHERE p.tagihan_id = t.id), 0)) AS sisa
                         FROM tagihan t WHERE t.siswa_id = s.id AND NOT t.batal ${lewat}) x`;
  const rows = await db.query<any>(
    `SELECT s.id, s.nama, s.no_induk, s.user_id,
            (SELECT string_agg(p.name, ', ' ORDER BY p.id) FROM enrollment e JOIN programs p ON p.id = e.program_id WHERE e.siswa_id = s.id AND e.status = 'active') AS program,
            COALESCE((SELECT sum(x.sisa) FROM ${tagihanSub} WHERE x.sisa > 0), 0)::float8 AS total_sisa,
            COALESCE((SELECT json_agg(json_build_object('d', x.deskripsi, 'j', x.jatuh_tempo::text, 's', x.sisa::float8) ORDER BY x.jatuh_tempo) FROM ${tagihanSub} WHERE x.sisa > 0), '[]'::json) AS rincian
       FROM siswa s WHERE ${w.join(' AND ')} ORDER BY s.nama`, args);
  const out: Penerima[] = rows.map((r) => ({
    id: r.id, nama: r.nama, no_induk: r.no_induk, user_id: r.user_id, program: r.program,
    total_sisa: r.total_sisa,
    rincian: (r.rincian as { d: string; j: string; s: number }[]).map((x) => `- ${x.d}: ${'Rp ' + Math.round(x.s).toLocaleString('id-ID')} (jatuh tempo ${x.j})`).join('\n'),
  }));
  return jenis === 'tagihan' ? out.filter((p) => p.total_sisa > 0) : out;
}

const rupiah = (n: number) => 'Rp ' + Math.round(n).toLocaleString('id-ID');
/** Mengisi placeholder {nama} {no_induk} {program} {total_tagihan} {rincian}. */
export function render(isi: string, p: Penerima): string {
  return isi.replace(/\{(nama|no_induk|program|total_tagihan|rincian)\}/g, (_m, k: string) =>
    k === 'nama' ? p.nama : k === 'no_induk' ? p.no_induk : k === 'program' ? (p.program ?? '-') : k === 'total_tagihan' ? rupiah(p.total_sisa) : p.rincian);
}

/** Mengirim pesan yang disetujui ke kotak masuk (in-app) tiap siswa. Siswa tanpa akun login dicatat gagal. */
export async function dispatchPesan(db: Db, pesan: { id: string; jenis: 'umum' | 'tagihan'; judul: string; isi: string; target: Target; batas_guru_user_id: string | null }) {
  const penerima = await resolvePenerima(db, pesan.jenis, targetSchema.parse(pesan.target), pesan.batas_guru_user_id);
  let ok = 0, gagal = 0;
  for (const p of penerima) {
    const status = p.user_id ? 'terkirim' : 'gagal';
    await db.query(`INSERT INTO pesan_penerima (pesan_id, siswa_id, kanal, untuk, isi, status, error) VALUES ($1,$2,'inapp','siswa',$3,$4,$5)`,
      [pesan.id, p.id, render(pesan.isi, p), status, p.user_id ? null : 'Siswa belum punya akun']);
    status === 'terkirim' ? ok++ : gagal++;
  }
  await db.query(`UPDATE pesan SET status = 'terkirim', sent_at = now(), jumlah_siswa = $2 WHERE id = $1`, [pesan.id, penerima.length]);
  return { siswa: penerima.length, terkirim: ok, gagal };
}
