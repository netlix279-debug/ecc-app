import type { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';

const MENIT = 15;
/**
 * Batas percobaan per 15 menit dengan pesan yang bisa dibaca pengguna. `key` menentukan siapa yang dihitung (bawaan: alamat IP).
 * `gagal` = hanya percobaan yang gagal dihitung, sehingga pemakaian normal tidak pernah terkunci.
 */
export function batasi(o: { limit: number; key?: (req: Request) => string; gagal?: (res: Response) => boolean }) {
  return rateLimit({
    windowMs: MENIT * 60 * 1000, limit: o.limit, standardHeaders: true, legacyHeaders: false,
    ...(o.key ? { keyGenerator: o.key } : {}),
    ...(o.gagal ? { skipSuccessfulRequests: true, requestWasSuccessful: (_req: Request, res: Response) => !o.gagal!(res) } : {}),
    handler: (_req, res) => { res.status(429).json({ error: { code: 'TOO_MANY_REQUESTS', message: `Terlalu banyak percobaan, coba lagi dalam ${MENIT} menit.` } }); },
  });
}
