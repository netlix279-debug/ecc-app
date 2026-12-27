/** Pilihan hubungan wali dengan siswa (dipakai API, portal, dan web). */
export const WALI_HUBUNGAN = ['Orang tua', 'Keluarga', 'Kerabat'] as const;
export type WaliHubungan = (typeof WALI_HUBUNGAN)[number];

/** Pertanyaan pendaftaran yang boleh dikosongkan. Pilihan tetap supaya jawabannya bisa dihitung. */
/** Panjang alamat paling sedikit saat mendaftar. Data siswa lama tanpa alamat tetap bisa diubah. */
export const ALAMAT_MIN = 5;
export const ASAL_INFO = ['Teman atau keluarga', 'Media sosial', 'Pencarian internet', 'Brosur atau spanduk', 'Sekolah', 'Lewat depan ECC', 'Lainnya'] as const;
export const TUJUAN_KURSUS = ['Nilai sekolah', 'Persiapan ujian atau seleksi', 'Kemampuan berbahasa', 'Pekerjaan', 'Minat pribadi', 'Lainnya'] as const;
/** Teks yang disetujui pendaftar, sama di web dan yang dibacakan Front Office. */
export const TEKS_SETUJU_DATA = 'Data ini dipakai ECC untuk proses pendaftaran, administrasi belajar, dan menghubungi siswa atau wali. Data yang salah bisa diperbaiki lewat admin.';

/** Data pribadi dan bukti bayar pendaftar yang ditolak atau dibatalkan dihapus otomatis setelah sekian hari. */
export const SIMPAN_PENDAFTAR_HARI = 90;
/** Paling banyak pendaftaran dari web umum untuk semua pengunjung bersama. Front Office tetap bisa mendaftarkan siswa dari portal. */
export const MAKS_DAFTAR_ONLINE = { sejam: 40, sehari: 150 } as const;

/** Cuti siswa paling lama (bulan kalender). Lewat dari ini siswa dinonaktifkan dan membayar pendaftaran lagi. */
export const CUTI_MAKS_BULAN = 2;
/** Bulan pertama yang bebas biaya bila cuti mulai pada `tanggal` (YYYY-MM-DD). Bulan yang sudah berjalan tetap ditagih penuh, jadi hanya tanggal 1 yang langsung bebas. */
export const bulanBebasCuti = (tanggal: string) => (tanggal.endsWith('-01') ? tanggal : new Date(Date.UTC(Number(tanggal.slice(0, 4)), Number(tanggal.slice(5, 7)), 1)).toISOString().slice(0, 10));

/** Metode pembayaran (dipakai API, portal, dan web). Urutannya dipakai sebagai urutan pilihan. */
export const METODE_BAYAR = ['tunai', 'qris', 'transfer'] as const;
export type MetodeBayar = (typeof METODE_BAYAR)[number];
export const METODE_LABEL: Record<MetodeBayar, string> = { tunai: 'Tunai (cash)', qris: 'QRIS', transfer: 'Transfer bank' };

/** Jenis pengeluaran. Gaji dicatat satu angka per bulan tanpa nama, jadi tidak ada di pilihan formulir biasa. */
export const KATEGORI_PENGELUARAN = {
  operasional: 'Listrik, air, internet, sewa', perlengkapan: 'Alat tulis dan perlengkapan', buku: 'Pembelian buku', aset: 'Aset dan inventaris', perawatan: 'Perbaikan dan perawatan',
  promosi: 'Promosi', konsumsi: 'Konsumsi', transport: 'Transportasi', acara: 'Ujian dan acara', gaji: 'Gaji dan honor', thr: 'THR', lainnya: 'Lain-lain',
} as const;
export type KategoriPengeluaran = keyof typeof KATEGORI_PENGELUARAN;
/** Jenis yang hanya masuk otomatis dari Payroll, sebagai satu jumlah tanpa nama. */
export const dariPayroll = (kategori: string) => kategori === 'gaji' || kategori === 'thr';
/** Dari mana uangnya keluar. Hanya kas loket yang ikut dihitung saat tutup buku. */
export const SUMBER_KAS = { loket: 'Kas loket', kas_kantor: 'Kas kantor', rekening: 'Rekening bank' } as const;
export type SumberKas = keyof typeof SUMBER_KAS;

/** Alasan selisih stock opname yang sering dipakai; selain ini diketik sendiri. */
export const ALASAN_SELISIH = ['Stok awal', 'Hilang', 'Rusak', 'Dipakai guru atau contoh', 'Salah catat sebelumnya'] as const;

/** Tugas di satu ujian atau try out. */
export const TUGAS_UJIAN = { soal: 'Pembuat soal', penguji: 'Penguji', pengawas: 'Pengawas' } as const;
export type TugasUjian = keyof typeof TUGAS_UJIAN;

/** Nominal per pegawai yang punya bulan mulai berlaku. */
export const TARIF_GAJI = {
  gaji_pokok: 'Gaji pokok per bulan', tunjangan: 'Tunjangan tetap per bulan', honor_jam: 'Honor mengajar per jam', jatah_jam: 'Jam mengajar yang sudah termasuk gaji pokok',
  insentif_soal: 'Insentif per naskah soal', insentif_penguji: 'Insentif menguji per siswa', insentif_pengawas: 'Insentif mengawas per ujian',
} as const;
export type JenisTarifGaji = keyof typeof TARIF_GAJI;

/** Baris yang ditambahkan HR & Keuangan sendiri di slip. Koreksi bisa menambah atau mengurangi. */
export const BARIS_GAJI = { tunjangan: 'Tunjangan', bonus: 'Bonus', koreksi: 'Koreksi bulan lalu', pajak: 'Pajak (PPh)', potongan: 'Potongan lain' } as const;
export type JenisBarisGaji = keyof typeof BARIS_GAJI;
/** Hari raya keagamaan yang disebut Permenaker 6/2016. */
export const HARI_RAYA = { idul_fitri: 'Idul Fitri', natal: 'Natal', nyepi: 'Nyepi', waisak: 'Waisak', imlek: 'Imlek' } as const;
export type HariRaya = keyof typeof HARI_RAYA;
/** Baris yang ditambahkan HR & Keuangan sendiri di slip THR. */
export const BARIS_THR = { tambahan: 'Tambahan THR', pajak: 'Pajak (PPh)', potongan: 'Potongan lain' } as const;
export type JenisBarisThr = keyof typeof BARIS_THR;
/** Potongan paling banyak sekian persen dari gaji bulan itu (PP 36/2021). */
export const MAKS_POTONGAN_PERSEN = 50;
