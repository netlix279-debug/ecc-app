const BASE = ((import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_API_URL ?? '').replace(/\/$/, '');
let accessToken: string | null = null;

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

export class ApiError extends Error { constructor(public status: number, message: string, public fields: Record<string, string> = {}) { super(message); } }

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  let res: Response;
  try { res = await tracked(fetch(BASE + '/api' + path, { ...init, headers, credentials: 'include' })); }
  catch { throw new ApiError(0, 'Tidak dapat terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.'); }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const d = (data?.error?.details ?? {}) as Record<string, string[]>;
    const fields = Object.fromEntries(Object.entries(d).filter(([, v]) => v?.[0]).map(([k, v]) => [k, v[0]!]));
    throw new ApiError(res.status, data?.error?.message ?? (res.status >= 500 ? 'Server tidak dapat dihubungi atau sedang bermasalah. Coba lagi beberapa saat lagi.' : 'Terjadi kesalahan.'), fields);
  }
  return data as T;
}

export const readFile = (f: File) => new Promise<{ nama: string; tipe: string; data: string }>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok({ nama: f.name, tipe: f.type, data: String(r.result).split(',')[1] ?? '' });
  r.onerror = () => no(new Error('File tidak terbaca.'));
  r.readAsDataURL(f);
});
