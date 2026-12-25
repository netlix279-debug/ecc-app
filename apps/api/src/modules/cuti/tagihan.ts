import type { Db } from '../../core/db';
import { conflict } from '../../core/errors';

const BULAN_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const labelBulan = (iso: string) => `${BULAN_ID[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** Tanggal 1 pada `n` bulan setelah bulan `iso`. */
export const tambahBulan = (iso: string, n: number) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
/** Selisih bulan kalender dari `a` ke `b`. */
export const selisihBulan = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

/** Penanda tagihan yang dibatalkan karena cuti, dipakai untuk membuatnya lagi bila cutinya batal. */
export const BATAL_CUTI = 'Siswa cuti';

/** Bulan (YYYY-MM-01) yang tidak ditagih karena cuti yang disetujui. */
export async function bulanCuti(db: Db, siswaId: string): Promise<Set<string>> {
  const rows = await db.query<{ mulai: string; lama: number }>(`SELECT bulan_mulai::text AS mulai, lama FROM cuti_siswa WHERE siswa_id = $1 AND status = 'approved'`, [siswaId]);
  return new Set(rows.flatMap((c) => Array.from({ length: c.lama }, (_, i) => tambahBulan(c.mulai, i))));
}

/** Bulan yang dilewati bila `bulan` bulan dihitung mulai `mulai` tanpa bulan di `lewati`. */
export function hitungLewat(mulai: string, bulan: number, lewati: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (let i = 0, n = 0; n < bulan; i++) { const m = tambahBulan(mulai, i); if (lewati.has(m)) out.push(m); else n++; }
  return out;
}

export interface Dampak { id: string; nomor: string; deskripsi: string; aksi: 'batal' | 'geser'; sampai: string | null }
interface Baris { id: string; nomor: string; enrollment_id: string | null; mulai: string; bulan: number; lewat: string[]; deskripsi: string; dibayar: boolean; klaim: boolean }

const tanpaCatatan = (d: string) => d.replace(/ \[[^\]]* karena cuti\]$/, '');

/**
 * Menyesuaikan tagihan biaya kursus dengan bulan cuti `cuti`. Dihitung ulang dari awal, jadi aman dipanggil lagi saat cutinya berubah.
 * - Belum dibayar dan mulai di bulan cuti: dibatalkan.
 * - Sudah dibayar, atau paket yang mulai sebelum cuti: masa berlakunya mundur sebanyak bulan cuti.
 * `simpan` = false hanya menghitung dampaknya, untuk ditampilkan sebelum disetujui.
 */
export async function sesuaikanTagihan(db: Db, siswaId: string, cuti: ReadonlySet<string>, o: { simpan: boolean; otomatis?: boolean }): Promise<Dampak[]> {
  const rows = await db.query<Baris>(
    `SELECT t.id, t.nomor, t.enrollment_id, date_trunc('month', t.periode_mulai)::date::text AS mulai, t.periode_bulan AS bulan, t.bulan_dilewati::text[] AS lewat, t.deskripsi,
            COALESCE((SELECT sum(p.jumlah) FROM pembayaran p WHERE p.tagihan_id = t.id), 0) > 0 AS dibayar,
            EXISTS (SELECT 1 FROM pembayaran_klaim k WHERE k.tagihan_id = t.id AND k.status = 'pending') AS klaim
       FROM tagihan t WHERE t.siswa_id = $1 AND t.jenis = 'course_fee' AND NOT t.batal AND t.periode_mulai IS NOT NULL ORDER BY t.periode_mulai, t.created_at, t.id ${o.simpan ? 'FOR UPDATE' : ''}`, [siswaId]);
  const out: Dampak[] = [];
  // bulan yang ditempati tagihan yang digeser, per program: tagihan berikutnya ikut mundur, tidak dobel
  const terisi = new Map<string | null, Set<string>>();
  for (const t of rows) {
    const geseran = terisi.get(t.enrollment_id) ?? new Set<string>();
    terisi.set(t.enrollment_id, geseran);
    const lewati = new Set([...cuti, ...geseran]);
    if (!t.dibayar && lewati.has(t.mulai) && !(t.klaim && o.otomatis)) {
      if (t.klaim && o.simpan) throw conflict(`Ada pembayaran siswa untuk tagihan ${t.nomor} yang menunggu diperiksa. Setujui atau tolak dulu di menu Tagihan.`);
      out.push({ id: t.id, nomor: t.nomor, deskripsi: tanpaCatatan(t.deskripsi), aksi: 'batal', sampai: null });
      if (o.simpan) await db.query('UPDATE tagihan SET batal = true, batal_alasan = $2 WHERE id = $1', [t.id, BATAL_CUTI]);
      continue;
    }
    const lewat = hitungLewat(t.mulai, t.bulan, lewati);
    const akhir = tambahBulan(t.mulai, t.bulan + lewat.length - 1);
    for (let i = t.bulan; i < t.bulan + lewat.length; i++) geseran.add(tambahBulan(t.mulai, i));
    if (lewat.join() === t.lewat.join()) continue;
    const dasar = tanpaCatatan(t.deskripsi);
    if (lewat.length) out.push({ id: t.id, nomor: t.nomor, deskripsi: dasar, aksi: 'geser', sampai: akhir });
    if (o.simpan) await db.query('UPDATE tagihan SET bulan_dilewati = $2::date[], deskripsi = $3 WHERE id = $1',
      [t.id, lewat, lewat.length ? `${dasar} [${t.bulan === 1 ? 'dipindah ke' : 'berlaku s.d.'} ${labelBulan(akhir)} karena cuti]` : dasar]);
  }
  return out;
}
