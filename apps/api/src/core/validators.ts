import { checkEmail, checkNama, checkPassword, checkPhone, METODE_BAYAR, minPassword, normalizePhone, PASSWORD_MIN_SISWA, type Role } from '@ecc/shared';
import { z } from 'zod';
import { invalid } from './errors';

/** Nama orang: hanya huruf, spasi, titik, apostrof, tanda hubung; 3-100 karakter. */
export const namaOrang = (label = 'Nama') =>
  z.string().trim().transform((v) => v.replace(/\s+/g, ' ')).superRefine((v, ctx) => { const m = checkNama(v, label); if (m) ctx.addIssue({ code: 'custom', message: m }); });

/** Tanggal YYYY-MM-DD yang benar-benar ada di kalender. */
export const tanggalId = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal YYYY-MM-DD')
  .refine((s) => { const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; }, 'Tanggal tidak valid');
export const hariIni = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
/** Tanggal pembayaran: tidak boleh di masa depan (WIB). */
export const tanggalBayar = tanggalId.refine((s) => s <= hariIni(), 'Tanggal bayar tidak boleh di masa depan');

/** Nomor HP Indonesia; disimpan tanpa spasi/tanda hubung. */
export const phoneId = z.string().trim().transform(normalizePhone).superRefine((v, ctx) => { const m = checkPhone(v); if (m) ctx.addIssue({ code: 'custom', message: m }); });

export const emailId = z.string().trim().toLowerCase().superRefine((v, ctx) => { const m = checkEmail(v); if (m) ctx.addIssue({ code: 'custom', message: m }); });

export const metodeBayar = z.enum(METODE_BAYAR, { error: 'Pilih metode pembayaran' });

/** Password baru. Panjang minimal untuk akun portal diperiksa `periksaPassword` begitu peran akunnya diketahui. */
export const passwordBaru = z.string().superRefine((v, ctx) => { const m = checkPassword(v, PASSWORD_MIN_SISWA); if (m) ctx.addIssue({ code: 'custom', message: m }); });
export function periksaPassword(pw: string, roles: readonly Role[], field: string) {
  const m = checkPassword(pw, minPassword(roles));
  if (m) throw invalid(m, field);
}

/**
 * Membaca isian perubahan sebagian (PATCH): hanya kolom yang benar-benar dikirim yang dikembalikan.
 * Diperlukan karena `.partial()` tetap mengisi `.default()` untuk kolom yang tidak dikirim, sehingga data lama bisa ikut terhapus.
 */
export function parseSebagian<S extends z.ZodRawShape>(skema: z.ZodObject<S>, body: unknown) {
  const hasil = skema.partial().parse(body) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(hasil).filter(([k]) => Object.hasOwn(body as object, k))) as Partial<z.output<z.ZodObject<S>>>;
}
