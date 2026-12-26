import type { Db } from '../../core/db';

/** Ejaan resmi bila sekolahnya ada di daftar ("smp negeri 53 jakarta" menjadi "SMPN 53 Jakarta"), selain itu tulisan pengirimnya. */
export async function namaResmi(db: Db, nama: string | null | undefined): Promise<string | null> {
  if (!nama) return null;
  const [s] = await db.query<{ nama: string }>('SELECT nama FROM sekolah WHERE sekolah_kunci(nama) = sekolah_kunci($1)', [nama]);
  return s?.nama ?? nama;
}

/** Mengganti nama sekolah di data siswa, pendaftaran, dan pengajuan perubahan yang menunggu. Mengembalikan jumlah siswa yang berubah. */
export async function gantiNama(tx: Db, dari: string, ke: string): Promise<number> {
  const siswa = await tx.query('UPDATE siswa SET sekolah = $2, updated_at = now() WHERE sekolah_kunci(sekolah) = sekolah_kunci($1) AND sekolah <> $2 RETURNING id', [dari, ke]);
  await tx.query('UPDATE registrasi SET sekolah = $2 WHERE sekolah_kunci(sekolah) = sekolah_kunci($1) AND sekolah <> $2', [dari, ke]);
  await tx.query(`UPDATE siswa_perubahan SET payload = jsonb_set(payload, '{sekolah}', to_jsonb($2::text)) WHERE status = 'pending' AND sekolah_kunci(payload->>'sekolah') = sekolah_kunci($1)`, [dari, ke]);
  return siswa.length;
}
