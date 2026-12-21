import { z } from 'zod';

const DEV_SECRET = 'dev-only-secret-change-me-dev-only-secret';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().default(4000),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:5173,http://localhost:5174')
      .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean)),
    DATABASE_URL: z.string().optional(),
    JWT_SECRET: z.string().min(32).default(DEV_SECRET),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(14),
    BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
    COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    // jumlah proxy di depan API (Render/Railway/Vercel rewrite = 1) agar IP klien dan rate limit benar
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).optional(),
    LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    SEED_SA_EMAIL: z.string().optional(),
    SEED_SA_PASSWORD: z.string().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.NODE_ENV === 'production') {
      if (v.JWT_SECRET === DEV_SECRET) ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'wajib diisi di production' });
      if (!v.DATABASE_URL) ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'wajib diisi di production' });
    }
  });

export const env = schema.parse(process.env);
