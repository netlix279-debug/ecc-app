import { PRIVAT_MAKS_SISWA } from '@ecc/shared';
import type { Db } from '../../core/db';
import { conflict, invalid } from '../../core/errors';

const TODAY = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;

export interface OpsiJadwal {
  id: string; hari: number; jam_mulai: string; jam_selesai: string; tanggal_mulai: string; tanggal_selesai: string;
  guru: string; ruang: string; kapasitas: number | null; terisi: number;
}

/** Jadwal yang bisa dipilih untuk program + level: sudah disetujui dan belum berakhir. `terisi` = siswa aktif yang memilih jadwal itu.
 * Siswa privat hanya memilih jadwal privat, dan sebaliknya. Satu pertemuan pengganti bukan pilihan. */
export async function jadwalUntuk(db: Db, programId: number, levelId: string, privat = false): Promise<OpsiJadwal[]> {
  return db.query<OpsiJadwal>(
    `SELECT j.id, j.hari, left(j.jam_mulai::text, 5) AS jam_mulai, left(j.jam_selesai::text, 5) AS jam_selesai,
            j.tanggal_mulai::text AS tanggal_mulai, j.tanggal_selesai::text AS tanggal_selesai, g.nama AS guru, r.kode AS ruang, CASE WHEN j.privat THEN least(r.kapasitas, ${PRIVAT_MAKS_SISWA}) ELSE r.kapasitas END AS kapasitas,
            (SELECT count(*)::int FROM enrollment_jadwal ej JOIN enrollment e ON e.id = ej.enrollment_id JOIN siswa s ON s.id = e.siswa_id
              WHERE ej.jadwal_id = j.id AND e.status = 'active' AND s.status = 'active') AS terisi
       FROM jadwal j JOIN guru g ON g.id = j.guru_id JOIN ruang r ON r.id = j.ruang_id
      WHERE j.status = 'approved' AND j.program_id = $1 AND j.level_id = $2 AND j.privat = $3 AND j.pengganti_jadwal IS NULL AND j.tanggal_selesai >= ${TODAY}
      ORDER BY j.hari, j.jam_mulai`, [programId, levelId, privat]);
}

/** Mengganti jadwal satu enrollment. Jadwal harus sesuai levelnya, masih ada tempat, dan tidak bentrok dengan jadwal siswa di program lain. */
export async function setJadwal(tx: Db, eid: string, ids: string[]) {
  const [e] = await tx.query<{ siswa_id: string; program_id: number; level_id: string; privat: boolean }>('SELECT siswa_id, program_id, level_id, privat FROM enrollment WHERE id = $1', [eid]);
  const unik = [...new Set(ids)];
  // kunci baris jadwal supaya dua persetujuan bersamaan tidak melewati kapasitas
  if (unik.length) await tx.query('SELECT id FROM jadwal WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [unik]);
  // pertemuan pengganti yang sudah dijadwalkan tetap diikuti
  await tx.query('DELETE FROM enrollment_jadwal WHERE enrollment_id = $1 AND jadwal_id NOT IN (SELECT id FROM jadwal WHERE pengganti_jadwal IS NOT NULL)', [eid]);
  const opsi = new Map((await jadwalUntuk(tx, e!.program_id, e!.level_id, e!.privat)).map((j) => [j.id, j]));
  for (const id of unik) {
    const j = opsi.get(id);
    if (!j) throw invalid('Jadwal tidak sesuai level yang dipilih atau sudah tidak aktif.', 'jadwal');
    if (j.kapasitas !== null && j.terisi >= j.kapasitas) throw conflict(`Jadwal ${j.jam_mulai}-${j.jam_selesai} di ruang ${j.ruang} sudah penuh (${j.terisi}/${j.kapasitas}).`, 'jadwal');
    const [bentrok] = await tx.query(
      `SELECT 1 FROM enrollment_jadwal ej JOIN enrollment e ON e.id = ej.enrollment_id JOIN jadwal x ON x.id = ej.jadwal_id JOIN jadwal j ON j.id = $2
        WHERE e.siswa_id = $1 AND e.status = 'active' AND x.status = 'approved' AND x.hari = j.hari AND x.jam_mulai < j.jam_selesai AND x.jam_selesai > j.jam_mulai
          AND x.tanggal_mulai <= j.tanggal_selesai AND x.tanggal_selesai >= j.tanggal_mulai LIMIT 1`, [e!.siswa_id, id]);
    if (bentrok) throw conflict(`Jadwal ${j.jam_mulai}-${j.jam_selesai} bentrok dengan jadwal lain yang diikuti siswa ini.`, 'jadwal');
    await tx.query('INSERT INTO enrollment_jadwal (enrollment_id, jadwal_id) VALUES ($1,$2)', [eid, id]);
  }
}

/** Potongan SQL: siswa sedang cuti pada tanggal itu, jadi tidak masuk daftar absensi dan kalendernya. */
export const sedangCuti = (siswaId: string, tanggal: string) =>
  `EXISTS (SELECT 1 FROM cuti_siswa cs WHERE cs.siswa_id = ${siswaId} AND cs.status = 'approved' AND ${tanggal}::date >= cs.tanggal_mulai AND (cs.tanggal_kembali IS NULL OR ${tanggal}::date < cs.tanggal_kembali))`;

/**
 * Potongan SQL: enrollment `e` adalah peserta jadwal `pJadwal` pada tanggal `pTanggal`.
 * Siswa yang belum punya jadwal berlaku pada tanggal itu tetap dianggap peserta semua jadwal biasa di levelnya (data sebelum ada pilihan jadwal).
 * Kelas privat hanya diikuti siswa yang memilihnya.
 */
export const pesertaJadwal = (pJadwal: string, pTanggal: string) => `(${terdaftarDiJadwal(pJadwal, pTanggal)}
  AND NOT ${sedangCuti('e.siswa_id', pTanggal)})`;

/** Sama dengan pesertaJadwal, tetapi siswa yang sedang cuti tetap dihitung: ia masih milik kelas itu. */
export const terdaftarDiJadwal = (pJadwal: string, pTanggal: string) => `(
  EXISTS (SELECT 1 FROM enrollment_jadwal ej WHERE ej.enrollment_id = e.id AND ej.jadwal_id = ${pJadwal})
  OR NOT e.privat AND NOT coalesce((SELECT jp.privat FROM jadwal jp WHERE jp.id = ${pJadwal}), false) AND NOT EXISTS (SELECT 1 FROM enrollment_jadwal ej JOIN jadwal jj ON jj.id = ej.jadwal_id
      WHERE ej.enrollment_id = e.id AND jj.status = 'approved' AND jj.level_id = e.level_id AND jj.tanggal_selesai >= ${pTanggal}::date))`;

/** Potongan SQL: enrollment `e` termasuk kelas yang diujikan ujian `u`. Ujian tanpa pilihan kelas berlaku untuk semua kelas di levelnya. */
export const termasukUjian = (u = 'u') => `(e.program_id = ${u}.program_id AND (${u}.level_id IS NULL OR ${u}.level_id = e.level_id)
  AND (NOT EXISTS (SELECT 1 FROM ujian_jadwal uk WHERE uk.ujian_id = ${u}.id)
    OR EXISTS (SELECT 1 FROM ujian_jadwal uk WHERE uk.ujian_id = ${u}.id AND ${terdaftarDiJadwal('uk.jadwal_id', TODAY)})))`;
