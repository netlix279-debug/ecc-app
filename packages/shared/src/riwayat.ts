/**
 * Kalimat untuk menu Riwayat perubahan. Isinya kata kerja yang disambung setelah nama pelakunya; `{o}` diganti nama datanya.
 * Aksi baru yang belum ada di sini tetap terbaca lewat `kalimatRiwayat`, tetapi tambahkan kalimatnya bila membuat aksi baru.
 */
const KALIMAT: Record<string, string> = {
  login: 'masuk ke akunnya', login_failed: 'gagal masuk ke akun {o}', logout: 'keluar dari akunnya',
  refresh_reuse_detected: 'dikeluarkan dari semua perangkat karena sesi lama dipakai lagi', profile_update: 'mengubah profilnya sendiri', password_change: 'mengganti passwordnya sendiri',
  password_reset_request: 'meminta reset password', password_reset_link: 'membuat tautan reset password untuk {o}', password_reset_dismiss: 'mengabaikan permintaan reset password {o}', password_reset: 'membuat password baru lewat tautan reset',
  user_create: 'membuat akun {o}', user_update: 'mengubah akun {o}', user_roles_set: 'mengubah peran akun {o}', user_delete: 'menghapus akun {o}', seed_super_admin: 'membuat akun Super Admin pertama', guru_account_create: 'membuat akun login untuk guru {o}',

  registrasi_submit: 'mengirim pendaftaran {o}', registrasi_langsung: 'mendaftarkan siswa {o}', registrasi_bukti: 'mengunggah bukti pembayaran pendaftaran {o}', registrasi_approve: 'menyetujui pendaftaran {o}', registrasi_reject: 'menolak pendaftaran {o}', registrasi_revise: 'meminta revisi pendaftaran {o}', registrasi_cancel: 'membatalkan pendaftaran {o}', registrasi_data_dihapus: 'menghapus data pendaftar lama',
  siswa_create: 'menambah siswa {o}', siswa_update: 'mengubah data siswa {o}', siswa_active: 'mengaktifkan siswa {o}', siswa_inactive: 'menonaktifkan siswa {o}', siswa_daftar_ulang: 'mendaftarkan ulang siswa {o}',
  siswa_ubah_ajukan: 'mengajukan perubahan data siswa {o}', siswa_ubah_setujui: 'menyetujui perubahan data siswa {o}', promosi_setuju: 'mencatat {o} bersedia menerima info promo', promosi_cabut: 'menghentikan info promo untuk {o}',
  enrollment_create: 'menambah program {o}', enrollment_update: 'mengubah program {o}', enrollment_jadwal: 'mengatur jadwal {o}', enrollment_diskon: 'mengatur diskon biaya kursus {o}', enrollment_berbayar: 'melanjutkan {o} menjadi berbayar', enrollment_level: 'mengubah level {o}', enrollment_privat: 'mengatur kelas privat {o}',
  cuti_siswa_ajukan: 'mengajukan cuti siswa {o}', cuti_siswa_approve: 'menyetujui cuti siswa {o}', cuti_siswa_reject: 'menolak cuti siswa {o}', cuti_siswa_batal: 'membatalkan cuti siswa {o}', cuti_siswa_kembali: 'mencatat siswa {o} kembali dari cuti', cuti_siswa_lanjut: 'mengakhiri cuti siswa {o}', cuti_siswa_nonaktif: 'menonaktifkan siswa {o} karena cutinya melewati batas',
  cuti_pegawai_ajukan: 'mengajukan cuti untuk {o}', cuti_pegawai_approve: 'menyetujui cuti {o}', cuti_pegawai_reject: 'menolak cuti {o}', cuti_pegawai_batal: 'membatalkan cuti {o}',

  absensi_save: 'mengisi absensi kelas {o}', pertemuan_ganti_guru: 'menunjuk guru pengganti untuk kelas {o}', pertemuan_tiadakan: 'meniadakan pertemuan kelas {o}', pertemuan_jadwal_ulang: 'menjadwalkan ulang pertemuan kelas {o}', pertemuan_batal_jadwal_ulang: 'membatalkan jadwal ulang pertemuan kelas {o}', pertemuan_kembalikan: 'mengembalikan pertemuan kelas {o} seperti semula',
  komponen_nilai_save: 'mengatur komponen nilai level {o}', nilai_save: 'mengisi nilai level {o}',
  ujian_create: 'membuat ujian {o}', ujian_update: 'mengubah ujian {o}', ujian_daftar: 'mendaftarkan peserta ujian {o}', ujian_peserta_hapus: 'menghapus peserta ujian {o}', ujian_hasil_save: 'mengisi hasil ujian {o}',
  ujian_petugas_tunjuk: 'menunjuk petugas ujian {o}', ujian_petugas_selesai: 'menandai tugas ujian {o} selesai', ujian_petugas_batal_selesai: 'membatalkan tanda selesai tugas ujian {o}', ujian_petugas_hapus: 'menghapus petugas ujian {o}', ujian_penguji_pilih: 'memilih penguji di ujian {o}',
  raport_generate: 'membuat draft raport', raport_catatan: 'menulis catatan raport {o}', raport_terbit: 'menerbitkan raport {o}', raport_hapus: 'menghapus draft raport',

  tagihan_buat: 'membuat tagihan {o}', tagihan_generate: 'membuat tagihan bulanan', tagihan_ubah: 'mengubah tagihan {o}', tagihan_batal: 'membatalkan tagihan {o}', tagihan_diskon: 'memberi diskon tagihan {o}', tagihan_tutup_sisa: 'menutup sisa tagihan {o}', pembayaran_catat: 'mencatat pembayaran tagihan {o}',
  klaim_bayar_ajukan: 'mengirim bukti pembayaran tagihan {o}', klaim_bayar_setuju: 'menyetujui pembayaran siswa untuk tagihan {o}', klaim_bayar_tolak: 'menolak pembayaran siswa untuk tagihan {o}',
  koreksi_ajukan: 'mengajukan koreksi pembayaran', koreksi_approve: 'menyetujui koreksi pembayaran', koreksi_reject: 'menolak koreksi pembayaran',
  tarif_set: 'mengatur tarif {o}', tarif_hapus: 'menghapus tarif', tarif_usul: 'mengusulkan tarif', tarif_usul_approve: 'menyetujui usulan tarif', tarif_usul_reject: 'menolak usulan tarif',
  pengeluaran_ajukan: 'mengajukan pengeluaran {o}', pengeluaran_approve: 'menyetujui pengeluaran {o}', pengeluaran_reject: 'menolak pengeluaran {o}', pengeluaran_batal: 'membatalkan pengeluaran {o}', pengeluaran_bayar: 'mencatat pembayaran pengeluaran {o}', pengeluaran_lampiran: 'menambah bukti pengeluaran {o}',
  tutup_buku: 'menutup buku {o}', tutup_buku_hitung: 'menghitung uang di laci untuk tutup buku', tutup_buku_catatan: 'menambah catatan tutup buku {o}', tutup_buku_periksa: 'memeriksa tutup buku {o}', tutup_buku_buka: 'membuka lagi tutup buku {o}',
  unduh_tagihan: 'mengunduh daftar tagihan', unduh_siswa: 'mengunduh daftar siswa', unduh_laporan_principal: 'mengunduh Laporan Principal',

  payroll_lihat: 'membuka payroll {o}', payroll_lihat_data: 'membuka data gaji {o}', payroll_pegawai_buat: 'menambah data gaji pegawai', payroll_pegawai_ubah: 'mengubah data gaji pegawai {o}', payroll_tarif_simpan: 'mengatur komponen gaji pegawai', payroll_tarif_hapus: 'menghapus komponen gaji pegawai',
  payroll_kasbon_buat: 'mencatat kasbon pegawai', payroll_kasbon_ubah: 'mengubah kasbon pegawai', payroll_kasbon_hentikan: 'menghentikan kasbon pegawai', payroll_pengaturan: 'mengubah pengaturan payroll',
  payroll_buka: 'membuka payroll bulan {o}', payroll_hitung: 'menghitung ulang payroll {o}', payroll_hapus: 'menghapus payroll {o}', payroll_ajukan: 'mengajukan payroll {o}', payroll_kembalikan: 'mengembalikan payroll {o} untuk diperbaiki', payroll_setujui: 'menyetujui payroll {o}', payroll_terbit: 'menerbitkan slip gaji {o}',
  slip_lihat: 'membuka slip gaji {o}', slip_buka_kunci: 'membuka kunci slip gaji {o}', slip_baris_tambah: 'menambah baris di slip gaji', slip_baris_hapus: 'menghapus baris di slip gaji',

  honor_berubah: 'mengubah dasar honor yang sudah masuk slip gaji',
  thr_lihat: 'membuka rincian {o}', thr_buka: 'menyiapkan {o}', thr_ubah_dasar: 'mengubah dasar perhitungan THR', thr_ubah_tanggal: 'mengubah tanggal THR', thr_ajukan: 'mengajukan {o}', thr_kembalikan: 'mengembalikan {o} untuk diperbaiki', thr_setujui: 'menyetujui {o}', thr_terbit: 'menerbitkan slip {o}', thr_hapus: 'menghapus {o}',
  opname_mulai: 'memulai stock opname {o}', opname_ajukan: 'mengajukan hasil stock opname {o}', opname_setujui: 'menyetujui stock opname {o}', opname_kembalikan: 'mengembalikan stock opname {o} untuk dihitung lagi', opname_batal: 'membatalkan stock opname {o}',
  pembelian_buku_terima: 'mencatat penerimaan buku {o}', pembelian_buku_batal_terima: 'membatalkan penerimaan buku {o}', pembelian_buku_tutup: 'menutup pembelian buku {o}',

  ruang_create: 'menambah ruang {o}', ruang_update: 'mengubah ruang {o}', sekolah_create: 'menambah sekolah {o}', sekolah_update: 'mengubah sekolah {o}', sekolah_gabung: 'menggabungkan nama sekolah menjadi {o}',
  kegiatan_create: 'menambah {o} ke kalender', kegiatan_update: 'mengubah {o} di kalender', kegiatan_delete: 'menghapus {o} dari kalender',
  pesan_ajukan: 'mengajukan pesan {o}', pesan_setujui: 'menyetujui pesan {o}', pesan_tolak: 'menolak pesan {o}',
  alert_buat: 'menambah alert', alert_ubah: 'mengubah alert', alert_hapus: 'menghapus alert', settings_update: 'mengubah pengaturan',
};

/** Data master memakai aksi yang sama untuk semua jenisnya, misalnya `guru_change_request`. */
const JENIS: Record<string, string> = { level: 'level', buku: 'buku', guru: 'guru', jadwal: 'jadwal' };
const MASTER: Record<string, string> = {
  create: 'menambah {j} {o}', submit: 'mengajukan {j} {o}', update: 'mengubah {j} {o}', change_request: 'mengajukan perubahan {j} {o}', deactivate_request: 'mengajukan penonaktifan {j} {o}', activate_request: 'mengajukan pengaktifan {j} {o}',
};
const KEPUTUSAN: Record<string, string> = { approval_approved: 'menyetujui pengajuan {j} {o}', approval_rejected: 'menolak pengajuan {j} {o}', approval_needs_revision: 'meminta revisi pengajuan {j} {o}', approval_cancelled: 'membatalkan pengajuan {j} {o}' };

const pola = (action: string, entity: string): string => {
  if (KALIMAT[action]) return KALIMAT[action]!;
  const j = JENIS[entity] ?? '';
  if (KEPUTUSAN[action]) return KEPUTUSAN[action]!.replace('{j}', j);
  const m = j && action.startsWith(`${entity}_`) ? MASTER[action.slice(entity.length + 1)] : undefined;
  return m ? m.replace('{j}', j) : `mencatat ${action.replace(/_/g, ' ')} {o}`;
};
const PELAKU: Record<string, string> = { login_failed: 'Seseorang', password_reset_request: 'Seseorang', registrasi_submit: 'Pendaftar', registrasi_bukti: 'Pendaftar' };

/** "Principal Contoh menyetujui tarif". Tanpa pelaku berarti dari halaman publik atau otomatis oleh sistem. */
export function kalimatRiwayat(l: { action: string; entity: string; actor_name?: string | null; objek?: string | null }): string {
  const siapa = l.actor_name ?? PELAKU[l.action] ?? 'Sistem';
  return `${siapa} ${pola(l.action, l.entity).replace('{o}', l.objek ?? '')}`.replace(/\s+/g, ' ').trim();
}

const KOLOM_GAJI: Record<string, string> = {
  jabatan: 'jabatan', mulai: 'tanggal mulai', selesai: 'tanggal berhenti', nik: 'NIK', npwp: 'NPWP', bank: 'bank', no_rekening: 'nomor rekening', atas_nama: 'nama pemilik rekening',
  bpjs_kesehatan: 'BPJS Kesehatan', bpjs_tk: 'BPJS Ketenagakerjaan', bpjs_jp: 'Jaminan Pensiun', bpjs_dasar: 'dasar iuran BPJS',
};
/** Baris kedua di Riwayat perubahan untuk perubahan yang menyangkut tujuan uang: apa yang berubah, atau isi lama dan barunya. */
export function rincianRiwayat(l: { action: string; meta?: Record<string, unknown> | null }): string | null {
  const m = l.meta ?? {};
  if (l.action === 'payroll_pegawai_ubah' && Array.isArray(m.kolom)) return m.kolom.length ? `Yang berubah: ${m.kolom.map((k) => KOLOM_GAJI[String(k)] ?? String(k)).join(', ')}` : null;
  const info = l.action === 'settings_update' ? (m.info_pembayaran as { dari?: string | null; menjadi?: string } | undefined) : undefined;
  return info ? `Info pembayaran semula "${info.dari || 'kosong'}", menjadi "${info.menjadi || 'kosong'}"` : null;
}

/** Aksi yang kalimatnya memuat kata yang dicari, supaya pencarian mengikuti yang terbaca di layar. */
export function aksiRiwayat(cari: string): string[] {
  const q = cari.trim().toLowerCase();
  if (!q) return [];
  const master = Object.keys(JENIS).flatMap((j) => Object.entries(MASTER).map(([k, v]) => [`${j}_${k}`, v.replace('{j}', j)] as const));
  const keputusan = Object.entries(KEPUTUSAN).map(([k, v]) => [k, v.replace(' {j}', '')] as const);
  return [...Object.entries(KALIMAT), ...master, ...keputusan].filter(([, v]) => v.replace(/ ?\{o\}/g, '').toLowerCase().includes(q)).map(([k]) => k);
}
