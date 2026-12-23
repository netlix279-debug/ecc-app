import type { Role } from '@ecc/shared';

/** `untuk` = peran yang melihat bagian ini; tanpa nilai berarti semua peran yang bisa membuka modulnya. */
export interface Bagian { judul: string; langkah: string[]; untuk?: Role[] }
export interface Panduan { ringkas: string; bagian: Bagian[]; catatan?: { teks: string; untuk?: Role[] }[] }

const SEMUA_STAF: Role[] = ['SA', 'Admin', 'Staff'];
const PENYETUJU: Role[] = ['SA', 'Admin'];
const PENGISI: Role[] = ['SA', 'Admin', 'Staff', 'Guru'];

/** Langkah yang sama untuk Guru, Level, Buku, dan Jadwal (halaman data master yang perlu persetujuan). */
const ubahMaster = (untuk: Role[]): Bagian => ({
  judul: 'Mengubah atau menonaktifkan', untuk,
  langkah: ['Cari datanya, lalu klik ikon pensil (Ubah) atau ikon daya merah (Nonaktifkan) di kolom Aksi.', 'Baca popupnya, lalu klik tombol konfirmasinya. Klik Batal bila salah klik.', 'Simpan perubahan. Data lama tetap dipakai sampai pengajuan disetujui.', 'Data yang nonaktif bisa diajukan lagi dengan ikon daya (Aktifkan).'],
});
const APPROVAL = 'Setiap data baru atau perubahan masuk ke menu Persetujuan. Data baru bisa dipakai setelah disetujui.';

/** Panduan umum, tampil paling atas dan berlaku untuk semua peran. */
export const PANDUAN_UMUM: Panduan = {
  ringkas: 'Hal-hal yang berlaku di semua halaman portal.',
  bagian: [
    { judul: 'Mencari data', langkah: ['Ketik minimal 2 huruf di kolom Cari di bagian atas. Di HP, ketuk ikon kaca pembesar.', 'Klik salah satu hasil untuk membuka halamannya.', 'Hasil yang muncul hanya data yang boleh Anda lihat.'] },
    { judul: 'Melihat pekerjaan yang menunggu', untuk: PENGISI, langkah: ['Angka di lonceng dan di menu berubah sendiri begitu ada yang masuk, disertai pemberitahuan di kanan bawah. Tidak perlu memuat ulang halaman.', 'Klik ikon lonceng di kanan atas.', 'Klik salah satu baris untuk membuka halamannya. Angka di menu samping menunjukkan jumlah yang menunggu.'] },
    { judul: 'Memakai ikon di kolom Aksi', langkah: ['Arahkan kursor ke ikon untuk membaca namanya. Di HP, namanya tertulis di samping ikon.', 'Klik ikonnya. Popup menampilkan data yang Anda pilih dan akibatnya.', 'Klik tombol konfirmasi untuk melanjutkan, atau Batal bila salah klik. Ikon mata hanya menampilkan data, jadi langsung terbuka.'] },
    { judul: 'Menutup popup', langkah: ['Klik tanda silang atau tombol Tutup di kanan atas popup.', 'Isian yang belum disimpan tidak ikut tersimpan.'] },
    { judul: 'Membaca warna status', langkah: ['Hijau berarti selesai atau aktif.', 'Kuning berarti menunggu, misalnya menunggu persetujuan atau belum dibayar.', 'Merah berarti terlambat, ditolak, atau alpa. Abu-abu berarti nonaktif atau dibatalkan.'] },
    { judul: 'Membuka rincian di HP', langkah: ['Daftar di HP menampilkan nama, satu info penting, dan statusnya.', 'Ketuk kartunya untuk melihat data lain dan tombol aksinya. Ketuk lagi untuk menutup.'] },
    { judul: 'Mengulang tur singkat', langkah: ['Klik lingkaran inisial nama Anda di kanan atas.', 'Pilih Lihat tur singkat. Tur ini juga tampil sendiri saat Anda pertama kali masuk di sebuah perangkat.'] },
    { judul: 'Mengganti nama atau password', langkah: ['Klik lingkaran inisial nama Anda di kanan atas, lalu pilih Profil saya.', 'Isi password saat ini dan password baru, lalu klik Ganti password. Anda akan keluar dari perangkat lain.'] },
    { judul: 'Lupa password', langkah: ['Di halaman masuk, klik Lupa password dan isi email Anda.', 'SA mengirimkan tautan kepada Anda. Tautan berlaku 24 jam dan hanya sekali pakai.', 'Buka tautan itu, lalu buat password baru.'] },
  ],
};

/** Kunci = alamat menu di menu.ts. Menu baru: tambahkan panduannya di sini. */
export const PANDUAN: Record<string, Panduan> = {
  '/': {
    ringkas: 'Pekerjaan hari ini, lalu ringkasan siswa dan keuangan.',
    bagian: [
      { judul: 'Menyiapkan portal pertama kali', untuk: PENYETUJU, langkah: ['Lihat daftar Siapkan portal di bagian atas.', 'Klik langkah yang belum tercentang untuk membuka halamannya, lalu isi datanya.', 'Langkah tercentang sendiri setelah datanya ada dan disetujui. Daftarnya hilang setelah semuanya selesai.'] },
      { judul: 'Mengisi absensi kelas hari ini', untuk: ['Guru'], langkah: ['Lihat Kelas hari ini, lalu klik Isi absensi. Daftar siswanya langsung terbuka.', 'Periksa juga Absensi belum diisi, yaitu pertemuan 14 hari terakhir yang terlewat.'] },
      { judul: 'Melihat yang perlu dikerjakan', untuk: SEMUA_STAF, langkah: ['Klik salah satu kotak di Perlu dikerjakan untuk membuka halamannya.'] },
      { judul: 'Membaca ringkasan siswa', langkah: ['Lihat jumlah siswa aktif, persentase kehadiran 30 hari, dan siswa yang sering alpa.', 'Guru hanya melihat angka dari siswa di kelasnya.'] },
      { judul: 'Membaca ringkasan keuangan', untuk: ['SA', 'Admin', 'Principal'], langkah: ['Pilih bulan di bagian Keuangan.', 'Uang diterima adalah pembayaran yang tercatat pada bulan itu.', 'Pendapatan bulan ini dihitung pada bulan kursusnya. Paket 4 bulan, misalnya, dibagi rata ke 4 bulan.', 'Belum dibayar siswa adalah tagihan yang belum lunas. Terlambat dibayar adalah yang sudah lewat jatuh tempo.'] },
    ],
  },
  '/kalender': {
    ringkas: 'Menunjukkan kapan kelas masuk dan kapan libur.',
    bagian: [
      { judul: 'Melihat jadwal seminggu', langkah: ['Kolom adalah hari, baris adalah jam. Warna kartu menunjukkan programnya.', 'Klik satu kelas. Semua pertemuannya dalam minggu itu menyala bersama, dan hari, jam, serta ruangnya tampil di atas papan.', 'Klik panah untuk pindah minggu, atau pilih tanggal di kotak tanggal.', 'Di HP, ketuk harinya untuk melihat kelas pada hari itu. Titik di bawah tanggal berarti ada kelas.'] },
      { judul: 'Mencari kelas tertentu', langkah: ['Klik nama program di atas papan untuk menampilkan program itu saja.', 'Pilih nama di kotak Guru untuk menampilkan kelas satu guru.', 'Klik Per kelas untuk melihat satu baris per kelas. Klik Papan mingguan untuk kembali.'] },
      { judul: 'Melihat kelas masuk atau libur', langkah: ['Hari libur berwarna merah. Kelas pada hari itu dicoret dan ditandai "Tidak masuk".', 'Libur dan kegiatan enam minggu ke depan ada di daftar di bawah papan. Klik tanggalnya untuk membuka minggu itu.'] },
      { judul: 'Mengatur waktu libur', untuk: SEMUA_STAF, langkah: ['Klik Atur libur atau kegiatan.', 'Isi judul, pilih Libur, lalu isi tanggal mulai dan tanggal selesai.', 'Pilih siapa yang bisa melihatnya, lalu klik Simpan. Siswa dan guru langsung melihatnya.'] },
      { judul: 'Mengubah atau membatalkan libur', untuk: SEMUA_STAF, langkah: ['Buka minggunya, lalu cari liburnya di daftar Libur dan kegiatan di bawah papan.', 'Klik ikon pensil (Ubah) untuk memperbaiki.', 'Klik ikon mata dicoret (Sembunyikan) bila libur batal. Kelas pada tanggal itu kembali ditandai masuk.'] },
      { judul: 'Menunjuk guru pengganti', untuk: SEMUA_STAF, langkah: ['Klik kelasnya di papan, lalu klik Guru berhalangan di baris tanggalnya.', 'Centang pertemuan lain bila gurunya berhalangan lebih dari satu kali.', 'Pilih guru pengganti. Guru yang jamnya bentrok tidak bisa dipilih.', 'Isi alasan, lalu klik Simpan dan konfirmasi.'] },
      { judul: 'Meniadakan satu pertemuan', untuk: SEMUA_STAF, langkah: ['Klik kelasnya di papan, lalu klik Guru berhalangan di baris tanggalnya.', 'Di Tindakan, pilih Tiadakan pertemuan.', 'Isi alasan, lalu klik Simpan dan konfirmasi.'] },
      { judul: 'Mengembalikan ke jadwal biasa', untuk: SEMUA_STAF, langkah: ['Klik kelasnya di papan, lalu klik Ubah guru pengganti (atau Ubah pertemuan bila ditiadakan).', 'Klik Kembalikan ke guru asli. Tombol ini ditolak bila absensinya sudah diisi guru pengganti.'] },
      { judul: 'Bila Anda digantikan atau menggantikan', untuk: ['Guru'], langkah: ['Beri tahu kantor bila Anda berhalangan. Staff atau Admin yang menunjuk pengganti.', 'Kelas yang Anda gantikan muncul di kalender Anda dengan tanda "Menggantikan".', 'Pertemuan Anda yang diajar guru lain bertanda "Digantikan".'] },
      { judul: 'Menghapus permanen', untuk: ['SA'], langkah: ['Cari liburnya di daftar Libur dan kegiatan, lalu klik ikon tempat sampah (Hapus). Data yang dihapus tidak bisa dikembalikan.'] },
    ],
    catatan: [{ teks: 'Libur, kegiatan, dan guru pengganti langsung berlaku tanpa persetujuan.', untuk: SEMUA_STAF }, { teks: 'Guru pengganti hanya berlaku pada tanggal yang dipilih. Jadwal utama tidak berubah. Alasannya tidak terlihat oleh siswa dan guru.', untuk: SEMUA_STAF }],
  },
  '/siswa': {
    ringkas: 'Data siswa yang pendaftarannya sudah disetujui, beserta program, level, dan jadwalnya.',
    bagian: [
      { judul: 'Melihat data siswa', langkah: ['Cari dengan nama, nomor induk, email, atau nomor HP.', 'Klik barisnya untuk membuka rincian.'] },
      { judul: 'Melihat kartu bayaran', untuk: ['Staff', 'Admin', 'SA', 'Principal'], langkah: ['Buka rincian siswa, lalu klik Kartu bayaran.', 'Kartu menunjukkan bulan yang sudah lunas, belum dibayar, dan terlambat di setiap program.'] },
      { judul: 'Mengubah data siswa', untuk: SEMUA_STAF, langkah: ['Buka rincian siswa, lalu klik Ubah data.', 'Perbaiki isiannya, lalu klik Simpan.'] },
      { judul: 'Memilih atau memindah jadwal', untuk: SEMUA_STAF, langkah: ['Buka rincian siswa, lalu cari bagian Jadwal.', 'Klik Pilih jadwal atau Ubah jadwal, centang jadwalnya, lalu klik Simpan.', 'Jadwal yang penuh atau bentrok tidak bisa dipilih.'] },
      { judul: 'Menetapkan atau menaikkan level', untuk: SEMUA_STAF, langkah: ['Di bagian Biaya siswa, pilih level baru.', 'Klik Tetapkan level untuk siswa Placement Test, atau Naik / ubah level untuk siswa lain.', 'Di jendela yang muncul, pilih setiap buku: beli atau tidak beli. Admin dan SA juga bisa memilih gratis, dengan alasan.', 'Klik Ubah level. Buku yang tidak dipilih tidak ditagihkan. Pilih lagi jadwalnya setelah level berubah.'] },
      { judul: 'Memberi diskon biaya kursus', untuk: PENYETUJU, langkah: ['Di bagian Biaya siswa, klik Atur diskon.', 'Isi nominal dan alasan. Diskon memotong tagihan bulanan berikutnya, bukan tagihan yang sudah dibuat.', 'Alasannya hanya terlihat oleh staf. Siswa hanya melihat besar potongannya.', 'Paket tidak mendapat diskon ini, karena harga paket sudah termasuk diskon.'] },
      { judul: 'Menonaktifkan siswa', untuk: PENYETUJU, langkah: ['Buka rincian siswa, lalu klik Nonaktifkan. Siswa tidak bisa masuk lagi sampai diaktifkan kembali.', 'Siswa yang nonaktif karena cuti lebih dari 2 bulan harus membayar biaya registrasi lagi saat diaktifkan.'] },
    ],
    catatan: [{ teks: 'Siswa baru ditambahkan lewat menu Registrasi, bukan dari halaman ini.', untuk: SEMUA_STAF }, { teks: 'Anda hanya melihat siswa di kelas yang Anda ajar.', untuk: ['Guru'] }],
  },
  '/guru': {
    ringkas: 'Data guru. Akun untuk masuk dibuat sekaligus saat guru ditambahkan.',
    bagian: [
      { judul: 'Menambah guru dan akunnya', untuk: PENYETUJU, langkah: ['Klik Tambah guru.', 'Isi nama, email, dan password awal, lalu klik Simpan & ajukan.', 'Setelah disetujui di menu Persetujuan, guru bisa masuk dengan email dan password awal itu.'] },
      ubahMaster(PENYETUJU),
      { judul: 'Melihat data guru', langkah: ['Cari dengan nama, email, atau nomor HP.'] },
    ],
    catatan: [{ teks: APPROVAL, untuk: PENYETUJU }, { teks: 'Guru yang dinonaktifkan tidak bisa masuk lagi setelah disetujui. Akunnya aktif kembali bila gurunya diaktifkan.', untuk: PENYETUJU }],
  },
  '/level': {
    ringkas: 'Tingkatan belajar di setiap program, misalnya Beginner di Bahasa Inggris.',
    bagian: [
      { judul: 'Menambah level', untuk: PENYETUJU, langkah: ['Klik Tambah level.', 'Pilih program, isi nama level dan urutannya, lalu klik Simpan & ajukan.', 'Angka urutan menentukan posisinya di semua pilihan level: angka kecil tampil lebih dulu. Contohnya SD, lalu SMP, lalu SMA.'] },
      ubahMaster(PENYETUJU),
      { judul: 'Melihat daftar level', langkah: ['Cari dengan nama level atau program. Daftar tersusun menurut program, lalu urutannya.'] },
    ],
    catatan: [{ teks: APPROVAL, untuk: PENYETUJU }, { teks: 'Placement Test hanya untuk Bahasa Inggris, dipakai pendaftar yang belum tahu levelnya.' }],
  },
  '/buku': {
    ringkas: 'Daftar buku, harga, dan stok. Setiap buku dipilih beli, tidak beli, atau gratis saat siswa mendaftar atau ganti level.',
    bagian: [
      { judul: 'Menambah buku', untuk: SEMUA_STAF, langkah: ['Klik Tambah buku.', 'Isi judul, penerbit, harga, dan stok. Pilih program dan levelnya bila khusus level tertentu.', 'Klik Simpan & ajukan.'] },
      ubahMaster(SEMUA_STAF),
      { judul: 'Melihat daftar buku', langkah: ['Cari dengan judul, penerbit, atau program.'] },
    ],
    catatan: [{ teks: APPROVAL, untuk: SEMUA_STAF }, { teks: 'Stok berkurang sendiri saat buku ditagihkan, termasuk lewat pendaftaran, ganti level, dan buku gratis. Stok kembali bila tagihannya dibatalkan.' }, { teks: 'Bila ada buku terjual selagi perubahan stok menunggu persetujuan, penjualannya tetap dihitung: yang disetujui adalah tambahan atau pengurangannya.', untuk: SEMUA_STAF }],
  },
  '/jadwal': {
    ringkas: 'Hari, jam, ruang, dan guru untuk setiap kelas.',
    bagian: [
      { judul: 'Membuat jadwal', untuk: SEMUA_STAF, langkah: ['Pastikan level, guru, dan ruangnya sudah ada.', 'Klik Tambah jadwal, lalu pilih program, level, guru, ruang, hari, dan jam.', 'Isi tanggal mulai dan tanggal selesai, lalu klik Simpan & ajukan.'] },
      ubahMaster(SEMUA_STAF),
      { judul: 'Melihat jadwal', langkah: ['Cari dengan nama guru, level, program, atau ruang.', 'Guru hanya melihat jadwalnya sendiri. Untuk melihat per tanggal, buka menu Kalender.'] },
    ],
    catatan: [{ teks: 'Guru berhalangan untuk tanggal tertentu diatur di menu Kalender, bukan dengan mengubah jadwal.', untuk: SEMUA_STAF }, { teks: 'Jadwal yang bentrok guru atau ruang ditolak otomatis.', untuk: SEMUA_STAF }, { teks: APPROVAL, untuk: SEMUA_STAF }],
  },
  '/ruang': {
    ringkas: 'Daftar ruang kelas dan kapasitasnya.',
    bagian: [
      { judul: 'Menambah ruang', untuk: SEMUA_STAF, langkah: ['Klik Tambah ruang, isi kode ruang dan kapasitas, lalu klik Simpan.', 'Kapasitas membatasi jumlah siswa per jadwal. Kosongkan bila tidak dibatasi.'] },
      { judul: 'Menonaktifkan ruang', untuk: SEMUA_STAF, langkah: ['Klik ikon daya merah (Nonaktifkan) di baris ruang. Ruang yang masih dipakai jadwal aktif tidak bisa dinonaktifkan.'] },
      { judul: 'Melihat ruang', langkah: ['Cari dengan kode atau nama ruang.'] },
    ],
    catatan: [{ teks: 'Ruang langsung bisa dipakai tanpa persetujuan.', untuk: SEMUA_STAF }],
  },
  '/cuti': {
    ringkas: 'Pengajuan cuti siswa, guru, dan staf, beserta akibatnya pada tagihan dan kelas.',
    bagian: [
      { judul: 'Mengajukan cuti sendiri', untuk: ['Guru', 'Staff'], langkah: ['Buka tab Cuti saya, lalu isi tanggal mulai, tanggal selesai, dan alasannya.', 'Klik Ajukan cuti. Admin atau SA yang memutuskan.', 'Selama menunggu atau sebelum cuti mulai, Anda bisa klik Batalkan.'] },
      { judul: 'Memutuskan cuti siswa', untuk: PENYETUJU, langkah: ['Buka tab Siswa. Baca tanggal mulainya, bulan bebas biayanya, alasannya, dan tagihan yang akan berubah.', 'Klik Setujui lalu konfirmasi, atau klik Tolak dan isi alasannya.', 'Tagihan bulan cuti yang belum dibayar dibatalkan. Paket atau bulan yang sudah dibayar tidak hangus, tetapi berlaku setelah cuti.'] },
      { judul: 'Menyetujui semua cuti sekaligus', untuk: PENYETUJU, langkah: ['Buka tab Siswa, atau tab Guru dan staf. Tiap tab disetujui sendiri-sendiri.', 'Klik Setujui semua, periksa nama dan tanggalnya di popup, lalu klik tombol Setujui.', 'Yang tidak bisa disetujui tetap menunggu dan alasannya ditampilkan.'] },
      { judul: 'Siswa masuk lagi setelah cuti', untuk: SEMUA_STAF, langkah: ['Siswa bisa menekan Masuk lagi di akunnya. Staf juga bisa: di tab Siswa, saring Sedang cuti, lalu klik Masuk lagi.', 'Pilih mulai hari ini atau tanggal 1 bulan depan. Bulan saat siswa masuk ditagih penuh dan tagihannya langsung dibuat.', 'Siswa muncul lagi di absensi mulai tanggal itu.'] },
      { judul: 'Cuti siswa lewat 2 bulan', untuk: PENYETUJU, langkah: ['Siswa yang belum masuk lagi setelah 2 bulan dinonaktifkan otomatis, termasuk akunnya. Lihat di saringan Lewat batas.', 'Bila siswa kembali, buka menu Siswa, buka rinciannya, lalu klik Aktifkan.', 'Pilih cara bayar biaya registrasinya, atau bebaskan dengan alasan. Setelah itu siswa bisa masuk lagi dengan password lamanya.'] },
      { judul: 'Memutuskan cuti guru dan staf', untuk: PENYETUJU, langkah: ['Buka tab Guru dan staf. Untuk guru, kelas yang terdampak tampil di bawah tanggalnya.', 'Klik Setujui lalu konfirmasi, atau klik Tolak dan isi alasannya.'] },
      { judul: 'Mengatur kelas guru yang cuti', untuk: SEMUA_STAF, langkah: ['Selama ada kelas yang belum ada penggantinya, lonceng menampilkan Kelas guru cuti belum ada pengganti. Klik baris itu, atau buka cuti gurunya dengan saringan Disetujui.', 'Klik Atur pengganti pada kelas yang belum ada penggantinya. Pertemuan lain selama cuti langsung tercentang.', 'Pilih guru pengganti atau tiadakan pertemuannya, lalu klik Simpan.'] },
    ],
    catatan: [{ teks: 'Cuti siswa boleh mulai tanggal berapa pun. Bila mulai di tengah bulan, bulan itu tetap ditagih penuh dan bebas biaya mulai tanggal 1 bulan berikutnya, paling lama 2 bulan. Contoh: mulai 16 Januari, Januari tetap dibayar, bebas biaya Februari dan Maret.', untuk: SEMUA_STAF }, { teks: 'Siswa boleh cuti lagi setelah satu bulan penuh belajar.', untuk: SEMUA_STAF }, { teks: 'Siswa yang rencananya cuti 1 bulan tetapi belum menekan Masuk lagi tetap dihitung cuti sampai 2 bulan.', untuk: SEMUA_STAF }, { teks: 'Menyetujui cuti guru tidak otomatis menunjuk pengganti. Kelas yang belum diatur tetap tercatat atas nama guru itu.', untuk: SEMUA_STAF }],
  },
  '/absensi': {
    ringkas: 'Mencatat kehadiran siswa di setiap pertemuan.',
    bagian: [
      { judul: 'Mengisi absensi', untuk: ['SA', 'Staff', 'Guru'], langkah: ['Di tab Isi absensi, pilih tanggalnya (bawaannya hari ini). Hanya kelas pada hari itu yang muncul.', 'Klik Isi absensi di kelasnya. Pertemuan 14 hari terakhir yang terlewat ada di bagian Belum diisi.', 'Semua siswa sudah ditandai hadir. Ubah hanya yang izin, sakit, atau alpa.', 'Periksa jumlahnya di bawah, lalu klik Simpan absensi. Anda kembali ke daftar kelas untuk mengisi yang berikutnya.'] },
      { judul: 'Mengubah absensi yang sudah diisi', untuk: PENGISI, langkah: ['Pilih tanggalnya, lalu klik Lihat di kelasnya. Nama pengisi terakhir tertulis di atas daftar siswa.', 'Ubah kehadiran siswa, lalu klik Simpan absensi. Absensi lama diganti, tidak tercatat dua kali.'] },
      { judul: 'Notifikasi absensi yang belum disimpan', untuk: ['SA', 'Staff', 'Guru'], langkah: ['Setelah jam kelas selesai dan absensinya belum disimpan, angka di lonceng dan di menu Absensi bertambah. Hitungannya mencakup 14 hari terakhir.', 'Klik lonceng, lalu Absensi belum disimpan, dan isi kelasnya. Angkanya berkurang sendiri setelah disimpan.'] },
      { judul: 'Melihat laporan harian', langkah: ['Buka tab Laporan harian dan pilih tanggalnya.', 'Siswa yang disorot perlu perhatian: tidak masuk 2 kali atau lebih berturut-turut, atau 3 kali atau lebih dalam 30 hari terakhir.', 'Rekap per kelas menunjukkan kelas yang absensinya belum diisi. Klik Ekspor CSV untuk menyimpan daftar siswa yang tidak masuk.'] },
      { judul: 'Mengisi absensi sebagai guru pengganti', untuk: ['Guru'], langkah: ['Kelas yang Anda gantikan muncul di daftar yang sama mulai hari pertemuannya, dengan keterangan menggantikan siapa.', 'Klik Isi absensi, ubah yang tidak hadir, lalu klik Simpan absensi.'] },
      { judul: 'Melihat riwayat', langkah: ['Buka tab Riwayat, lalu cari nama siswa atau guru.'] },
    ],
    catatan: [{ teks: 'Bila Anda pindah halaman, kelas, atau tanggal sebelum menyimpan, portal bertanya dulu supaya isiannya tidak hilang.', untuk: PENGISI }, { teks: 'Tanda hadir otomatis baru tercatat setelah Anda klik Simpan absensi. Bila kelas berisi siswa lama dan siswa yang terdaftar setelah tanggal itu, siswa barunya tidak ditandai otomatis.', untuk: ['SA', 'Staff', 'Guru'] }, { teks: 'Siswa yang belum punya jadwal muncul di semua kelas levelnya. Setelah diabsen di satu kelas, ia tidak bisa diabsen lagi di kelas lain level itu pada tanggal yang sama.', untuk: PENGISI }, { teks: 'Bila pertemuan digantikan, guru aslinya tidak bisa mengisi absensi tanggal itu. Nilai tetap diisi guru asli.', untuk: PENGISI }, { teks: 'Admin hanya bisa mengubah absensi yang sudah pernah diisi.', untuk: ['Admin'] }],
  },
  '/nilai': {
    ringkas: 'Nilai siswa per level, dengan rata-rata yang dihitung otomatis.',
    bagian: [
      { judul: 'Mengatur komponen dan bobot', untuk: SEMUA_STAF, langkah: ['Pilih program, lalu level, lalu klik Atur komponen & bobot.', 'Isi nama komponen (misalnya Tugas, UTS, UAS) dan bobotnya. Totalnya harus 100%.', 'Klik Simpan komponen.'] },
      { judul: 'Mengisi nilai', untuk: PENGISI, langkah: ['Pilih program, lalu level. Bila Anda hanya mengajar satu level, keduanya langsung terpilih.', 'Isi nilai 0 sampai 100 di setiap kolom, lalu klik Simpan nilai.', 'Rata-rata muncul setelah semua komponen terisi.'] },
      { judul: 'Melihat nilai', untuk: ['Principal'], langkah: ['Pilih program, lalu level, untuk menampilkan nilai siswanya.'] },
    ],
    catatan: [{ teks: 'Bila Anda pindah halaman, program, atau level sebelum menyimpan, portal bertanya dulu supaya nilainya tidak hilang.', untuk: PENGISI }, { teks: 'Admin hanya bisa mengubah nilai yang sudah pernah diisi.', untuk: ['Admin'] }],
  },
  '/ujian': {
    ringkas: 'Ujian dan try out, peserta, serta hasilnya.',
    bagian: [
      { judul: 'Membuat ujian', untuk: SEMUA_STAF, langkah: ['Klik Tambah.', 'Isi nama, jenis, program, level, tanggal, dan biaya. Isi 0 bila gratis.', 'Centang Aktif supaya siswa bisa melihat dan mendaftar.'] },
      { judul: 'Mendaftarkan peserta', untuk: SEMUA_STAF, langkah: ['Klik ikon orang (Peserta & hasil) di baris ujian.', 'Cari siswa, lalu klik ikon Daftarkan. Bila ujian berbiaya, tagihannya dibuat otomatis.'] },
      { judul: 'Mengisi hasil', untuk: PENGISI, langkah: ['Klik ikon orang (Peserta & hasil), isi nilai 0 sampai 100, lalu klik Simpan hasil.'] },
      { judul: 'Melihat hasil', untuk: ['Principal'], langkah: ['Klik ikon orang (Peserta & hasil) di baris ujian.'] },
    ],
    catatan: [{ teks: 'Siswa juga bisa mendaftar sendiri dari akunnya.' }],
  },
  '/raport': {
    ringkas: 'Raport berisi nilai, kehadiran, hasil ujian, dan catatan guru.',
    bagian: [
      { judul: '1. Membuat draft', untuk: PENYETUJU, langkah: ['Klik Buat raport, pilih program dan level, lalu isi periode.', 'Klik Buat draft. Draft dibuat untuk semua siswa aktif di level itu.'] },
      { judul: '2. Menulis catatan', untuk: ['SA', 'Admin', 'Guru'], langkah: ['Klik ikon mata (Lihat) pada raport siswa.', 'Isi Catatan guru, lalu klik Simpan catatan.'] },
      { judul: '3. Menerbitkan', untuk: PENYETUJU, langkah: ['Klik ikon mata (Lihat). Bila nilai baru berubah, klik Hitung ulang nilai & absensi.', 'Klik Terbitkan. Siswa langsung bisa melihat raportnya.'] },
      { judul: 'Melihat raport', langkah: ['Cari nama siswa atau periode, lalu klik ikon mata (Lihat).'] },
    ],
    catatan: [{ teks: 'Raport tidak bisa diterbitkan bila ada nilai yang kosong, dan tidak bisa diubah setelah terbit.' }],
  },
  '/tagihan': {
    ringkas: 'Tagihan siswa, pembayaran, dan kwitansi. Tagihan yang lewat jatuh tempo berwarna merah, dengan jumlah hari terlambatnya.',
    bagian: [
      { judul: 'Memeriksa pembayaran dari siswa', untuk: SEMUA_STAF, langkah: ['Pembayaran yang dikabarkan siswa tampil di bagian atas halaman, lengkap dengan cara bayarnya: tunai, QRIS, atau transfer.', 'Klik Lihat bukti bila ada. Bukti tidak wajib, jadi bila tidak ada cocokkan dengan uang yang masuk.', 'Klik Setujui bila uangnya sudah diterima. Pembayaran tercatat otomatis.', 'Klik Tolak dan isi alasannya bila tidak sesuai. Siswa bisa mengirim ulang.'] },
      { judul: 'Menyetujui semua pembayaran sekaligus', untuk: SEMUA_STAF, langkah: ['Cocokkan dulu dengan uang yang masuk, terutama yang bertanda tanpa bukti.', 'Klik Setujui semua di bagian Pembayaran dari siswa, periksa daftarnya di popup, lalu klik tombol Setujui.', 'Yang tidak bisa disetujui, misalnya jumlahnya melebihi sisa tagihan, tetap menunggu dan alasannya ditampilkan.'] },
      { judul: 'Mencatat pembayaran langsung', untuk: SEMUA_STAF, langkah: ['Cari tagihan, lalu klik ikon mata (Lihat rincian).', 'Klik Catat pembayaran, pilih cara bayarnya, lalu isi jumlahnya. Klik Isi sisa tagihan bila dibayar lunas.', 'Klik Simpan pembayaran, lalu konfirmasi jumlahnya. Kwitansinya langsung muncul di rincian.'] },
      { judul: 'Melihat dan mencetak kwitansi', langkah: ['Buka tab Kwitansi, lalu cari nama siswa atau nomor kwitansinya.', 'Klik ikon kwitansi, lalu klik Cetak / simpan PDF.'] },
      { judul: 'Melihat dan mencetak kartu bayaran', langkah: ['Buka rincian tagihan siswa, lalu klik Kartu bayaran. Tombol yang sama ada di rincian siswa pada menu Siswa.', 'Hijau berarti lunas, kuning belum dibayar, merah terlambat, dan biru sedang diperiksa. Bulan cuti ditandai Cuti dan tidak ditagih. Tagihan paket mengisi semua bulannya.', 'Klik satu bulan untuk membuka tagihan dan kwitansinya. Klik panah untuk pindah tahun.', 'Klik Cetak / simpan PDF untuk mencetaknya. Kartu terisi sendiri dari pembayaran yang dicatat.'] },
      { judul: 'Mengubah tagihan', untuk: PENYETUJU, langkah: ['Buka rincian tagihan, lalu klik Ubah tagihan.', 'Ubah jatuh tempo atau nominalnya, isi alasannya, lalu klik Simpan perubahan.', 'Tagihan yang sudah ada pembayarannya tidak bisa diubah. Nominal paket mengikuti menu Tarif.'] },
      { judul: 'Menjual buku saja', untuk: SEMUA_STAF, langkah: ['Klik Jual buku, ketik nama siswa, lalu pilih siswanya. Program, level, dan bukunya langsung tampil.', 'Centang buku yang dibeli dan isi jumlahnya. Untuk buku di luar level siswa, pakai Buku lain.', 'Pilih cara bayar, lalu klik Simpan dan catat lunas. Tagihan, pembayaran, dan kwitansi dibuat sekaligus, dan stok berkurang.', 'Bila belum dibayar, hapus centang Sudah dibayar lunas sekarang, lalu klik Buat tagihan.'] },
      { judul: 'Membuat satu tagihan', untuk: SEMUA_STAF, langkah: ['Klik Buat tagihan, lalu cari dan pilih siswanya.', 'Pilih jenis tagihan dan lengkapi isiannya. Untuk biaya selain kursus, buku, dan ujian, pilih Lain-lain lalu isi keterangan dan nominalnya.', 'Bila uangnya sudah diterima, pilih cara bayar lalu klik Simpan dan catat lunas. Bila belum, klik Buat tagihan. Pembayaran biaya kursus dicatat dari rincian tagihannya.'] },
      { judul: 'Membuat tagihan bulanan sekaligus', untuk: SEMUA_STAF, langkah: ['Klik Buat tagihan bulanan dan pilih bulannya.', 'Siswa yang sudah ditagih, masih tercakup paket, sedang cuti, atau baru mendaftar setelah bulan itu dilewati otomatis.'] },
      { judul: 'Memberi diskon atau membatalkan', untuk: PENYETUJU, langkah: ['Buka rincian tagihan.', 'Klik Diskon / beasiswa lalu isi nominal dan alasannya, atau klik Batalkan tagihan lalu isi alasannya.', 'Alasan diskon hanya terlihat oleh staf. Siswa hanya melihat besar potongannya.', 'Tagihan paket tidak bisa diberi diskon, karena harga paket sudah termasuk diskon.', 'Tagihan yang sudah ada pembayarannya tidak bisa dibatalkan.'] },
      { judul: 'Melihat dan mengunduh', langkah: ['Saring dengan status atau jenis tagihan.', 'Klik Ekspor CSV untuk mengunduh daftar sesuai saringan, dan buka dengan Excel.'] },
    ],
    catatan: [{ teks: 'Bulan tagihan dan jatuh tempo tidak bisa sebelum siswa mendaftar. Tagihan yang dibuat setelah jatuh tempo normalnya lewat diberi waktu 7 hari.' }],
  },
  '/tarif': {
    ringkas: 'Harga biaya kursus untuk setiap program dan level.',
    bagian: [
      { judul: 'Mengatur tarif', untuk: PENYETUJU, langkah: ['Pilih program. Kosongkan level bila harganya sama untuk semua level.', 'Pilih jenis: bulanan, paket 4 bulan, atau paket 6 bulan. Harga paket adalah harga total yang sudah termasuk diskon.', 'Isi harga, lalu klik Simpan tarif.'] },
      { judul: 'Melihat tarif', langkah: ['Bila ada tarif khusus level, tarif itu yang dipakai. Bila tidak ada, dipakai tarif umum programnya.'] },
    ],
    catatan: [{ teks: 'Pilihan paket hanya muncul di formulir pendaftaran bila tarif paketnya sudah diisi.', untuk: SEMUA_STAF }],
  },
  '/pesan': {
    ringkas: 'Pengumuman ke kotak masuk siswa di web.',
    bagian: [
      { judul: 'Membuat pesan', langkah: ['Klik Buat pesan, lalu isi judul dan isi pesan.', 'Pilih target: semua siswa, per program, per level, atau siswa tertentu.', 'Klik Lihat jumlah penerima untuk memeriksa, lalu klik Ajukan untuk disetujui.'] },
      { judul: 'Menyetujui pesan', untuk: PENYETUJU, langkah: ['Klik ikon mata (Lihat) pada pesan yang menunggu.', 'Klik Setujui & kirim lalu konfirmasi, atau klik Tolak dan isi alasannya.'] },
      { judul: 'Menyetujui semua pesan sekaligus', untuk: PENYETUJU, langkah: ['Klik Setujui semua di atas daftar, lalu periksa judulnya di popup. Untuk membaca isinya dulu, tutup popup lalu klik ikon mata (Lihat).', 'Klik tombol Setujui di popup. Semuanya langsung terkirim ke siswa dan tidak bisa ditarik kembali.'] },
    ],
    catatan: [{ teks: 'Tulis {nama} di isi pesan untuk menyebut nama setiap siswa secara otomatis.' }, { teks: 'Pesan hanya masuk ke akun siswa di web, belum lewat WhatsApp atau email.' }],
  },
  '/blast-tagihan': {
    ringkas: 'Pengingat ke siswa yang tagihannya belum lunas.',
    bagian: [
      { judul: 'Membuat pengingat', untuk: SEMUA_STAF, langkah: ['Klik Buat pengingat, lalu isi judul dan isi pesan. {total_tagihan} dan {rincian} terisi otomatis untuk setiap siswa.', 'Pilih target. Centang pilihan lewat jatuh tempo bila hanya untuk yang terlambat.', 'Klik Ajukan untuk disetujui.'] },
      { judul: 'Menyetujui pengingat', untuk: PENYETUJU, langkah: ['Klik ikon mata (Lihat), lalu klik Setujui & kirim dan konfirmasi. Untuk menolak, klik Tolak dan isi alasannya.'] },
      { judul: 'Menyetujui semua pengingat sekaligus', untuk: PENYETUJU, langkah: ['Klik Setujui semua di atas daftar, lalu periksa judulnya di popup. Untuk membaca isinya dulu, tutup popup lalu klik ikon mata (Lihat).', 'Klik tombol Setujui di popup. Semuanya langsung terkirim ke siswa dan tidak bisa ditarik kembali.'] },
      { judul: 'Melihat pengingat', untuk: ['Principal'], langkah: ['Klik ikon mata (Lihat) untuk membaca isi dan daftar penerimanya.'] },
    ],
    catatan: [{ teks: 'Halaman ini hanya mengirim pengingat. Untuk membuat tagihan baru, buka menu Tagihan.' }],
  },
  '/registrasi': {
    ringkas: 'Pendaftaran siswa baru, dari web maupun yang dibuat staf. Isian formulirnya sama.',
    bagian: [
      { judul: 'Mendaftarkan siswa dari kantor', langkah: ['Klik Pendaftaran baru, lalu isi data siswa. Umur siswa harus 2 sampai 60 tahun. Data wali wajib untuk siswa di bawah 18 tahun.', 'Pilih program dan levelnya. Placement Test hanya ada di Bahasa Inggris, untuk siswa yang belum tahu levelnya.', 'Pilih bulanan atau paket.', 'Centang buku yang dibeli. Buku yang tidak dicentang tidak ditagihkan.', 'Pilih cara bayar (wajib): tunai, QRIS, atau transfer. Unggah bukti QRIS atau transfer bila ada, lalu klik Kirim pendaftaran.'] },
      { judul: 'Menyetujui pendaftaran', untuk: PENYETUJU, langkah: ['Klik baris pendaftar, lalu periksa data dan pembayarannya.', 'Bukti bayar tidak wajib. Bila tidak ada, pastikan uangnya sudah diterima, atau centang Bebaskan biaya registrasi.', 'Klik Lanjut: pilih jadwal, lalu pilih jadwalnya atau centang Tentukan nanti.', 'Klik Lanjut: periksa biaya, lalu periksa bukunya: beli, tidak beli, atau gratis. Buku gratis perlu alasan.', 'Isi jumlah uang yang diterima dan cara bayarnya, lalu klik Setujui dan buat tagihan. Akun siswa langsung aktif.'] },
      { judul: 'Meminta revisi atau menolak', untuk: PENYETUJU, langkah: ['Di langkah pertama, klik Minta revisi bila pembayarannya perlu diperbaiki, atau Tolak bila pendaftaran tidak diterima.', 'Isi alasannya. Pendaftar membacanya di halaman Cek status.'] },
    ],
    catatan: [{ teks: 'Bila uang yang diterima kurang, sisanya menjadi tagihan. Bila lebih, pendaftaran tidak bisa disetujui sampai jumlahnya sesuai.', untuk: PENYETUJU }, { teks: 'Pendaftaran yang Anda buat sendiri harus disetujui orang lain.', untuk: ['Admin', 'Staff'] }],
  },
  '/approval': {
    ringkas: 'Pengajuan data guru, level, buku, dan jadwal.',
    bagian: [
      { judul: 'Memutuskan satu pengajuan', untuk: PENYETUJU, langkah: ['Buka tab Menunggu dan baca perubahannya. Nilai lama dicoret, nilai baru di sebelahnya.', 'Klik Setujui lalu konfirmasi, atau klik Minta revisi atau Tolak dan isi alasannya.'] },
      { judul: 'Menyetujui semua sekaligus', untuk: PENYETUJU, langkah: ['Di tab Menunggu, pilih jenis datanya: Guru, Level, Buku, atau Jadwal. Pilih Semua untuk seluruh jenis.', 'Klik Setujui semua, lalu periksa daftar di popup.', 'Klik tombol Setujui di popup. Yang tidak bisa disetujui, misalnya jadwal bentrok, tetap menunggu dan alasannya ditampilkan.'] },
      { judul: 'Memantau pengajuan sendiri', langkah: ['Buka tab Pengajuan saya untuk melihat statusnya.', 'Klik Batalkan bila pengajuan tidak jadi.'] },
    ],
    catatan: [{ teks: 'Ubah data siswa, cuti, pesan, pengingat tagihan, dan pembayaran siswa punya tombol Setujui semua di menunya masing-masing. Pendaftaran siswa tetap satu per satu di menu Registrasi, karena jadwal dan pembayarannya harus diperiksa.', untuk: PENYETUJU }, { teks: 'SA boleh menyetujui pengajuannya sendiri.', untuk: ['SA'] }, { teks: 'Pengajuan yang Anda buat sendiri harus disetujui orang lain, dan dilewati saat Anda memakai Setujui semua.', untuk: ['Admin'] }],
  },
  '/perubahan-siswa': {
    ringkas: 'Permintaan siswa untuk mengubah data dirinya.',
    bagian: [
      { judul: 'Memutuskan permintaan', untuk: PENYETUJU, langkah: ['Bandingkan kolom Sekarang dan Diajukan.', 'Klik Setujui lalu konfirmasi untuk menerapkan perubahan, atau klik Tolak dan isi alasannya.'] },
      { judul: 'Menyetujui semua sekaligus', untuk: PENYETUJU, langkah: ['Klik Setujui semua di atas daftar.', 'Periksa nama siswa dan data barunya di popup, lalu klik tombol Setujui.', 'Yang tidak bisa disetujui tetap menunggu dan alasannya ditampilkan.'] },
      { judul: 'Melihat permintaan', langkah: ['Saring dengan status, atau cari nama siswa.'] },
    ],
  },
  '/access': {
    ringkas: 'Akun yang bisa masuk ke portal dan web, beserta perannya.',
    bagian: [
      { judul: 'Membuat akun', untuk: ['SA'], langkah: ['Klik Tambah akun, isi nama, email, dan password, lalu pilih peran dan klik Simpan akun.', 'Untuk guru, pakai menu Guru supaya data dan akunnya dibuat sekaligus.'] },
      { judul: 'Mengubah peran', untuk: ['SA'], langkah: ['Klik ikon orang bergerigi (Ubah peran) di baris akunnya.', 'Centang peran yang sesuai, lalu klik Simpan peran.', 'Peran akun siswa tidak bisa diubah, jadi ikonnya tidak ada di baris siswa. Bila siswa juga bekerja sebagai guru atau staf, buat akun baru dengan email lain.'] },
      { judul: 'Membantu yang lupa password', langkah: ['Klik ikon kunci (Reset password) pada permintaan yang masuk atau di baris akunnya.', 'Pastikan yang meminta memang pemilik akun, lalu kirim tautannya lewat WhatsApp.', 'Setelah membuat password baru, pemilik akun masuk lagi dengan password itu.'] },
      { judul: 'Menonaktifkan akun', langkah: ['Cari akunnya, lalu klik ikon daya merah (Nonaktifkan) dan konfirmasi. Orang itu tidak bisa masuk sampai diaktifkan kembali.'] },
    ],
    catatan: [{ teks: 'Menu ini hanya untuk SA. Admin yang menerima laporan lupa password meneruskannya ke SA.' }],
  },
  '/pengaturan': {
    ringkas: 'Biaya pendaftaran, cara pembayaran, dan nomor WhatsApp.',
    bagian: [
      { judul: 'Mengubah pengaturan', langkah: ['Isi biaya registrasi. Isi 0 bila gratis.', 'Isi info pembayaran, misalnya nomor rekening. Teks ini tampil di formulir pendaftaran, di halaman Cek status, dan saat siswa membayar tagihan.', 'Isi nomor WhatsApp admin dengan awalan 62. Tanpa nomor ini, siswa tidak melihat tombol Hubungi admin.', 'Klik Simpan.'] },
    ],
    catatan: [{ teks: 'Biaya baru hanya berlaku untuk pendaftar berikutnya.' }],
  },
  '/audit': {
    ringkas: 'Catatan siapa melakukan apa dan kapan.',
    bagian: [{ judul: 'Menelusuri perubahan', langkah: ['Cari dengan nama orang, jenis tindakan, atau jenis data.', 'Catatan terbaru ada di paling atas dan tidak bisa diubah.'] }],
    catatan: [{ teks: 'Anda hanya melihat catatan tindakan Anda sendiri.', untuk: ['Admin'] }],
  },
};
