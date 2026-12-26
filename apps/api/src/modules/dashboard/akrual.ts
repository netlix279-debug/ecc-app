/**
 * Pengakuan pendapatan (akrual) per bulan: course fee dibagi rata ke bulan yang dicakup, buku dan lain-lain saat tagihan dibuat, paket privat pada bulan tagihannya dibuat,
 * bulan yang dilewati karena cuti tidak ikut dihitung. Ujian pada bulan ujian, registrasi saat tagihannya dibuat (pendaftaran lama tanpa tagihan: saat diverifikasi). Kas = uang yang benar-benar diterima (tanggal pembayaran).
 */
export const AKRUAL_BARIS = `
    SELECT (date_trunc('month', t.periode_mulai) + make_interval(months => g))::date AS bln, 'course_fee'::text AS kat, t.jumlah::float8 / t.periode_bulan AS amt, t.id AS tagihan_id
      FROM tagihan t, generate_series(0, 23) g WHERE t.jenis = 'course_fee' AND NOT t.batal AND g < t.periode_bulan + cardinality(t.bulan_dilewati)
       AND (date_trunc('month', t.periode_mulai) + make_interval(months => g))::date <> ALL (t.bulan_dilewati)
    UNION ALL SELECT date_trunc('month', (t.created_at AT TIME ZONE 'Asia/Jakarta'))::date, t.jenis, t.jumlah, t.id FROM tagihan t WHERE (t.jenis IN ('buku','lainnya') OR t.pertemuan IS NOT NULL) AND NOT t.batal
    UNION ALL SELECT date_trunc('month', COALESCE(u.tanggal, (t.created_at AT TIME ZONE 'Asia/Jakarta')::date))::date, 'ujian', t.jumlah, t.id FROM tagihan t LEFT JOIN ujian u ON u.id = t.ujian_id WHERE t.jenis = 'ujian' AND NOT t.batal
    UNION ALL SELECT date_trunc('month', (t.created_at AT TIME ZONE 'Asia/Jakarta'))::date, 'registrasi', t.jumlah, t.id FROM tagihan t WHERE t.jenis = 'registrasi' AND NOT t.batal
    UNION ALL SELECT date_trunc('month', (decided_at AT TIME ZONE 'Asia/Jakarta'))::date, 'registrasi', biaya, NULL::uuid FROM registrasi rg WHERE status = 'approved' AND NOT dibebaskan AND biaya > 0 AND NOT EXISTS (SELECT 1 FROM tagihan tg WHERE tg.siswa_id = rg.siswa_id AND tg.jenis = 'registrasi' AND tg.created_at <= rg.decided_at)`;
