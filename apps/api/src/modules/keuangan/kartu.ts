import type { Scope } from '@ecc/shared';
import type { Db } from '../../core/db';
import { AppError } from '../../core/errors';
import type { AuthContext } from '../../core/rbac';
import { batasTagihan } from '../../core/scope';
import { bulanCuti } from '../cuti/tagihan';
import { TAGIHAN_SEDIKIT_SQL, tanggalDaftar, todayJakarta } from './service';

export type StatusBulan = 'lunas' | 'gratis' | 'sebagian' | 'belum_bayar' | 'terlambat' | 'diperiksa' | 'cuti' | 'belum_ditagih' | 'kosong';
export interface BulanKartu { bulan: string; status: StatusBulan; tagihan_id: string | null; lunas_pada: string | null; paket: boolean }

const geser = (bulan: string, n: number) => {
  const d = new Date(Date.UTC(Number(bulan.slice(0, 4)), Number(bulan.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

/** Bulan (YYYY-MM) yang dicakup satu tagihan kursus. `bulan_dilewati` (fitur cuti) memundurkan sisa bulannya. */
export function cakupan(t: { periode_mulai: string; periode_bulan: number | null; bulan_dilewati?: string[] | null }): string[] {
  const lewat = new Set((t.bulan_dilewati ?? []).map((x) => x.slice(0, 7)));
  return Array.from({ length: (t.periode_bulan ?? 1) + lewat.size }, (_, i) => geser(t.periode_mulai, i)).filter((b) => !lewat.has(b));
}

function statusTagihan(t: any, hariIni: string): StatusBulan {
  if (t.status === 'lunas') return t.jumlah === 0 ? 'gratis' : 'lunas';
  if (t.klaim_status === 'pending') return 'diperiksa';
  if (t.jatuh_tempo < hariIni) return 'terlambat';
  return t.status === 'sebagian' ? 'sebagian' : 'belum_bayar';
}

/**
 * Kartu bayaran satu siswa untuk satu tahun, dihitung dari tagihan dan pembayaran (tidak ada data tersendiri).
 * `batas`: koordinator hanya melihat program dan tagihan di programnya.
 * Tagihan paket mengisi semua bulan yang dicakupnya. Paket privat tidak punya bulan, jadi tampil di tagihan lainnya. Bulan tanpa tagihan: "belum ditagih" selama programnya aktif, selain itu kosong.
 */
export async function kartuBayaran(db: Db, siswaId: string, tahunDiminta?: number, batas?: { auth: AuthContext; scopes: readonly Scope[] }) {
  const hariIni = todayJakarta();
  const [siswa] = await db.query<{ id: string; nama: string; no_induk: string }>('SELECT id, nama, no_induk FROM siswa WHERE id = $1', [siswaId]);
  if (!siswa) throw new AppError(404, 'NOT_FOUND', 'Siswa tidak ditemukan.');
  const programSaja = batas && !batas.scopes.includes('all') && !batas.scopes.includes('own') ? batas.auth.program_ids : null;
  const args: unknown[] = [siswaId];
  const bt = programSaja ? batasTagihan(batas!.auth, batas!.scopes, args) : null;
  const enr = await db.query<{ id: string; program_id: number; program: string; level: string; status: string; mulai: string; privat: boolean }>(
    `SELECT e.id, e.privat, e.program_id, p.name AS program, l.nama AS level, e.status, to_char(e.mulai, 'YYYY-MM') AS mulai
       FROM enrollment e JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
      WHERE e.siswa_id = $1 AND ($2::int[] IS NULL OR e.program_id = ANY($2)) ORDER BY p.id, (e.status = 'active') DESC, e.created_at DESC`, [siswaId, programSaja]);
  const tagihan = await db.query<any>(
    `SELECT t.*, (SELECT x.bulan_dilewati::text[] FROM tagihan x WHERE x.id = t.id) AS bulan_dilewati, (t.created_at AT TIME ZONE 'Asia/Jakarta')::date::text AS dibuat,
            (SELECT max(p.tanggal)::text FROM pembayaran p WHERE p.tagihan_id = t.id AND p.jumlah > 0) AS bayar_terakhir, k.status AS klaim_status, k.alasan_tolak AS klaim_alasan
       FROM (${TAGIHAN_SEDIKIT_SQL}) t
       LEFT JOIN LATERAL (SELECT status, alasan_tolak FROM pembayaran_klaim WHERE tagihan_id = t.id ORDER BY created_at DESC LIMIT 1) k ON true
      WHERE t.siswa_id = $1 AND NOT t.batal ${bt ? `AND ${bt}` : ''} ORDER BY t.jatuh_tempo, t.nomor`, args);

  const daftar = await tanggalDaftar(db, siswaId);
  const kursus = tagihan.filter((t) => t.jenis === 'course_fee' && t.periode_mulai).map((t) => ({ ...t, bulan: cakupan(t) }));
  const tahunIni = Number(hariIni.slice(0, 4));
  const cuti = await bulanCuti(db, siswaId);
  const semua = [Number(daftar.slice(0, 4)), tahunIni, ...kursus.flatMap((t) => t.bulan.map((b: string) => Number(b.slice(0, 4)))), ...tagihan.map((t) => Number(t.dibuat.slice(0, 4))), ...[...cuti].map((b) => Number(b.slice(0, 4)))];
  const tahunAwal = Math.min(...semua), tahunAkhir = Math.max(...semua);
  const tahun = Math.min(tahunAkhir, Math.max(tahunAwal, tahunDiminta ?? tahunIni));

  // satu kartu per program, walau siswa pernah berhenti lalu mendaftar lagi
  const program = [...new Set(enr.map((e) => e.program_id))].map((pid) => {
    const punya = enr.filter((e) => e.program_id === pid), kini = punya[0]!;
    const ids = new Set(punya.map((e) => e.id)), milik = kursus.filter((t) => ids.has(t.enrollment_id));
    const mulai = kini.mulai < daftar.slice(0, 7) ? daftar.slice(0, 7) : kini.mulai;
    const bulan = Array.from({ length: 12 }, (_, i): BulanKartu => {
      const b = `${tahun}-${String(i + 1).padStart(2, '0')}`;
      const t = milik.find((x) => x.bulan.includes(b));
      if (t) { const status = statusTagihan(t, hariIni); return { bulan: b, status, tagihan_id: t.id, lunas_pada: status === 'lunas' ? t.bayar_terakhir : null, paket: (t.periode_bulan ?? 1) > 1 }; }
      const status = cuti.has(`${b}-01`) ? 'cuti' : kini.status === 'active' && !kini.privat && b >= mulai ? 'belum_ditagih' : 'kosong';
      return { bulan: b, status, tagihan_id: null, lunas_pada: null, paket: false };
    });
    return { program_id: pid, program: kini.program, level: kini.level, aktif: kini.status === 'active', privat: kini.privat, bulan };
  }).filter((p) => (p.aktif && !p.privat) || p.bulan.some((b) => b.tagihan_id));

  const lainnya = tagihan.filter((t) => (t.jenis !== 'course_fee' || t.pertemuan) && t.dibuat.startsWith(String(tahun)))
    .map((t) => { const status = statusTagihan(t, hariIni); return { tagihan_id: t.id, deskripsi: t.deskripsi, status, lunas_pada: status === 'lunas' ? t.bayar_terakhir : null }; });
  const belum = tagihan.filter((t) => t.sisa > 0);
  const dipakai = new Set([...program.flatMap((p) => p.bulan.map((b) => b.tagihan_id)), ...lainnya.map((l) => l.tagihan_id)]);
  return {
    siswa, tahun, tahun_awal: tahunAwal, tahun_akhir: tahunAkhir, program, lainnya,
    // semua tahun, supaya tunggakan lama tetap terlihat
    total_sisa: belum.reduce((n, t) => n + t.sisa, 0), jatuh_tempo: (belum[0]?.jatuh_tempo ?? null) as string | null,
    tagihan: tagihan.filter((t) => dipakai.has(t.id)).map(({ dibuat: _d, bayar_terakhir: _b, ...t }) => t),
  };
}
