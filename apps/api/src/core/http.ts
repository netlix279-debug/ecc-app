import type { Request, RequestHandler, Response } from 'express';

/** Membungkus handler async agar error masuk ke error handler Express. */
export const h = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler => (req, res, next) => {
  fn(req, res).catch(next);
};
