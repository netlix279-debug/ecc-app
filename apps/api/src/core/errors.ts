import type { ErrorRequestHandler, RequestHandler } from 'express';
import { z, ZodError } from 'zod';

export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public field?: string) {
    super(message);
  }
}
export const forbidden = (message = 'Anda tidak memiliki akses.') => new AppError(403, 'FORBIDDEN', message);
export const conflict = (message: string, field?: string) => new AppError(409, 'CONFLICT', message, field);
/** Kesalahan isian: `field` menunjuk input yang salah agar pesannya tampil di bawah input itu. */
export const invalid = (message: string, field?: string) => new AppError(400, 'VALIDATION', message, field);

export const notFound: RequestHandler = (_req, _res, next) =>
  next(new AppError(404, 'NOT_FOUND', 'Rute tidak ditemukan.'));

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError)
    return res.status(err.status).json({ error: { code: err.code, message: err.message, ...(err.field ? { details: { [err.field]: [err.message] } } : {}) } });
  if (err instanceof ZodError)
    return res.status(400).json({ error: { code: 'VALIDATION', message: 'Periksa kembali isian Anda.', details: z.flattenError(err).fieldErrors } });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: { code: 'VALIDATION', message: 'Data yang dikirim terlalu besar.' } });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'VALIDATION', message: 'JSON tidak valid.' } });
  // permintaan yang rusak sebelum sampai ke rute: alamat dengan %xx yang salah, encoding atau charset yang tidak dikenal
  if (err instanceof URIError || (typeof err?.status === 'number' && err.status >= 400 && err.status < 500))
    return res.status(err.status ?? 400).json({ error: { code: 'VALIDATION', message: 'Permintaan tidak valid.' } });
  // karakter kosong (\u0000) tidak bisa disimpan sebagai teks atau JSON
  if (err?.code === '22021' || err?.code === '22P05') return res.status(400).json({ error: { code: 'VALIDATION', message: 'Isian memuat karakter yang tidak didukung.' } });
  if (err?.code === '22003') return res.status(400).json({ error: { code: 'VALIDATION', message: 'Angka terlalu besar.' } });
  // tanggal yang bentuknya benar tetapi tidak ada di kalender, mis. 2026-02-30
  if (err?.code === '22007' || err?.code === '22008') return res.status(400).json({ error: { code: 'VALIDATION', message: 'Tanggal tidak valid.' } });
  if (err?.code === '23505') return res.status(409).json({ error: { code: 'CONFLICT', message: 'Data sudah ada.' } });
  console.error(err);
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Terjadi kesalahan pada server.' } });
};
