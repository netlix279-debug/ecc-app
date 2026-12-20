import { useState, type FormEvent } from 'react';
import { ApiError } from './api';

export type Errors = Record<string, string>;

function messageOf(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): string {
  const v = el.validity;
  if (v.valueMissing) return el instanceof HTMLSelectElement ? 'Wajib dipilih' : el.type === 'file' ? 'Wajib memilih file' : 'Wajib diisi';
  if (v.typeMismatch) return el.type === 'email' ? 'Format email tidak valid' : 'Format tidak valid';
  if (v.tooShort) return `Minimal ${(el as HTMLInputElement).minLength} karakter`;
  if (v.tooLong) return `Maksimal ${(el as HTMLInputElement).maxLength} karakter`;
  if (v.rangeUnderflow) return `Minimal ${(el as HTMLInputElement).min}`;
  if (v.rangeOverflow) return `Maksimal ${(el as HTMLInputElement).max}`;
  if (v.patternMismatch) return 'Format tidak sesuai';
  return 'Isian tidak valid';
}

/** Memeriksa semua input ber-`name` pada form dan mengembalikan pesan Indonesia per field (tanpa gelembung bawaan browser). */
export function collectErrors(form: HTMLFormElement): Errors {
  const out: Errors = {};
  for (const el of Array.from(form.elements) as (HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)[]) {
    if (!el.name || !el.willValidate || el.checkValidity()) continue;
    out[el.name] ??= messageOf(el);
  }
  return out;
}

/**
 * Pola form standar: validasi klien lalu kirim; kesalahan dari server yang menyebut field ditampilkan di bawah input itu,
 * sedangkan kesalahan umum (mis. "Email atau password salah") tampil di `error` dekat tombol kirim.
 */
export function useForm() {
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const fail = (err: unknown) => {
    if (err instanceof ApiError && Object.keys(err.fields).length) { setErrors(err.fields); setError(''); }
    else setError(err instanceof Error ? err.message : 'Terjadi kesalahan.');
  };
  const clear = () => { setErrors({}); setError(''); };

  const submit = (fn: (e: FormEvent<HTMLFormElement>) => Promise<unknown> | unknown) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const local = collectErrors(form);
    if (Object.keys(local).length) {
      setErrors(local); setError('');
      queueMicrotask(() => (form.querySelector('[aria-invalid="true"]') as HTMLElement | null)?.focus());
      return;
    }
    clear(); setBusy(true);
    try { await fn(e); } catch (err) {
      fail(err);
      queueMicrotask(() => (form.querySelector('[aria-invalid="true"]') as HTMLElement | null)?.focus());
    } finally { setBusy(false); }
  };
  return { errors, error, busy, submit, fail, clear, setErrors, setError };
}
