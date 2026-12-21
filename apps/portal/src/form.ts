import { useState, type FormEvent } from 'react';
import { collectErrors } from '@ecc/ui';
import { ApiError } from './api';

export type Errors = Record<string, string>;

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
