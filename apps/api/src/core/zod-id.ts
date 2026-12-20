import { z } from 'zod';

/** Pesan validasi berbahasa Indonesia untuk semua skema zod. Pesan kustom (mis. dari regex) tetap dipakai. */
z.setErrorMap((issue, ctx) => {
  switch (issue.code) {
    case z.ZodIssueCode.invalid_type:
      return { message: issue.received === 'undefined' || issue.received === 'null' ? 'Wajib diisi' : 'Isian tidak valid' };
    case z.ZodIssueCode.too_small:
      if (issue.type === 'string') return { message: issue.minimum === 1 ? 'Wajib diisi' : `Minimal ${issue.minimum} karakter` };
      if (issue.type === 'array') return { message: `Pilih minimal ${issue.minimum}` };
      return { message: `Minimal ${issue.minimum}` };
    case z.ZodIssueCode.too_big:
      if (issue.type === 'string') return { message: `Maksimal ${issue.maximum} karakter` };
      return { message: `Maksimal ${issue.maximum}` };
    case z.ZodIssueCode.invalid_string:
      if (issue.validation === 'email') return { message: 'Format email tidak valid' };
      if (issue.validation === 'uuid') return { message: 'Pilihan tidak valid' };
      return { message: 'Format tidak sesuai' };
    case z.ZodIssueCode.invalid_enum_value:
      return { message: 'Pilihan tidak valid' };
    default:
      return { message: ctx.defaultError };
  }
});
