import { checkEmail, checkNama, checkPhone, METODE_BAYAR, normalizePhone } from '@ecc/shared';
import { z } from 'zod';

/** Nama orang: hanya huruf, spasi, titik, apostrof, tanda hubung; 3-100 karakter. */
export const namaOrang = (label = 'Nama') =>
  z.string({ required_error: 'Wajib diisi' }).trim().transform((v) => v.replace(/\s+/g, ' ')).superRefine((v, ctx) => { const m = checkNama(v, label); if (m) ctx.addIssue({ code: 'custom', message: m }); });

/** Tanggal YYYY-MM-DD yang benar-benar ada di kalender. */
export const tanggalId = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal YYYY-MM-DD')
  .refine((s) => { const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; }, 'Tanggal tidak valid');
export const hariIni = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
/** Tanggal pembayaran: tidak boleh di masa depan (WIB). */
export const tanggalBayar = tanggalId.refine((s) => s <= hariIni(), 'Tanggal bayar tidak boleh di masa depan');

/** Nomor HP Indonesia; disimpan tanpa spasi/tanda hubung. */
export const phoneId = z.string({ required_error: 'Wajib diisi' }).trim().transform(normalizePhone).superRefine((v, ctx) => { const m = checkPhone(v); if (m) ctx.addIssue({ code: 'custom', message: m }); });

export const emailId = z.string({ required_error: 'Wajib diisi' }).trim().toLowerCase().superRefine((v, ctx) => { const m = checkEmail(v); if (m) ctx.addIssue({ code: 'custom', message: m }); });

export const metodeBayar = z.enum(METODE_BAYAR, { errorMap: () => ({ message: 'Pilih metode pembayaran' }) });
