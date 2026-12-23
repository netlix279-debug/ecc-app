import { satuPerSatu } from '@ecc/ui';

const BASE = ((import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_API_URL ?? '').replace(/\/$/, '');
let accessToken: string | null = null;
/** `diam` = tanpa penanda "sedang memuat" (permintaan latar belakang). */
type Opsi = RequestInit & { diam?: boolean };
let refreshing: Promise<boolean> | null = null;


/** Penanda "sedang memuat" global: html[data-busy] aktif selama ada permintaan berjalan (ditunda 150 ms agar tidak berkedip). */
let inflight = 0;
let busyTimer: ReturnType<typeof setTimeout> | undefined;
function busy(delta: 1 | -1) {
  inflight += delta;
  if (inflight > 0 && busyTimer === undefined) busyTimer = setTimeout(() => document.documentElement.setAttribute('data-busy', ''), 150);
  if (inflight <= 0) { inflight = 0; clearTimeout(busyTimer); busyTimer = undefined; document.documentElement.removeAttribute('data-busy'); }
}
async function tracked<T>(p: Promise<T>): Promise<T> { busy(1); try { return await p; } finally { busy(-1); } }

export const setToken = (t: string | null) => { accessToken = t; };

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields: Record<string, string> = {}) { super(message); }
}

/** Mengambil pesan pertama per field dari `error.details` (hasil validasi API). */
export function fieldsOf(data: { error?: { details?: Record<string, string[]> } } | null): Record<string, string> {
  const d = data?.error?.details ?? {};
  return Object.fromEntries(Object.entries(d).filter(([, v]) => v?.[0]).map(([k, v]) => [k, v[0]!]));
}

async function raw(path: string, init: Opsi = {}) {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  const { diam, ...opsi } = init;
  const p = fetch(BASE + '/api' + path, { ...opsi, headers, credentials: 'include' });
  return diam ? p : tracked(p);
}

/** Mencoba memperbarui access token lewat cookie refresh. Satu proses refresh dipakai bersama. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const res = await satuPerSatu(() => raw('/auth/refresh', { method: 'POST' }));
      if (!res.ok) return false;
      accessToken = (await res.json()).accessToken;
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function api<T = unknown>(path: string, init: Opsi = {}): Promise<T> {
  let res = await raw(path, init);
  if (res.status === 401 && !path.startsWith('/auth/') && (await refreshSession())) res = await raw(path, init);
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.message ?? (res.status >= 500 ? 'Server tidak dapat dihubungi atau sedang bermasalah. Pastikan API berjalan, lalu coba lagi.' : 'Terjadi kesalahan.'), fieldsOf(data));
  return data as T;
}

/** Mengambil berkas (mis. bukti bayar) dengan token; hasilnya Blob untuk ditampilkan. */
export async function apiBlob(path: string): Promise<Blob> {
  let res = await raw(path);
  if (res.status === 401 && (await refreshSession())) res = await raw(path);
  if (!res.ok) throw new ApiError(res.status, 'Berkas tidak dapat dimuat.');
  return res.blob();
}
