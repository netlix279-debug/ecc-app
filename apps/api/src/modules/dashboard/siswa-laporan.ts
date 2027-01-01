import { scopesOf, type Scope } from '@ecc/shared';
import type { Request, Router } from 'express';
import { z } from 'zod';
import type { Db } from '../../core/db';
import { forbidden } from '../../core/errors';
import { h } from '../../core/http';
import { likePattern, offsetOf, paged, pageQuery } from '../../core/paging';
import { batasEnrollment } from '../../core/scope';

/** Yang boleh melihat = yang boleh membaca tagihan (keputusan pemilik), selain siswa. Koordinator Program hanya programnya. */
function cakupan(req: Request): Scope[] {
  const s = scopesOf(req.auth!.roles, 'tagihan', 'read').filter((x) => x !== 'own');
  if (!s.length) throw forbidden();
  return s;
}

const HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

/**
 * Satu baris per siswa per program aktif. `kelas_id` = kelas (program, level, guru, privat) dari jadwal yang dipilih siswa;
 * null = belum memilih jadwal. Satu siswa bisa punya lebih dari satu baris bila memilih dua kelas.
 */
function dasar(req: Request, args: unknown[]) {
  const batas = batasEnrollment(req.auth!, cakupan(req), args);
  return `(SELECT s.id AS siswa_id, s.nama, s.no_induk, p.id AS program_id, p.name AS program, l.id AS level_id, l.nama AS level, l.urutan,
                  k.guru_id || ':' || k.privat AS kelas_id, k.guru, k.privat, k.waktu
             FROM enrollment e JOIN siswa s ON s.id = e.siswa_id AND s.status = 'active' JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
             LEFT JOIN LATERAL (
               SELECT j.guru_id, g.nama AS guru, j.privat, array_agg(DISTINCT j.hari || '|' || left(j.jam_mulai::text, 5)) AS waktu
                 FROM enrollment_jadwal ej JOIN jadwal j ON j.id = ej.jadwal_id JOIN guru g ON g.id = j.guru_id
                WHERE ej.enrollment_id = e.id AND j.status = 'approved' AND j.level_id = e.level_id AND j.pengganti_jadwal IS NULL
                  AND j.tanggal_selesai >= (now() AT TIME ZONE 'Asia/Jakarta')::date
                GROUP BY j.guru_id, g.nama, j.privat) k ON true
            WHERE e.status = 'active' ${batas ? `AND ${batas}` : ''}) x`;
}
const namaWaktu = (w: string[] | null) => (w ?? []).map((x) => x.split('|')).sort((a, b) => Number(a[0]) - Number(b[0])).map(([h, j]) => `${HARI[Number(h)]} ${j}`).join(', ');

export function laporanSiswaRoutes(db: Db, r: Router) {
  /** Jumlah siswa per program, per level, dan per kelas. */
  r.get('/jumlah-siswa', h(async (req, res) => {
    const q = async <T>(select: string, group: string) => { const args: unknown[] = []; const from = dasar(req, args); return db.query<T>(`SELECT ${select} FROM ${from} GROUP BY ${group}`, args); };
    const args: unknown[] = [];
    const [total] = await db.query<{ n: number }>(`SELECT count(DISTINCT siswa_id)::int AS n FROM ${dasar(req, args)}`, args);
    const program = await q('program_id, program, count(DISTINCT siswa_id)::int AS siswa', 'program_id, program ORDER BY program_id');
    const level = await q('program_id, program, level_id, level, count(DISTINCT siswa_id)::int AS siswa', 'program_id, program, level_id, level, urutan ORDER BY program_id, urutan, level');
    const kelas = await q<{ waktu: string[][] | null }>('program_id, program, level_id, level, kelas_id, guru, privat, array_agg(array_to_string(waktu, \',\')) AS waktu_semua, count(DISTINCT siswa_id)::int AS siswa',
      'program_id, program, level_id, level, urutan, kelas_id, guru, privat ORDER BY program_id, urutan, level, guru');
    res.json({
      total: total!.n, program, level,
      kelas: (kelas as any[]).map(({ waktu_semua, ...k }) => ({ ...k, waktu: namaWaktu([...new Set((waktu_semua as (string | null)[]).flatMap((x) => (x ? x.split(',') : [])))]) })),
    });
  }));

  /** Daftar siswanya, bisa dicari menurut nama atau nomor induk dan disaring per program, level, atau kelas. */
  r.get('/jumlah-siswa/daftar', h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const f = z.object({ program_id: z.coerce.number().int().optional(), level_id: z.string().uuid().optional(), kelas_id: z.string().max(60).optional() }).parse(req.query);
    const args: unknown[] = [];
    const from = dasar(req, args);
    const w: string[] = [];
    const p = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (pq.q) { const s = p(likePattern(pq.q)); w.push(`(nama ILIKE ${s} OR no_induk ILIKE ${s})`); }
    if (f.program_id !== undefined) w.push(`program_id = ${p(f.program_id)}`);
    if (f.level_id) w.push(`level_id = ${p(f.level_id)}::uuid`);
    if (f.kelas_id === '-') w.push('kelas_id IS NULL');
    else if (f.kelas_id) w.push(`kelas_id = ${p(f.kelas_id)}`);
    const where = w.length ? `WHERE ${w.join(' AND ')}` : '';
    const [c] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${from} ${where}`, args);
    const items = await db.query<any>(`SELECT siswa_id, nama, no_induk, program, level, guru, waktu FROM ${from} ${where} ORDER BY nama, no_induk, program, kelas_id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json(paged(items.map(({ waktu, ...x }) => ({ ...x, waktu: namaWaktu(waktu) })), c!.n, pq));
  }));
}
