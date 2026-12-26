import { z } from 'zod';

/** Pesan validasi berbahasa Indonesia untuk semua skema zod. Pesan kustom di skemanya (mis. dari regex) tetap dipakai. */
z.config({
  customError: (issue) => {
    if (issue.input === undefined || issue.input === null) return 'Wajib diisi';
    switch (issue.code) {
      case 'invalid_type':
        return 'Isian tidak valid';
      case 'too_small':
        if (issue.origin === 'string') return issue.minimum === 1 ? 'Wajib diisi' : `Minimal ${issue.minimum} karakter`;
        return issue.origin === 'array' ? `Pilih minimal ${issue.minimum}` : `Minimal ${issue.minimum}`;
      case 'too_big':
        return issue.origin === 'string' ? `Maksimal ${issue.maximum} karakter` : `Maksimal ${issue.maximum}`;
      case 'invalid_format':
        if (issue.format === 'email') return 'Format email tidak valid';
        return issue.format === 'guid' ? 'Pilihan tidak valid' : 'Format tidak sesuai';
      case 'invalid_value':
      case 'invalid_union':
        return 'Pilihan tidak valid';
      default:
        return undefined;
    }
  },
});
