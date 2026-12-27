import type { Response } from 'express';
import { z } from 'zod';
import { invalid } from './errors';

const MAX_BUKTI = 2 * 1024 * 1024;
/** Lampiran (bukti bayar, nota): foto atau PDF dalam base64. */
export const buktiSchema = z.object({ nama: z.string().trim().min(1).max(120), tipe: z.enum(['image/jpeg', 'image/png', 'application/pdf']), data: z.string().min(10) });
export type Bukti = z.infer<typeof buktiSchema>;

/** Isi berkas diperiksa, bukan hanya tipe yang disebut pengirim. */
export function decodeBukti(b: Bukti, isian = 'bukti') {
  const buf = Buffer.from(b.data, 'base64');
  if (buf.length === 0 || buf.length > MAX_BUKTI) throw invalid('Ukuran bukti maksimal 2 MB.', isian);
  const magic = { 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'application/pdf': [0x25, 0x50, 0x44, 0x46] }[b.tipe];
  if (!magic.every((v, i) => buf[i] === v)) throw invalid('Isi file tidak sesuai tipe (JPG, PNG, atau PDF).', isian);
  return buf;
}

export function kirimBukti(res: Response, tipe: string, data: Buffer) {
  res.set({ 'Content-Type': tipe, 'Content-Disposition': 'inline; filename="bukti"', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; sandbox" });
  res.send(Buffer.from(data));
}
