import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { api } from './api';
import Loading from './components/Loading';
import { useRealtime } from '@ecc/ui';

export interface Paged<T> { items: T[]; /** null = jumlah seluruhnya bukan untuk peran ini; lihat ada_lagi */ total: number | null; ada_lagi?: boolean; page: number; pageSize: number }

/** Nilai awal dari alamat halaman (mis. `?q=` yang diisi pencarian di navbar). */
export const dariUrl = (kunci: string, bawaan = '') => new URLSearchParams(window.location.search).get(kunci) ?? bawaan;

/** Daftar yang memuat ulang sendiri saat datanya berubah di server. Halaman yang sedang diisi (absensi, nilai, peserta ujian) sengaja tidak ada di sini. */
const SEGAR: [RegExp, string[]][] = [
  [/^\/registrasi$/, ['registrasi']], [/^\/approvals$/, ['approvals', 'master']], [/^\/master\//, ['master', 'approvals', 'opname-buku', 'pembelian-buku']], [/^\/opname-buku$/, ['opname-buku']], [/^\/pembelian-buku$/, ['pembelian-buku', 'pengeluaran']], [/^\/siswa-perubahan$/, ['siswa-perubahan']],
  [/^\/sekolah$/, ['sekolah']], [/^\/siswa$/, ['siswa', 'cuti', 'registrasi', 'siswa-perubahan', 'keuangan']], [/^\/keuangan\/tagihan$/, ['keuangan', 'cuti', 'registrasi', 'ujian', 'siswa']], [/^\/pesan$/, ['pesan']],
  [/^\/pengeluaran$/, ['pengeluaran', 'keuangan']], [/^\/payroll(\/thr)?$/, ['payroll', 'pengeluaran']], [/^\/payroll\/pegawai$/, ['payroll', 'access']], [/^\/tutup-buku$/, ['tutup-buku', 'keuangan']], [/^\/keuangan\/koreksi$/, ['keuangan']],
  [/^\/cuti\//, ['cuti', 'pertemuan', 'keuangan']], [/^\/raport$/, ['raport']], [/^\/akademik\/ujian$/, ['ujian']], [/^\/access\/users$/, ['access', 'master', 'approvals', 'registrasi', 'siswa']],
];
const topikDaftar = (path: string) => SEGAR.find(([re]) => re.test(path))?.[1] ?? [];

/** Semua tabel dan daftar memuat 8 baris per halaman, di laptop maupun HP. */
export const BARIS = 8;

/** Daftar server-side: pencarian (ditunda 300 ms), halaman, dan reload manual. Query tambahan lewat `extra`, isi awal pencarian lewat `awal`. */
export function usePaged<T, X extends object = object>(path: string, extra?: Record<string, string>, awal = '') {
  const [q, setQ] = useState(awal);
  const [search, setSearch] = useState(awal);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<(Paged<T> & X) | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const extraKey = JSON.stringify(extra ?? {});
  const seq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => { setSearch(q); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => { setPage(1); }, [path, extraKey]);

  useEffect(() => {
    const id = ++seq.current;
    const sp = new URLSearchParams({ pageSize: String(BARIS), ...(extra ?? {}), page: String(page), ...(search ? { q: search } : {}) });
    api<Paged<T> & X>(`${path}${path.includes('?') ? '&' : '?'}${sp}`)
      .then((d) => {
        if (id !== seq.current) return;
        // halaman terakhir terhapus (mis. data berkurang): mundur satu halaman
        if (d.items.length === 0 && d.total !== 0 && page > 1) setPage(d.total === null ? page - 1 : Math.ceil(d.total / d.pageSize));
        else { setData(d); setError(''); }
      })
      .catch((e) => { if (id !== seq.current) return; setError(e.message); setData((d) => d ?? ({ items: [], total: 0, page: 1, pageSize: BARIS } as Paged<T> & X)); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, extraKey, page, search, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  useRealtime(topikDaftar(path), reload);
  return { data, items: data?.items ?? [], error, q, setQ, page, setPage, reload };
}

export function SearchBox({ value, onChange, placeholder = 'Cari…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="searchbox">
      <Search size={16} aria-hidden />
      <input type="search" value={value} placeholder={placeholder} aria-label="Cari" onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function Pager({ data, onPage }: { data: Paged<unknown> | null; onPage: (p: number) => void }) {
  if (!data) return <Loading />;
  if (data.total === 0 || (data.total === null && data.page === 1 && !data.ada_lagi)) return null;
  const tanpaJumlah = data.total === null, total = data.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / data.pageSize));
  const from = (data.page - 1) * data.pageSize + 1;
  const to = Math.min(total, data.page * data.pageSize);
  return (
    <nav className="pager" aria-label="Halaman">
      <span className="muted">{!tanpaJumlah && `${from}–${to} dari ${total}`}</span>
      <div className="actions">
        <button className="icon-btn" disabled={data.page <= 1} onClick={() => onPage(data.page - 1)} aria-label="Halaman sebelumnya"><ChevronLeft size={18} /></button>
        <span>Hal. {data.page}{!tanpaJumlah && ` / ${pages}`}</span>
        <button className="icon-btn" disabled={tanpaJumlah ? !data.ada_lagi : data.page >= pages} onClick={() => onPage(data.page + 1)} aria-label="Halaman berikutnya"><ChevronRight size={18} /></button>
      </div>
    </nav>
  );
}

/** Halaman untuk daftar yang datanya sudah dimuat seluruhnya. Kembali ke halaman 1 saat `kunci` (pencarian, saringan, tanggal) berubah. */
export function Potong<T>({ rows, kunci = '', children }: { rows: T[]; kunci?: string; children: (items: T[], pager: ReactNode) => ReactNode }) {
  const [hal, setHal] = useState({ kunci, page: 1 });
  const page = hal.kunci === kunci ? Math.min(hal.page, Math.max(1, Math.ceil(rows.length / BARIS))) : 1;
  const pager = <Pager data={{ items: rows, total: rows.length, page, pageSize: BARIS }} onPage={(p) => setHal({ kunci, page: p })} />;
  return <>{children(rows.slice((page - 1) * BARIS, page * BARIS), rows.length > BARIS && pager)}</>;
}
