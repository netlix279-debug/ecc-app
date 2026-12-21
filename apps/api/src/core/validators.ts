import { checkEmail, checkNama, checkPhone, normalizePhone } from '@ecc/shared';
import { z } from 'zod';

/** Nama orang: hanya huruf, spasi, titik, apostrof, tanda hubung; 3-100 karakter. */
export const namaOrang = (label = 'Nama') =>
  z.string({ required_error: 'Wajib diisi' }).trim().transform((v) => v.replace(/\s+/g, ' ')).superRefine((v, ctx) => { const m = checkNama(v, label); if (m) ctx.addIssue({ code: 'custom', message: m }); });

/** Nomor HP Indonesia; disimpan tanpa spasi/tanda hubung. */
export const phoneId = z.string({ required_error: 'Wajib diisi' }).trim().transform(normalizePhone).superRefine((v, ctx) => { const m = checkPhone(v); if (m) ctx.addIssue({ code: 'custom', message: m }); });

export const emailId = z.string({ required_error: 'Wajib diisi' }).trim().toLowerCase().superRefine((v, ctx) => { const m = checkEmail(v); if (m) ctx.addIssue({ code: 'custom', message: m }); });
