import { BULAN_TIPE, CUTI_MAKS_BULAN, TIPE_BAYAR, type MetodeBayar, type TipeBayar } from '@ecc/shared';
import { audit } from '../../core/audit';
import type { Db } from '../../core/db';
import { conflict, invalid } from '../../core/errors';
import { alokasiPembayaran, createCourseFee, createRegistrasiTagihan, isPlacement, todayJakarta, type Enr } from '../keuangan/service';
import { getSetting } from '../siswa/service';
import { BATAL_CUTI, bulanCuti, labelBulan, selisihBulan, sesuaikanTagihan, tambahBulan } from './tagihan';

export interface CutiSiswa {
  id: string; siswa_id: string; bulan_mulai: string; lama: number; status: string; tanggal_mulai: string; tanggal_kembali: string | null; nonaktif: boolean; daftar_ulang: boolean;
}
export const CUTI_SQL = `SELECT c.id, c.siswa_id, c.bulan_mulai::text AS bulan_mulai, c.lama, c.status, c.tanggal_mulai::text AS tanggal_mulai, c.tanggal_kembali::text AS tanggal_kembali,
    c.nonaktif_at IS NOT NULL AS nonaktif, c.daftar_ulang_at IS NOT NULL AS daftar_ulang FROM cuti_siswa c`;

/** Tanggal pertama setelah batas cuti. Sejak tanggal ini siswa yang belum masuk lagi dinonaktifkan. */
export const batasCuti = (c: { bulan_mulai: string }) => tambahBulan(c.bulan_mulai, CUTI_MAKS_BULAN);

/** Semua perubahan cuti satu siswa bergantian lewat kunci baris siswa. */
export const kunciSiswa = (tx: Db, siswaId: string) => tx.query<{ status: string }>('SELECT status FROM siswa WHERE id = $1 FOR UPDATE', [siswaId]);

/** Aturan mulai cuti, diperiksa saat diajukan dan sekali lagi saat disetujui. */
export async function periksaMulai(db: Db, siswaId: string, c: { tanggal_mulai: string; bulan_mulai: string }) {
  if (c.bulan_mulai < tambahBulan(todayJakarta(), 0)) throw invalid('Bulan cutinya sudah lewat.', 'tanggal_mulai');
  const [akhir] = await db.query<CutiSiswa>(`${CUTI_SQL} WHERE c.siswa_id = $1 AND c.status = 'approved' ORDER BY c.bulan_mulai DESC LIMIT 1`, [siswaId]);
  if (!akhir) return;
  if (!akhir.tanggal_kembali) throw conflict('Siswa masih punya cuti yang berjalan atau sudah disetujui.');
  // tanpa jeda ini, cuti yang disambung-sambung melewati batas dua bulan
  const boleh = tambahBulan(akhir.tanggal_kembali, 1);
  if (c.tanggal_mulai < boleh) throw invalid(`Cuti berikutnya paling cepat 1 ${labelBulan(boleh)}, setelah satu bulan belajar lagi.`, 'tanggal_mulai');
}

const enrollmentAktif = (tx: Db, siswaId: string) => tx.query<Enr>(
  `SELECT e.id, e.siswa_id, e.program_id, e.level_id, e.gratis, p.name AS program, l.nama AS level FROM enrollment e
     JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id WHERE e.siswa_id = $1 AND e.status = 'active' ORDER BY e.program_id`, [siswaId]);
const TIPE = Object.fromEntries(TIPE_BAYAR.map((t) => [BULAN_TIPE[t], t])) as Record<number, TipeBayar>;

/** Tagihan biaya kursus untuk bulan siswa belajar lagi. Yang masih tercakup paket atau belum ada tarifnya dilewati. */
async function tagihBulan(tx: Db, siswaId: string, periode: string, actor: string | null, cuti?: CutiSiswa) {
  let n = 0;
  for (const e of await enrollmentAktif(tx, siswaId)) {
    if (isPlacement(e.level)) continue;
    // paket yang dibatalkan karena cuti ini dibuat lagi sebagai paket
    const [batal] = cuti ? await tx.query<{ bulan: number; mulai: string; diskon: number; alasan: string | null }>(
      `SELECT periode_bulan AS bulan, periode_mulai::text AS mulai, diskon::float8 AS diskon, diskon_alasan AS alasan FROM tagihan WHERE enrollment_id = $1 AND batal AND batal_alasan = $2 AND periode_mulai >= $3::date AND periode_mulai <= $4::date ORDER BY periode_mulai, created_at DESC LIMIT 1`, [e.id, BATAL_CUTI, cuti.bulan_mulai, periode]) : [];
    if (await createCourseFee(tx, { enrollment: e, tipe: TIPE[batal?.bulan ?? 1] ?? 'bulanan', periode, actor, skipIfCovered: true, lewatiSebelumDaftar: true,
      diskon: batal?.mulai.slice(0, 7) === periode.slice(0, 7) ? { jumlah: batal.diskon, alasan: batal.alasan } : undefined })) n++;
  }
  return n;
}

export async function setujuiCuti(tx: Db, c: CutiSiswa, actor: string) {
  await periksaMulai(tx, c.siswa_id, c);
  const kini = todayJakarta();
  await tx.query(`UPDATE cuti_siswa SET status = 'approved', tanggal_mulai = $2::date, decided_by = $3, decided_at = now() WHERE id = $1`, [c.id, c.tanggal_mulai > kini ? c.tanggal_mulai : kini, actor]);
  return sesuaikanTagihan(tx, c.siswa_id, await bulanCuti(tx, c.siswa_id), { simpan: true });
}

/** Tagihan yang akan dibatalkan atau digeser bila cuti ini disetujui. */
export async function dampakCuti(db: Db, c: CutiSiswa) {
  const bulan = await bulanCuti(db, c.siswa_id);
  for (let i = 0; i < c.lama; i++) bulan.add(tambahBulan(c.bulan_mulai, i));
  return sesuaikanTagihan(db, c.siswa_id, bulan, { simpan: false });
}

/** Membuat lagi tagihan yang dibatalkan karena cuti ini, untuk bulan `dari` sampai akhir rencana cutinya. */
async function pulihkanTagihan(tx: Db, c: CutiSiswa, dari: string, actor: string) {
  const enrs = await enrollmentAktif(tx, c.siswa_id);
  const lama = await tx.query<{ enrollment_id: string; mulai: string; bulan: number; diskon: number; alasan: string | null }>(
    `SELECT DISTINCT ON (periode_mulai, enrollment_id) enrollment_id, periode_mulai::text AS mulai, periode_bulan AS bulan, diskon::float8 AS diskon, diskon_alasan AS alasan FROM tagihan WHERE siswa_id = $1 AND batal AND batal_alasan = $2 AND periode_mulai >= $3::date AND periode_mulai < $4::date ORDER BY periode_mulai, enrollment_id, created_at DESC`,
    [c.siswa_id, BATAL_CUTI, dari, tambahBulan(c.bulan_mulai, c.lama)]);
  let n = 0;
  for (const t of lama) {
    const e = enrs.find((x) => x.id === t.enrollment_id);
    if (e && await createCourseFee(tx, { enrollment: e, tipe: TIPE[t.bulan] ?? 'bulanan', periode: t.mulai, actor, skipIfCovered: true, lewatiSebelumDaftar: true, diskon: { jumlah: t.diskon, alasan: t.alasan } })) n++;
  }
  return n;
}

/** Cuti yang disetujui tetapi belum mulai: dibatalkan, dan tagihan yang ikut dibatalkan dibuat lagi beserta diskonnya. */
export async function batalkanCuti(tx: Db, c: CutiSiswa, actor: string) {
  await tx.query(`UPDATE cuti_siswa SET status = 'cancelled' WHERE id = $1`, [c.id]);
  await sesuaikanTagihan(tx, c.siswa_id, await bulanCuti(tx, c.siswa_id), { simpan: true });
  await pulihkanTagihan(tx, c, c.bulan_mulai, actor);
}

/** Pilihan tanggal masuk lagi: hari ini (bulan ini ditagih) atau tanggal 1 bulan depan. */
export function pilihanKembali(c: CutiSiswa): string[] {
  const kini = todayJakarta();
  if (c.status !== 'approved' || c.tanggal_kembali || c.nonaktif || kini < c.tanggal_mulai) return [];
  return [kini, tambahBulan(kini, 1)].filter((d) => (d === kini ? d < batasCuti(c) : d <= batasCuti(c)));
}

export async function masukLagi(tx: Db, c: CutiSiswa, tanggal: string, actor: string) {
  if (!pilihanKembali(c).includes(tanggal)) throw conflict('Tanggal masuk lagi tidak berlaku. Muat ulang halaman lalu pilih lagi.');
  await tx.query('UPDATE cuti_siswa SET tanggal_kembali = $2::date, lama = $3 WHERE id = $1', [c.id, tanggal, Math.max(0, selisihBulan(c.bulan_mulai, tanggal))]);
  await sesuaikanTagihan(tx, c.siswa_id, await bulanCuti(tx, c.siswa_id), { simpan: true });
  const n = await tagihBulan(tx, c.siswa_id, tanggal, actor, c);
  // masuk lebih awal dari rencana: tagihan bulan berikutnya yang sudah telanjur dibatalkan ikut dibuat lagi
  return n + await pulihkanTagihan(tx, c, tambahBulan(tanggal, 1), actor);
}

/**
 * Cuti yang rencananya habis tetapi siswanya belum masuk lagi: bulan berikutnya tetap dihitung cuti sampai batasnya, lalu siswa dan akunnya dinonaktifkan.
 * Dijalankan saat API menyala dan tiap jam.
 */
export async function prosesCutiLewat(db: Db): Promise<{ diperpanjang: number; dinonaktifkan: number }> {
  const out = { diperpanjang: 0, dinonaktifkan: 0 };
  const LEWAT = `c.status = 'approved' AND c.tanggal_kembali IS NULL AND c.nonaktif_at IS NULL AND (c.bulan_mulai + make_interval(months => c.lama))::date <= $1::date`;
  const kini = todayJakarta();
  for (const { id, siswa_id } of await db.query<{ id: string; siswa_id: string }>(`SELECT c.id, c.siswa_id FROM cuti_siswa c WHERE ${LEWAT}`, [kini])) {
    try {
      await db.transaction(async (tx) => {
        await kunciSiswa(tx, siswa_id);
        const [c] = await tx.query<CutiSiswa>(`${CUTI_SQL} WHERE ${LEWAT} AND c.id = $2`, [kini, id]);
        if (!c) return;
        if (c.lama < CUTI_MAKS_BULAN) {
          await tx.query('UPDATE cuti_siswa SET lama = $2 WHERE id = $1', [id, CUTI_MAKS_BULAN]);
          await sesuaikanTagihan(tx, siswa_id, await bulanCuti(tx, siswa_id), { simpan: true, otomatis: true });
          await audit(tx, { action: 'cuti_siswa_lanjut', entity: 'siswa', entityId: siswa_id });
          out.diperpanjang++;
        }
        if (kini < batasCuti(c)) return;
        await tx.query('UPDATE cuti_siswa SET nonaktif_at = now() WHERE id = $1', [id]);
        await tx.query(`UPDATE siswa SET status = 'inactive', updated_at = now() WHERE id = $1`, [siswa_id]);
        await tx.query(`UPDATE users SET status = 'inactive', updated_at = now() WHERE id = (SELECT user_id FROM siswa WHERE id = $1) AND status = 'active'`, [siswa_id]);
        await tx.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = (SELECT user_id FROM siswa WHERE id = $1) AND revoked_at IS NULL`, [siswa_id]);
        await audit(tx, { action: 'cuti_siswa_nonaktif', entity: 'siswa', entityId: siswa_id });
        out.dinonaktifkan++;
      });
    } catch (e) { console.error('Cuti lewat batas gagal diproses:', id, (e as Error).message); }
  }
  return out;
}

export interface DaftarUlang { metode?: MetodeBayar; bebas?: boolean; alasan?: string }
/** Siswa yang dinonaktifkan karena cuti lewat batas hanya aktif lagi setelah biaya pendaftaran dibayar lagi atau dibebaskan Admin/SA. */
export async function daftarUlangBilaPerlu(tx: Db, siswaId: string, d: DaftarUlang | undefined, actor: string, ip?: string): Promise<void> {
  const [c] = await tx.query<CutiSiswa>(`${CUTI_SQL} WHERE c.siswa_id = $1 AND c.nonaktif_at IS NOT NULL AND c.daftar_ulang_at IS NULL ORDER BY c.bulan_mulai DESC LIMIT 1`, [siswaId]);
  if (!c) return;
  const biaya = Number(await getSetting(tx, 'biaya_registrasi')) || 0;
  if (d?.bebas && !d.alasan) throw invalid('Alasan pembebasan wajib diisi.', 'alasan');
  if (biaya > 0 && !d?.bebas) {
    if (!d?.metode) throw conflict(`Siswa ini nonaktif karena cuti lebih dari ${CUTI_MAKS_BULAN} bulan, jadi harus membayar pendaftaran lagi. Pilih cara bayarnya.`, 'metode');
    const id = await createRegistrasiTagihan(tx, siswaId, biaya, actor);
    await alokasiPembayaran(tx, [id], biaya, { metode: d.metode, catatan: 'Pendaftaran ulang setelah cuti', actor });
  }
  await tx.query('UPDATE cuti_siswa SET daftar_ulang_at = now(), tanggal_kembali = $2::date WHERE siswa_id = $1 AND nonaktif_at IS NOT NULL AND daftar_ulang_at IS NULL', [siswaId, todayJakarta()]);
  await tagihBulan(tx, siswaId, todayJakarta(), actor);
  await audit(tx, { actorId: actor, action: 'siswa_daftar_ulang', entity: 'siswa', entityId: siswaId, meta: { biaya: d?.bebas ? 0 : biaya, metode: d?.metode, bebas: !!d?.bebas, alasan: d?.alasan }, ip });
}

export interface KelasTerdampak {
  jadwal_id: string; tanggal: string; jam_mulai: string; jam_selesai: string; program: string; level: string; ruang: string;
  /** belum = masih atas nama guru yang cuti */
  status: 'belum' | 'diganti' | 'ditiadakan'; pengganti: string | null;
}
/** Pertemuan yang diajar guru ini selama cutinya, termasuk saat ia menjadi guru pengganti di kelas lain. Hari libur tidak ikut. */
export async function kelasTerdampak(db: Db, userId: string, dari: string, sampai: string): Promise<KelasTerdampak[]> {
  return db.query<KelasTerdampak>(
    `SELECT j.id AS jadwal_id, d.tgl::date::text AS tanggal, left(j.jam_mulai::text, 5) AS jam_mulai, left(j.jam_selesai::text, 5) AS jam_selesai, p.name AS program, l.nama AS level, r.kode AS ruang,
            CASE WHEN pt.id IS NULL OR gp.user_id = $1 THEN 'belum' WHEN gp.id IS NULL THEN 'ditiadakan' ELSE 'diganti' END AS status, CASE WHEN gp.user_id IS DISTINCT FROM $1 THEN gp.nama END AS pengganti
       FROM jadwal j JOIN guru g ON g.id = j.guru_id JOIN programs p ON p.id = j.program_id JOIN levels l ON l.id = j.level_id JOIN ruang r ON r.id = j.ruang_id
       CROSS JOIN LATERAL generate_series(greatest(j.tanggal_mulai, $2::date)::timestamp, least(j.tanggal_selesai, $3::date)::timestamp, interval '1 day') AS d(tgl)
       LEFT JOIN pertemuan pt ON pt.jadwal_id = j.id AND pt.tanggal = d.tgl::date LEFT JOIN guru gp ON gp.id = pt.guru_pengganti_id
      WHERE j.status = 'approved' AND extract(isodow FROM d.tgl) = j.hari AND (g.user_id = $1 OR gp.user_id = $1)
        AND NOT EXISTS (SELECT 1 FROM kegiatan k WHERE k.jenis = 'libur' AND k.aktif AND d.tgl::date BETWEEN k.tanggal_mulai AND k.tanggal_selesai)
      ORDER BY d.tgl, j.jam_mulai`, [userId, dari, sampai]);
}

/** Kelas yang belum lewat dan masih atas nama guru yang cutinya sudah disetujui. Sama dengan status 'belum' di `kelasTerdampak`. `programIds` = hanya kelas program itu. */
export async function jumlahTanpaPengganti(db: Db, programIds: number[] | null = null): Promise<number> {
  const [x] = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM cuti_pegawai c JOIN jadwal j ON j.status = 'approved' JOIN guru g ON g.id = j.guru_id
       CROSS JOIN LATERAL generate_series(greatest(j.tanggal_mulai, c.tanggal_mulai, $1::date)::timestamp, least(j.tanggal_selesai, c.tanggal_selesai)::timestamp, interval '1 day') AS d(tgl)
       LEFT JOIN pertemuan pt ON pt.jadwal_id = j.id AND pt.tanggal = d.tgl::date LEFT JOIN guru gp ON gp.id = pt.guru_pengganti_id
      WHERE ($2::int[] IS NULL OR j.program_id = ANY($2)) AND c.status = 'approved' AND c.tanggal_selesai >= $1::date AND extract(isodow FROM d.tgl) = j.hari
        AND ((pt.id IS NULL AND g.user_id = c.user_id) OR gp.user_id = c.user_id)
        AND NOT EXISTS (SELECT 1 FROM kegiatan k WHERE k.jenis = 'libur' AND k.aktif AND d.tgl::date BETWEEN k.tanggal_mulai AND k.tanggal_selesai)`, [todayJakarta(), programIds]);
  return x!.n;
}
