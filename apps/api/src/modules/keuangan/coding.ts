import type { Db } from '../../core/db';
import { audit } from '../../core/audit';
import { libur } from '../pertemuan/service';
import { pesertaJadwal } from '../siswa/jadwal';
import { createCourseFee, findTarif, masihGratis, type Enr } from './service';

/**
 * Potongan SQL: jumlah pertemuan kelas yang sudah selesai sejak enrollment `e` mulai, untuk jadwal yang diikutinya.
 * Dihitung dari keterdaftaran, bukan dari absensi (keputusan pemilik). Libur, pertemuan yang ditiadakan, dan masa cuti tidak dihitung.
 */
export const pertemuanSejakMulai = (e: string) => `(SELECT count(*)::int FROM (SELECT ${e}.id AS eid) o JOIN enrollment e ON e.id = o.eid
   JOIN jadwal jx ON jx.program_id = e.program_id AND jx.level_id = e.level_id AND jx.status = 'approved'
   CROSS JOIN LATERAL generate_series(greatest(jx.tanggal_mulai, e.mulai)::timestamp, least(jx.tanggal_selesai, (now() AT TIME ZONE 'Asia/Jakarta')::date)::timestamp, interval '1 day') AS dx(tgl)
  WHERE extract(isodow FROM dx.tgl) = jx.hari AND dx.tgl::date + jx.jam_selesai <= now() AT TIME ZONE 'Asia/Jakarta'
    AND ${pesertaJadwal('jx.id', 'dx.tgl::date')} AND NOT ${libur('dx.tgl::date')}
    AND NOT EXISTS (SELECT 1 FROM pertemuan px WHERE px.jadwal_id = jx.id AND px.tanggal = dx.tgl::date AND px.guru_pengganti_id IS NULL))`;

/**
 * Setelah jatah pertemuan gratis habis (pertemuan ke-5 untuk Coding), program menjadi berbayar dan tagihan bulan berjalan dibuat otomatis.
 * Idempotent: enrollment yang sudah berbayar tidak terpilih lagi. Yang tarifnya belum diatur dibiarkan gratis dan dicoba lagi nanti.
 */
export async function prosesCodingBerbayar(db: Db): Promise<number> {
  const siap = await db.query<{ id: string }>(
    `SELECT e.id FROM enrollment e JOIN siswa s ON s.id = e.siswa_id
      WHERE e.status = 'active' AND s.status = 'active' AND NOT e.privat AND ${masihGratis('e')} AND ${pertemuanSejakMulai('e')} >= e.pertemuan_gratis`);
  const periode = `${new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 7)}-01`;
  let n = 0;
  for (const { id } of siap) {
    n += await db.transaction(async (tx) => {
      const [k] = await tx.query<{ program_id: number; level_id: string }>(`SELECT program_id, level_id FROM enrollment e WHERE id = $1 AND ${masihGratis('e')} FOR UPDATE`, [id]);
      if (!k || (await findTarif(tx, k.program_id, k.level_id, 'bulanan')) === null) return 0;
      const [e] = await tx.query<Enr>(
        `UPDATE enrollment e SET berbayar_sejak = (now() AT TIME ZONE 'Asia/Jakarta')::date FROM programs p, levels l
          WHERE e.id = $1 AND p.id = e.program_id AND l.id = e.level_id
          RETURNING e.id, e.siswa_id, e.program_id, e.level_id, e.gratis, p.name AS program, l.nama AS level`, [id]);
      await createCourseFee(tx, { enrollment: e!, tipe: 'bulanan', periode, actor: null, skipIfCovered: true, lewatiSebelumDaftar: true });
      await audit(tx, { actorId: null, action: 'enrollment_berbayar', entity: 'enrollment', entityId: id, meta: { otomatis: true, periode } });
      return 1;
    });
  }
  return n;
}
