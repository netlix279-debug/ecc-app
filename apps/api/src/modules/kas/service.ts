import type { KategoriPengeluaran, SumberKas } from '@ecc/shared';
import { audit } from '../../core/audit';
import type { Db } from '../../core/db';
import { conflict } from '../../core/errors';
import { hariIni } from '../../core/validators';

export const rp = (n: number) => `Rp ${n.toLocaleString('id-ID')}`;
export const plusHari = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);

/** Pengeluaran baru yang menunggu persetujuan, dengan nomornya. */
export async function buatPengeluaran(tx: Db, x: { kategori: KategoriPengeluaran; program_id: number | null; keterangan: string; penerima: string | null; jumlah: number; sumber: SumberKas }, oleh: string, ip?: string): Promise<string> {
  const [row] = await tx.query<{ id: string; nomor: string }>(
    `INSERT INTO pengeluaran (nomor, kategori, program_id, keterangan, penerima, jumlah, sumber, requested_by)
     VALUES ('EXP-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY') || '-' || lpad(nextval('pengeluaran_no_seq')::text, 6, '0'), $1,$2,$3,$4,$5,$6,$7) RETURNING id, nomor`,
    [x.kategori, x.program_id, x.keterangan, x.penerima, x.jumlah, x.sumber, oleh]);
  await audit(tx, { actorId: oleh, action: 'pengeluaran_ajukan', entity: 'pengeluaran', entityId: row!.id, meta: { nomor: row!.nomor, kategori: x.kategori, jumlah: x.jumlah }, ip });
  return row!.id;
}

/** Hari terakhir yang sudah ditutup, atau null bila belum pernah. `kunci` mengunci barisnya sampai transaksi selesai: UPDATE saat menutup, SHARE saat mencatat. */
export async function tutupSampai(db: Db, kunci?: 'UPDATE' | 'SHARE'): Promise<string | null> {
  const [k] = await db.query<{ s: string | null }>(`SELECT tutup_sampai::text AS s FROM kas_kunci ${kunci ? `FOR ${kunci}` : ''}`);
  return k?.s ?? null;
}

/** Uang tercatat pada hari buku `dari` sampai `sampai`, sebagaimana dihitung tutup buku. */
export async function hitungKas(db: Db, dari: string, sampai: string) {
  const [m] = await db.query<{ tunai: number; qris: number; transfer: number }>(
    `SELECT COALESCE(sum(jumlah) FILTER (WHERE metode = 'tunai'), 0)::float8 AS tunai, COALESCE(sum(jumlah) FILTER (WHERE metode = 'qris'), 0)::float8 AS qris,
            COALESCE(sum(jumlah) FILTER (WHERE metode = 'transfer'), 0)::float8 AS transfer
       FROM pembayaran WHERE hitung_tutup AND tanggal_buku BETWEEN $1::date AND $2::date`, [dari, sampai]);
  const [k] = await db.query<{ n: number }>(`SELECT COALESCE(sum(jumlah), 0)::float8 AS n FROM pengeluaran_bayar WHERE hitung_tutup AND sumber = 'loket' AND tanggal_buku BETWEEN $1::date AND $2::date`, [dari, sampai]);
  return { tunai_masuk: m!.tunai, tunai_keluar: k!.n, qris: m!.qris, transfer: m!.transfer };
}

/**
 * Menolak uang tunai yang keluar melebihi isi laci menurut catatan: sisa tutup buku terakhir ditambah gerakan uang sesudahnya.
 * Sebelum tutup buku pertama, uang awal laci belum diketahui, jadi belum bisa diperiksa. Jumlahnya sengaja tidak disebut:
 * Front Office baru melihatnya setelah menghitung sendiri.
 */
export async function cekLaci(tx: Db, keluar: number) {
  const sampai = await tutupSampai(tx, 'UPDATE');
  const [awal] = await tx.query<{ n: number }>(`SELECT (uang_fisik - belum_tercatat - disetor)::float8 AS n FROM tutup_buku WHERE status <> 'dibuka' ORDER BY tanggal DESC LIMIT 1`);
  if (!awal || !sampai) return;
  const [x] = await tx.query<{ n: number }>(
    `SELECT ((SELECT COALESCE(sum(jumlah), 0) FROM pembayaran WHERE hitung_tutup AND metode = 'tunai' AND tanggal_buku > $1::date)
      - (SELECT COALESCE(sum(jumlah), 0) FROM pengeluaran_bayar WHERE hitung_tutup AND sumber = 'loket' AND tanggal_buku > $1::date))::float8 AS n`, [sampai]);
  if (keluar > awal.n + x!.n) throw conflict('Uang tunai di kas loket tidak cukup menurut catatan. Catat dulu uang masuk yang belum tercatat, atau keluarkan uangnya dari kas kantor atau rekening.', 'sumber');
}

/** Hari sebelum hari ini yang ada uang tunainya di loket tetapi belum ditutup. Baru dihitung setelah tutup buku pertama. */
export async function belumDitutup(db: Db): Promise<number> {
  const [x] = await db.query<{ n: number }>(
    `SELECT count(DISTINCT h)::int AS n FROM kas_kunci k, LATERAL (
       SELECT tanggal_buku AS h FROM pembayaran WHERE hitung_tutup AND tanggal_buku > k.tutup_sampai AND tanggal_buku < $1::date
       UNION ALL SELECT tanggal_buku FROM pengeluaran_bayar WHERE hitung_tutup AND sumber = 'loket' AND tanggal_buku > k.tutup_sampai AND tanggal_buku < $1::date) x`, [hariIni()]);
  return x!.n;
}

/** Pengeluaran (uang keluar dikurangi yang kembali) per bulan dan jenis, menurut hari bukunya. */
export const PENGELUARAN_BULANAN = `SELECT date_trunc('month', b.tanggal_buku)::date::text AS bln, x.kategori, sum(b.jumlah)::float8 AS total
    FROM pengeluaran_bayar b JOIN pengeluaran x ON x.id = b.pengeluaran_id WHERE b.tanggal_buku BETWEEN $1::date AND $2::date GROUP BY 1, 2`;
