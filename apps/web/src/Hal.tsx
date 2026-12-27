export interface Halaman<X> { items: X[]; total: number; page: number; pageSize: number }
/** Semua daftar siswa memuat 8 baris per halaman, sama dengan portal. */
export const BARIS = 8;

export default function Hal({ d, onPage }: { d: Halaman<unknown>; onPage: (n: number) => void }) {
  const pages = Math.ceil(d.total / d.pageSize);
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <button disabled={d.page <= 1} onClick={() => onPage(d.page - 1)}>Sebelumnya</button>
      <span className="muted">Hal. {d.page} / {pages}</span>
      <button disabled={d.page >= pages} onClick={() => onPage(d.page + 1)}>Berikutnya</button>
    </div>
  );
}
