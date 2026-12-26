import type { Db } from '../../core/db';

interface Catatan { entity: string; entity_id: string | null; meta: Record<string, unknown> | null }

const JADWAL = `SELECT j.id::text AS id, l.nama || ', ' || g.nama AS nama FROM jadwal j JOIN levels l ON l.id = j.level_id JOIN guru g ON g.id = j.guru_id WHERE j.id::text = ANY($1)`;
const LEVEL = 'SELECT id::text AS id, nama FROM levels WHERE id::text = ANY($1)';
/** Nama yang ditampilkan untuk tiap jenis data. Tanpa nominal, HP, atau email. */
const NAMA: Record<string, string> = {
  user: 'SELECT id::text AS id, name AS nama FROM users WHERE id::text = ANY($1)',
  siswa: 'SELECT id::text AS id, nama FROM siswa WHERE id::text = ANY($1)',
  registrasi: 'SELECT id::text AS id, nama FROM registrasi WHERE id::text = ANY($1)',
  enrollment: `SELECT e.id::text AS id, l.nama || ' untuk ' || s.nama AS nama FROM enrollment e JOIN levels l ON l.id = e.level_id JOIN siswa s ON s.id = e.siswa_id WHERE e.id::text = ANY($1)`,
  tagihan: `SELECT t.id::text AS id, t.nomor || ' (' || s.nama || ')' AS nama FROM tagihan t JOIN siswa s ON s.id = t.siswa_id WHERE t.id::text = ANY($1)`,
  raport: 'SELECT r.id::text AS id, s.nama FROM raport r JOIN siswa s ON s.id = r.siswa_id WHERE r.id::text = ANY($1)',
  cuti_pegawai: 'SELECT c.id::text AS id, u.name AS nama FROM cuti_pegawai c JOIN users u ON u.id = c.user_id WHERE c.id::text = ANY($1)',
  tarif: 'SELECT t.id::text AS id, coalesce(l.nama, p.name) AS nama FROM tarif t JOIN programs p ON p.id = t.program_id LEFT JOIN levels l ON l.id = t.level_id WHERE t.id::text = ANY($1)',
  tutup_buku: `SELECT id::text AS id, 'tanggal ' || to_char(tanggal, 'DD-MM-YYYY') AS nama FROM tutup_buku WHERE id::text = ANY($1)`,
  pengeluaran: 'SELECT id::text AS id, nomor AS nama FROM pengeluaran WHERE id::text = ANY($1)',
  jadwal: JADWAL, level: LEVEL, levels: LEVEL,
  buku: 'SELECT id::text AS id, judul AS nama FROM buku WHERE id::text = ANY($1)',
  guru: 'SELECT id::text AS id, nama FROM guru WHERE id::text = ANY($1)',
  ruang: 'SELECT id::text AS id, kode AS nama FROM ruang WHERE id::text = ANY($1)',
  sekolah: 'SELECT id::text AS id, nama FROM sekolah WHERE id::text = ANY($1)',
  ujian: 'SELECT id::text AS id, nama FROM ujian WHERE id::text = ANY($1)',
  pesan: 'SELECT id::text AS id, judul AS nama FROM pesan WHERE id::text = ANY($1)',
  kegiatan: 'SELECT id::text AS id, judul AS nama FROM kegiatan WHERE id::text = ANY($1)',
};

/** Menambah `objek`, yaitu nama data yang dicatat. Data yang sudah dihapus memakai nama di catatannya bila ada, dan selain itu null. */
export async function denganObjek<T extends Catatan>(db: Db, rows: T[]): Promise<(T & { objek: string | null })[]> {
  const nama = new Map<string, string>();
  await Promise.all([...new Set(rows.map((r) => r.entity))].filter((e) => NAMA[e]).map(async (e) => {
    const ids = [...new Set(rows.filter((r) => r.entity === e && r.entity_id).map((r) => r.entity_id!))];
    if (ids.length) for (const x of await db.query<{ id: string; nama: string }>(NAMA[e]!, [ids])) nama.set(`${e}:${x.id}`, x.nama);
  }));
  const teks = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return rows.map((r) => {
    const m = r.meta ?? {};
    return { ...r, objek: nama.get(`${r.entity}:${r.entity_id}`) ?? teks(m.nama) ?? teks(m.judul) ?? teks(m.nomor) ?? teks(m.bulan) ?? teks(m.thr) ?? teks(m.program) };
  });
}
