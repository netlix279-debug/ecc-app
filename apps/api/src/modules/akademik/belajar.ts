import { scopesOf } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Db } from '../../core/db';
import { AppError } from '../../core/errors';
import { h } from '../../core/http';
import { authorize } from '../../core/rbac';
import { batasEnrollment, siswaScopeSql } from '../../core/scope';

interface Program { id: string; program_id: number; level_id: string; program: string; level: string; aktif: boolean }

/** Kehadiran dan nilai seorang siswa per program, untuk detail siswa di portal. Tiap bagian mengikuti hak modulnya, jadi Front Office dan Staff tidak menerima nilai. */
export function belajarRoutes(db: Db, r: Router) {
  r.get('/siswa/:id/belajar', authorize('siswa', 'read'), h(async (req: Request, res) => {
    const id = z.guid().parse(req.params.id), auth = req.auth!;
    const a1: unknown[] = [id], sc = siswaScopeSql(req, 's', a1);
    if (!(await db.query(`SELECT 1 FROM siswa s WHERE s.id = $1 ${sc ? `AND ${sc}` : ''}`, a1)).length) throw new AppError(404, 'NOT_FOUND', 'Siswa tidak ditemukan.');
    const program = async (modul: 'absensi' | 'nilai') => {
      const scopes = scopesOf(auth.roles, modul, 'read');
      if (!scopes.length) return null;
      const args: unknown[] = [id], b = batasEnrollment(auth, scopes, args);
      return db.query<Program>(
        `SELECT e.id, e.program_id, e.level_id, p.name AS program, l.nama AS level, e.status = 'active' AS aktif FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
          WHERE e.siswa_id = $1 ${b ? `AND ${b}` : ''} ORDER BY e.status, p.id`, args);
    };
    const [untukAbsen, untukNilai] = await Promise.all([program('absensi'), program('nilai')]);
    const absensi = untukAbsen && await Promise.all(untukAbsen.map(async (e) => ({
      ...e, ...(await db.query<{ hadir: number; izin: number; sakit: number; alpa: number; total: number }>(
        `SELECT count(*) FILTER (WHERE a.status = 'hadir')::int AS hadir, count(*) FILTER (WHERE a.status = 'izin')::int AS izin, count(*) FILTER (WHERE a.status = 'sakit')::int AS sakit,
                count(*) FILTER (WHERE a.status = 'alpa')::int AS alpa, count(*)::int AS total
           FROM absensi a JOIN jadwal j ON j.id = a.jadwal_id WHERE a.siswa_id = $1 AND j.program_id = $2 AND j.level_id = $3`, [id, e.program_id, e.level_id]))[0]!,
      terakhir: await db.query<{ tanggal: string; status: string }>(
        `SELECT a.tanggal::text AS tanggal, a.status FROM absensi a JOIN jadwal j ON j.id = a.jadwal_id WHERE a.siswa_id = $1 AND j.program_id = $2 AND j.level_id = $3 ORDER BY a.tanggal DESC LIMIT 5`, [id, e.program_id, e.level_id]),
    })));
    const nilai = untukNilai && await Promise.all(untukNilai.map(async (e) => ({
      ...e, komponen: await db.query<{ nama: string; bobot: number; nilai: number | null }>(
        `SELECT k.nama, k.bobot::float8 AS bobot, n.nilai::float8 AS nilai FROM komponen_nilai k LEFT JOIN nilai n ON n.komponen_id = k.id AND n.siswa_id = $1 WHERE k.level_id = $2 ORDER BY k.urutan, k.nama`, [id, e.level_id]),
    })));
    res.json({ absensi, nilai });
  }));
}
