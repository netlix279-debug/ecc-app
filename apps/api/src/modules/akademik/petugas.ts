import { can, TUGAS_UJIAN, type Role, type TugasUjian } from '@ecc/shared';
import type { Request, Router } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { authorize, type AuthContext } from '../../core/rbac';
import { bolehProgram, programSaja } from '../../core/scope';
import { kelasUjian } from '../payroll/service';

const idSchema = z.guid();
const LIBUR = `EXISTS (SELECT 1 FROM kegiatan k WHERE k.jenis = 'libur' AND k.aktif AND u.tanggal BETWEEN k.tanggal_mulai AND k.tanggal_selesai)`;
/** Potongan SQL: ujian `u` sudah selesai. Tanpa jam berarti setelah harinya lewat. */
const SELESAI = `(u.tanggal + coalesce(u.jam_selesai, time '23:59')) <= (now() AT TIME ZONE 'Asia/Jakarta')`;

/**
 * Akun yang tidak bisa mengawas atau menguji pada waktu ujian ini, beserta alasannya: sedang cuti, mengajar kelas lain, atau bertugas di ujian lain.
 * Kelas yang diujikan tidak dihitung bentrok, karena ujiannya menggantikan kelas itu. Ujian tanpa jam hanya diperiksa cutinya.
 */
export async function petugasBentrok(db: Db, ujianId: string): Promise<Map<string, string>> {
  const rows = await db.query<{ user_id: string; alasan: string }>(
    `SELECT c.user_id, 'sedang cuti' AS alasan FROM ujian u JOIN cuti_pegawai c ON c.status = 'approved' AND u.tanggal BETWEEN c.tanggal_mulai AND c.tanggal_selesai WHERE u.id = $1
     UNION ALL
     SELECT g.user_id, 'mengajar ' || l.nama || ' jam ' || replace(left(j.jam_mulai::text, 5) || '-' || left(j.jam_selesai::text, 5), ':', '.')
       FROM ujian u JOIN jadwal j ON j.status = 'approved' AND j.hari = extract(isodow FROM u.tanggal) AND u.tanggal BETWEEN j.tanggal_mulai AND j.tanggal_selesai AND j.jam_mulai < u.jam_selesai AND j.jam_selesai > u.jam_mulai
       LEFT JOIN pertemuan pt ON pt.jadwal_id = j.id AND pt.tanggal = u.tanggal JOIN guru g ON g.id = coalesce(pt.guru_pengganti_id, j.guru_id) JOIN levels l ON l.id = j.level_id
      WHERE u.id = $1 AND g.user_id IS NOT NULL AND (pt.id IS NULL OR pt.guru_pengganti_id IS NOT NULL) AND NOT ${LIBUR} AND NOT ${kelasUjian()}
     UNION ALL
     SELECT up.user_id, 'bertugas di ' || ux.nama FROM ujian u JOIN ujian ux ON ux.id <> u.id AND ux.aktif AND ux.tanggal = u.tanggal AND ux.jam_mulai < u.jam_selesai AND ux.jam_selesai > u.jam_mulai
       JOIN ujian_petugas up ON up.ujian_id = ux.id AND up.tugas <> 'soal' WHERE u.id = $1`, [ujianId]);
  return new Map(rows.map((r) => [r.user_id, r.alasan]));
}

/** Dipanggil setelah tanggal, jam, atau kelas ujian berubah, di transaksi yang sama: petugas yang sudah ditunjuk harus tetap bisa. */
export async function cekPetugas(tx: Db, ujianId: string) {
  const petugas = await tx.query<{ user_id: string; nama: string }>(`SELECT DISTINCT up.user_id, us.name AS nama FROM ujian_petugas up JOIN users us ON us.id = up.user_id WHERE up.ujian_id = $1 AND up.tugas <> 'soal' AND up.selesai_at IS NULL`, [ujianId]);
  if (!petugas.length) return;
  const bentrok = await petugasBentrok(tx, ujianId);
  const x = petugas.find((p) => bentrok.has(p.user_id));
  if (x) throw conflict(`${x.nama} ${bentrok.get(x.user_id)} pada waktu itu. Ganti petugasnya dulu, atau pilih waktu lain.`, 'tanggal');
}

/** Penguji ujian ini: boleh melihat pesertanya dan mengisi hasilnya, walau bukan guru kelasnya. */
export const pengujiUjian = async (db: Db, ujianId: string, userId: string) =>
  (await db.query<{ id: string }>(`SELECT id FROM ujian_petugas WHERE ujian_id = $1 AND user_id = $2 AND tugas = 'penguji'`, [ujianId, userId]))[0]?.id ?? null;

/**
 * Mencatat siapa yang menilai siswa yang nilainya sudah terisi. `penguji` = pengisi nilainya bila ia penguji ujian ini.
 * Bila bukan penguji yang mengisi, dan pengujinya hanya satu, berarti dia. Selain itu dikosongkan sampai koordinator memilih.
 */
export async function tetapkanPenguji(tx: Db, ujianId: string, penguji: string | null, siswaIds: string[] | null = null) {
  await tx.query('UPDATE ujian_peserta SET penguji_id = NULL WHERE ujian_id = $1 AND nilai IS NULL AND penguji_id IS NOT NULL', [ujianId]);
  await tx.query(
    `UPDATE ujian_peserta SET penguji_id = coalesce($2::uuid, (SELECT (array_agg(up.id))[1] FROM ujian_petugas up WHERE up.ujian_id = $1 AND up.tugas = 'penguji' HAVING count(*) = 1))
      WHERE ujian_id = $1 AND nilai IS NOT NULL AND penguji_id IS NULL AND ($3::uuid[] IS NULL OR siswa_id = ANY($3::uuid[]))`, [ujianId, penguji, siswaIds]);
}

/** Petugas yang tugasnya sudah masuk payroll yang diajukan atau slip yang terbit tidak bisa diubah lagi. Yang masih disiapkan dilepas; HR & Keuangan menghitung ulang saat mengajukan. */
async function lepasDariPayroll(tx: Db, petugasId: string) {
  // kunci payroll dulu, urutannya sama dengan saat menghitung
  await tx.query(`SELECT 1 FROM payroll WHERE status <> 'disetujui' FOR UPDATE`);
  const [x] = await tx.query(`SELECT 1 FROM payroll_insentif pi JOIN payroll_slip s ON s.id = pi.slip_id JOIN payroll p ON p.id = s.payroll_id WHERE pi.petugas_id = $1 AND p.status <> 'disiapkan' LIMIT 1`, [petugasId]);
  if (x) throw conflict('Insentif tugas ini sudah masuk payroll, jadi tidak bisa diubah.');
  await tx.query('DELETE FROM payroll_insentif WHERE petugas_id = $1', [petugasId]);
}

/** Petugas yang ujiannya sudah selesai tetapi belum ditandai, dalam program yang dipegang. */
export async function petugasBelumDitandai(db: Db, a: AuthContext): Promise<number> {
  if (!can(a.roles, 'ujian', 'update')) return 0;
  const [x] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ujian_petugas up JOIN ujian u ON u.id = up.ujian_id WHERE u.aktif AND up.tugas <> 'penguji' AND up.selesai_at IS NULL AND ${SELESAI} AND ($1::int[] IS NULL OR u.program_id = ANY($1::int[]))`, [programSaja(a, 'ujian', 'update')]);
  return x!.n;
}

/** Penunjukan pembuat soal, penguji, dan pengawas. Nominal insentifnya sengaja tidak pernah dikirim dari sini. Dipasang di router akademik (sudah terautentikasi). */
export function petugasRoutes(db: Db, r: Router) {
  const actorOf = (req: Request) => req.auth!;
  const TIDAK_ADA = new AppError(404, 'NOT_FOUND', 'Ujian tidak ditemukan.');
  /** Mengunci ujiannya, supaya dua penunjukan atau perubahan jam yang bersamaan tidak sama-sama lolos cek bentrok. */
  async function kunciUjian(tx: Db, req: Request, id: string) {
    const [u] = await tx.query<{ program_id: number; aktif: boolean }>('SELECT program_id::int AS program_id, aktif FROM ujian WHERE id = $1 FOR UPDATE', [id]);
    if (!u || !bolehProgram(actorOf(req), 'ujian', 'update', u.program_id)) throw TIDAK_ADA;
    return u;
  }

  r.get('/ujian/:id/petugas', authorize('ujian', 'read'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    if (a.roles.every((x) => x === 'Siswa')) throw forbidden();
    const [u] = await db.query<{ program_id: number; aktif: boolean; selesai: boolean }>(`SELECT u.program_id::int AS program_id, u.aktif, ${SELESAI} AS selesai FROM ujian u WHERE u.id = $1`, [id]);
    if (!u) throw TIDAK_ADA;
    const canWrite = bolehProgram(a, 'ujian', 'update', u.program_id);
    // koordinator program lain tidak melihat penugasan di luar programnya, kecuali tugasnya sendiri
    if (!canWrite && !can(a.roles, 'ujian', 'read')) throw forbidden();
    const luar = !canWrite && a.roles.includes('KoorProgram') && !a.program_ids.includes(u.program_id);
    const items = await db.query(
      `SELECT up.id, up.user_id, us.name AS nama, up.tugas, up.naskah, up.selesai_at IS NOT NULL AS selesai, tu.name AS ditandai_oleh, coalesce(up.ditunjuk_oleh = up.user_id, false) AS menunjuk_sendiri,
              (SELECT count(*)::int FROM ujian_peserta x WHERE x.penguji_id = up.id AND x.nilai IS NOT NULL) AS dinilai,
              up.tugas = 'penguji' AND EXISTS (SELECT 1 FROM jadwal j JOIN guru g ON g.id = j.guru_id WHERE g.user_id = up.user_id AND j.status = 'approved' AND ${kelasUjian()}) AS guru_kelas,
              up.tugas <> 'soal' AND EXISTS (SELECT 1 FROM cuti_pegawai c WHERE c.user_id = up.user_id AND c.status = 'approved' AND u.tanggal BETWEEN c.tanggal_mulai AND c.tanggal_selesai) AS cuti
         FROM ujian_petugas up JOIN ujian u ON u.id = up.ujian_id JOIN users us ON us.id = up.user_id LEFT JOIN users tu ON tu.id = up.ditandai_oleh
        WHERE up.ujian_id = $1 AND (NOT $2::boolean OR up.user_id = $3::uuid) ORDER BY CASE up.tugas WHEN 'soal' THEN 0 WHEN 'penguji' THEN 1 ELSE 2 END, us.name`, [id, luar, a.userId]);
    res.json({ items, canWrite, aktif: u.aktif, selesai: u.selesai });
  }));

  /** Akun yang bisa ditunjuk. `bentrok` hanya berlaku untuk penguji dan pengawas. */
  r.get('/ujian/:id/petugas/pilihan', authorize('ujian', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const [u] = await db.query<{ program_id: number }>('SELECT program_id::int AS program_id FROM ujian WHERE id = $1', [id]);
    if (!u || !bolehProgram(actorOf(req), 'ujian', 'update', u.program_id)) throw TIDAK_ADA;
    const [orang, bentrok] = await Promise.all([
      db.query<{ id: string; nama: string; roles: Role[] }>(`SELECT us.id, us.name AS nama, array_agg(r.code ORDER BY r.id)::text[] AS roles FROM users us JOIN user_roles ur ON ur.user_id = us.id JOIN roles r ON r.id = ur.role_id WHERE us.status = 'active' AND us.deleted_at IS NULL GROUP BY us.id ORDER BY us.name, us.id`),
      petugasBentrok(db, id),
    ]);
    res.json({ items: orang.filter((x) => bisaDitunjuk(x.roles)).map((x) => ({ ...x, bentrok: bentrok.get(x.id) ?? null })) });
  }));
  /** Harus bisa membuka menu Ujian, supaya tugasnya terlihat oleh orangnya. */
  const bisaDitunjuk = (roles: readonly Role[]) => !roles.includes('Siswa') && can(roles, 'ujian', 'read') !== null;

  r.post('/ujian/:id/petugas', authorize('ujian', 'update'), h(async (req, res) => {
    const a = actorOf(req), id = idSchema.parse(req.params.id);
    const b = z.object({ user_id: z.guid({ error: 'Pilih orangnya' }), tugas: z.enum(Object.keys(TUGAS_UJIAN) as [TugasUjian, ...TugasUjian[]], { error: 'Pilih tugasnya' }), naskah: z.number().int().min(1).max(20).default(1) }).parse(req.body);
    await db.transaction(async (tx) => {
      const u = await kunciUjian(tx, req, id);
      if (!u.aktif) throw conflict('Ujian ini tidak aktif.');
      const [o] = await tx.query<{ roles: Role[] }>(`SELECT ARRAY(SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = us.id)::text[] AS roles FROM users us WHERE us.id = $1 AND us.status = 'active' AND us.deleted_at IS NULL`, [b.user_id]);
      if (!o || !bisaDitunjuk(o.roles)) throw invalid('Akun ini tidak aktif atau tidak bisa membuka menu Ujian.', 'user_id');
      if (b.tugas !== 'soal') {
        // baris guru dikunci juga oleh penunjukan guru pengganti; akunnya oleh penunjukan di ujian lain
        await tx.query('SELECT 1 FROM guru WHERE user_id = $1 FOR UPDATE', [b.user_id]);
        await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`petugas:${b.user_id}`]);
        const x = (await petugasBentrok(tx, id)).get(b.user_id);
        if (x) throw conflict(`Bentrok: orang ini ${x} pada waktu ujian.`, 'user_id');
      }
      const [baru] = await tx.query<{ id: string }>('INSERT INTO ujian_petugas (ujian_id, user_id, tugas, naskah, ditunjuk_oleh) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id', [id, b.user_id, b.tugas, b.tugas === 'soal' ? b.naskah : 1, a.userId]);
      if (!baru) throw conflict(`Orang ini sudah menjadi ${TUGAS_UJIAN[b.tugas].toLowerCase()} di ujian ini.`, 'user_id');
      if (b.tugas === 'penguji') await tetapkanPenguji(tx, id, null);
      await audit(tx, { actorId: a.userId, action: 'ujian_petugas_tunjuk', entity: 'ujian', entityId: id, meta: { user_id: b.user_id, tugas: b.tugas }, ip: req.ip });
    });
    res.status(201).json({ ok: true });
  }));

  async function kunciPetugas(tx: Db, req: Request) {
    const pid = idSchema.parse(req.params.pid);
    const [p] = await tx.query<{ ujian_id: string }>('SELECT ujian_id FROM ujian_petugas WHERE id = $1', [pid]);
    if (!p) throw new AppError(404, 'NOT_FOUND', 'Petugas tidak ditemukan.');
    await kunciUjian(tx, req, p.ujian_id);
    const [x] = await tx.query<{ id: string; ujian_id: string; user_id: string; tugas: TugasUjian; selesai: boolean; lewat: boolean }>(
      `SELECT up.id, up.ujian_id, up.user_id, up.tugas, up.selesai_at IS NOT NULL AS selesai, ${SELESAI} AS lewat FROM ujian_petugas up JOIN ujian u ON u.id = up.ujian_id WHERE up.id = $1`, [pid]);
    if (!x) throw new AppError(404, 'NOT_FOUND', 'Petugas tidak ditemukan.');
    return x;
  }

  /** Menandai naskah selesai (pembuat soal) atau hadir (pengawas), dan membetulkan tanda atau jumlah naskahnya. */
  r.patch('/ujian-petugas/:pid', authorize('ujian', 'update'), h(async (req, res) => {
    const a = actorOf(req), b = z.object({ selesai: z.boolean(), naskah: z.number().int().min(1).max(20).optional() }).parse(req.body);
    await db.transaction(async (tx) => {
      const p = await kunciPetugas(tx, req);
      if (p.tugas === 'penguji') throw conflict('Tugas penguji dihitung dari nilai siswa yang sudah diisi.');
      if (b.selesai && p.tugas === 'pengawas' && !p.lewat) throw conflict('Kehadiran pengawas ditandai setelah ujiannya selesai.');
      await lepasDariPayroll(tx, p.id);
      await tx.query(`UPDATE ujian_petugas SET naskah = CASE WHEN tugas = 'soal' THEN coalesce($4, naskah) ELSE naskah END, selesai_at = CASE WHEN $2 THEN coalesce(selesai_at, now()) END, ditandai_oleh = CASE WHEN $2 THEN $3::uuid END WHERE id = $1`, [p.id, b.selesai, a.userId, b.naskah ?? null]);
      await audit(tx, { actorId: a.userId, action: b.selesai ? 'ujian_petugas_selesai' : 'ujian_petugas_batal_selesai', entity: 'ujian', entityId: p.ujian_id, meta: { user_id: p.user_id, tugas: p.tugas }, ip: req.ip });
    });
    res.status(204).end();
  }));

  r.delete('/ujian-petugas/:pid', authorize('ujian', 'update'), h(async (req, res) => {
    await db.transaction(async (tx) => {
      const p = await kunciPetugas(tx, req);
      await lepasDariPayroll(tx, p.id);
      await tx.query('DELETE FROM ujian_petugas WHERE id = $1', [p.id]);
      if (p.tugas === 'penguji') await tetapkanPenguji(tx, p.ujian_id, null);
      await audit(tx, { actorId: actorOf(req).userId, action: 'ujian_petugas_hapus', entity: 'ujian', entityId: p.ujian_id, meta: { user_id: p.user_id, tugas: p.tugas }, ip: req.ip });
    });
    res.status(204).end();
  }));

  /** Memilih siapa yang menilai seorang siswa, bila ujiannya punya beberapa penguji. */
  r.put('/ujian/:id/peserta/:siswaId/penguji', authorize('ujian', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id), sid = idSchema.parse(req.params.siswaId), b = z.object({ petugas_id: idSchema }).parse(req.body);
    await db.transaction(async (tx) => {
      await kunciUjian(tx, req, id);
      if (!(await tx.query(`SELECT 1 FROM ujian_petugas WHERE id = $1 AND ujian_id = $2 AND tugas = 'penguji'`, [b.petugas_id, id])).length) throw invalid('Penguji tidak ditemukan.', 'petugas_id');
      const [x] = await tx.query<{ nilai: number | null; penguji_id: string | null }>('SELECT nilai, penguji_id FROM ujian_peserta WHERE ujian_id = $1 AND siswa_id = $2 FOR UPDATE', [id, sid]);
      if (!x) throw new AppError(404, 'NOT_FOUND', 'Peserta tidak ditemukan.');
      if (x.nilai === null) throw conflict('Nilainya belum diisi.');
      if (x.penguji_id === b.petugas_id) return;
      await tx.query(`SELECT 1 FROM payroll WHERE status <> 'disetujui' FOR UPDATE`);
      const [dibayar] = await tx.query(
        `SELECT 1 FROM payroll_insentif pi JOIN ujian_petugas up ON up.id = pi.petugas_id JOIN payroll_slip s ON s.id = pi.slip_id JOIN payroll p ON p.id = s.payroll_id WHERE up.ujian_id = $1 AND pi.siswa_id = $2 AND p.status <> 'disiapkan' LIMIT 1`, [id, sid]);
      if (dibayar) throw conflict('Insentif menguji siswa ini sudah masuk payroll, jadi pengujinya tidak bisa diganti.');
      await tx.query('DELETE FROM payroll_insentif WHERE siswa_id = $2 AND petugas_id IN (SELECT id FROM ujian_petugas WHERE ujian_id = $1)', [id, sid]);
      await tx.query('UPDATE ujian_peserta SET penguji_id = $3 WHERE ujian_id = $1 AND siswa_id = $2', [id, sid, b.petugas_id]);
      await audit(tx, { actorId: actorOf(req).userId, action: 'ujian_penguji_pilih', entity: 'ujian', entityId: id, meta: { siswa_id: sid, petugas_id: b.petugas_id }, ip: req.ip });
    });
    res.status(204).end();
  }));
}
