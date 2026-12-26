import { APPROVAL_RULES, can, isApprover, PORTAL_ROLES, type Action, type ApprovalObject, type Module, type Role } from '@ecc/shared';

/** `untuk` = peran yang melihat bagian ini; tanpa nilai berarti semua peran yang bisa membuka modulnya. */
export interface Bagian { judul: string; langkah: string[]; untuk?: Role[] }
export interface Panduan { ringkas: string; bagian: Bagian[]; catatan?: { teks: string; untuk?: Role[] }[] }

/** Siapa yang membaca sebuah langkah mengikuti matriks akses, jadi manual ikut berubah saat haknya berubah. */
const bisa = (m: Module, a: Action): Role[] => PORTAL_ROLES.filter((x) => can([x], m, a));
const memutuskan = (o: ApprovalObject): Role[] => PORTAL_ROLES.filter((x) => isApprover([x], o));
const mengajukan = (o: ApprovalObject): Role[] => PORTAL_ROLES.filter((x) => (APPROVAL_RULES[o].creators as readonly Role[]).includes(x));
const kecuali = (ada: readonly Role[], ...x: Role[]) => ada.filter((y) => !x.includes(y));
const PENUH: Role[] = ['SA', 'Admin'];
const KOORDINATOR: Role[] = ['KoorProgram', 'KoorLevel'];
/** mencatat uang, membuat tagihan, dan mengganti level siswa */
const PENAGIH = bisa('tagihan', 'create');
const KERINGANAN = bisa('keringanan', 'update');
/** mengurus data siswa, bukan data sendiri */
const PENGURUS = bisa('siswa', 'update');
/** membuka daftar tagihan dan kwitansi semua siswa; Front Office memilih siswanya dulu */
const DAFTAR_UANG = bisa('unduh_tagihan', 'read');
const PER_SISWA = kecuali(bisa('tagihan', 'read'), ...DAFTAR_UANG);
const LIHAT_UANG = bisa('pembayaran', 'read');
/** tidak menerima jumlah siswa, jadi daftar dan pesannya tanpa angka total */
const TANPA_JUMLAH = kecuali(bisa('siswa', 'read'), ...bisa('dashboard_siswa', 'read'));
/** punya sesuatu yang bisa disetujui sekaligus; pendaftaran dan pembayaran selalu satu per satu */
const SETUJU_MASSAL = PORTAL_ROLES.filter((x) => (Object.keys(APPROVAL_RULES) as ApprovalObject[]).some((o) => o !== 'registrasi_siswa' && isApprover([x], o)));
/** mengajukan koreksi uang yang sudah tercatat */
const PENGOREKSI: Role[] = ['SA', ...mengajukan('koreksi_kas')];
const MENGAJAR: Role[] = ['Guru', 'KoorLevel'];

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
    { judul: 'Melihat pekerjaan yang menunggu', langkah: ['Angka di lonceng dan di menu berubah sendiri begitu ada yang masuk, disertai pemberitahuan di kanan bawah. Tidak perlu memuat ulang halaman.', 'Klik ikon lonceng di kanan atas.', 'Klik salah satu baris untuk membuka halamannya. Angka di menu Persetujuan menunjukkan semua yang menunggu keputusan Anda.', 'Baris bertanda segitiga adalah hal yang perlu diperhatikan. Barisnya hilang sendiri setelah masalahnya beres.'] },
    { judul: 'Membuka kelompok menu', langkah: ['Menu di samping dikelompokkan: Ringkasan, Harian, Akademik, Keuangan, Data, dan Sistem. Klik nama kelompok untuk membuka atau menutupnya.', 'Pilihan Anda diingat di perangkat itu. Angka pada kelompok yang tertutup adalah jumlah yang menunggu di dalamnya.'] },
    { judul: 'Mencari tombol lain di sebuah halaman', langkah: ['Tombol biru adalah pekerjaan utama halaman itu. Bila ada tombol Lainnya, klik untuk melihat pilihan yang lebih jarang dipakai.'] },
    { judul: 'Memakai ikon di kolom Aksi', langkah: ['Arahkan kursor ke ikon untuk membaca namanya. Di HP, namanya tertulis di samping ikon.', 'Klik ikonnya. Popup menampilkan data yang Anda pilih dan akibatnya.', 'Klik tombol konfirmasi untuk melanjutkan, atau Batal bila salah klik. Ikon mata hanya menampilkan data, jadi langsung terbuka.'] },
    { judul: 'Menutup popup', langkah: ['Klik tanda silang atau tombol Tutup di kanan atas popup.', 'Isian yang belum disimpan tidak ikut tersimpan.'] },
    { judul: 'Membaca warna status', langkah: ['Hijau berarti selesai atau aktif.', 'Kuning berarti menunggu, misalnya menunggu persetujuan atau belum dibayar.', 'Merah berarti terlambat, ditolak, atau alpa. Abu-abu berarti nonaktif atau dibatalkan.'] },
    { judul: 'Membuka rincian di HP', langkah: ['Daftar di HP menampilkan nama, satu info penting, dan statusnya.', 'Ketuk kartunya untuk melihat data lain dan tombol aksinya. Ketuk lagi untuk menutup.'] },
    { judul: 'Mengulang tur singkat', langkah: ['Klik lingkaran inisial nama Anda di kanan atas.', 'Pilih Lihat tur singkat. Tur ini juga tampil sendiri saat Anda pertama kali masuk di sebuah perangkat.'] },
    { judul: 'Mengganti nama atau password', langkah: ['Klik lingkaran inisial nama Anda di kanan atas, lalu pilih Profil saya.', 'Isi password saat ini dan password baru, lalu klik Ganti password. Password baru minimal 12 karakter, misalnya gabungan beberapa kata. Anda akan keluar dari perangkat lain.'] },
    { judul: 'Masuk pertama kali', langkah: ['Masuk dengan email dan password yang diberikan kantor.', 'Portal langsung meminta Anda membuat password sendiri. Isi password dari kantor, lalu password baru minimal 12 karakter dua kali.', 'Klik Simpan dan lanjutkan. Jangan beri tahu password baru itu kepada siapa pun, termasuk admin.'] },
    { judul: 'Tidak bisa masuk karena terlalu banyak percobaan', langkah: ['Setelah 10 kali salah password, percobaan masuk ke akun itu ditahan 15 menit.', 'Tunggu 15 menit, lalu coba lagi. Perangkat yang sudah pernah dipakai masuk punya hitungan sendiri, jadi Anda juga bisa mencoba dari perangkat yang biasa dipakai.', 'Bila lupa password, klik Lupa password di halaman masuk.'] },
    { judul: 'Lupa password', langkah: ['Di halaman masuk, klik Lupa password dan isi email Anda.', 'Admin atau SA mengirimkan tautan kepada Anda. Untuk akun Principal dan HR & Keuangan, hanya SA yang bisa. Tautan berlaku 24 jam dan hanya sekali pakai.', 'Buka tautan itu, lalu buat password baru.'] },
  ],
};

/** Kunci = alamat menu di menu.ts. Menu baru: tambahkan panduannya di sini. */
export const PANDUAN: Record<string, Panduan> = {
  '/': {
    ringkas: 'Pekerjaan hari ini. Urutannya sama untuk semua peran: yang perlu dikerjakan, kelas hari ini, lalu angka penting.',
    bagian: [
      { judul: 'Menyiapkan portal pertama kali', untuk: PENUH, langkah: ['Lihat Siapkan portal di bagian atas. Yang tampil hanya langkah yang tersisa.', 'Klik langkahnya untuk membuka halamannya, lalu isi datanya.', 'Langkah hilang sendiri setelah datanya ada dan disetujui.'] },
      { judul: 'Memulai pekerjaan yang sering', untuk: ['FrontOffice'], langkah: ['Klik Pendaftaran baru, Terima pembayaran, Jual buku, Cari siswa, atau Tutup buku di bagian atas.', 'Untuk menerima pembayaran: pilih siswanya, klik ikon mata (Lihat rincian) di tagihannya, lalu klik Catat pembayaran.'] },
      { judul: 'Mengerjakan yang menunggu', langkah: ['Baca Perlu dikerjakan dari atas. Baris berangka adalah pekerjaan yang menunggu Anda beserta jumlahnya.', 'Baris bertanda segitiga adalah hal yang perlu diperhatikan, misalnya stok buku hampir habis atau siswa sering tidak masuk.', 'Klik barisnya untuk membuka halamannya. Barisnya hilang sendiri setelah beres.'] },
      { judul: 'Mengisi absensi kelas hari ini', untuk: bisa('absensi', 'update'), langkah: ['Lihat Kelas hari ini, lalu klik kelasnya atau tombol Isi absensi. Daftar siswanya langsung terbuka.', 'Pertemuan sebelumnya yang terlewat dihitung di Perlu dikerjakan, baris Absensi belum disimpan.'] },
      { judul: 'Membaca angka penting', untuk: ['FrontOffice', 'KoorProgram', 'KoorLevel', 'Staff', 'SA', 'Admin', 'Principal', 'HRKeuangan'], langkah: ['Kotak angka ada di bagian bawah. Klik kotaknya untuk membuka rinciannya.', 'Yang tampil hanya bagian yang sesuai peran Anda. Angkanya berubah sendiri.'] },
      { judul: 'Mencocokkan uang hari ini', untuk: ['FrontOffice'], langkah: ['Hitung uang di loket dulu, lalu tutup bukunya di menu Tutup buku.', 'Setelah itu, uang yang diterima hari ini tampil di Beranda menurut cara bayarnya. Klik kotaknya untuk melihat kwitansinya.'] },
      { judul: 'Membaca Tindak lanjut siswa', untuk: bisa('dashboard_koordinator', 'read'), langkah: ['Buka tab Siswa di Beranda.', 'Kotak angka menunjukkan jumlah dan persentase siswa yang belum lunas biaya kursus, buku, dan ujian, tanpa nominal uang.', 'Tidak masuk berturut-turut menampilkan siswa yang perlu dihubungi. Izin, sakit, dan alpa semuanya dihitung.', 'Rata-rata nilai yang turun membandingkan 3 bulan terakhir dengan bulan yang sama tahun lalu. Bila nilai tahun lalu belum ada, pembandingnya 3 bulan sebelumnya.', 'Angka batasnya diatur Admin atau SA di menu Pengaturan.'] },
      { judul: 'Membaca ringkasan siswa', untuk: bisa('dashboard_siswa', 'read'), langkah: ['Buka tab Siswa di Beranda.', 'Lihat jumlah siswa aktif, persentase kehadiran 30 hari, dan rata-rata nilai per level.', 'Koordinator hanya melihat angka program atau levelnya, dan guru hanya kelasnya.'] },
      { judul: 'Membaca Laporan Principal', untuk: bisa('dashboard_principal', 'read'), langkah: ['Buka tab Laporan Principal, lalu pilih bulannya.', 'Baca Yang menonjol bulan ini lebih dulu. Isinya hal yang melewati batas, misalnya kehadiran yang rendah atau kelas yang sepi. Klik barisnya untuk membuka halamannya.', 'Bandingkan program, lalu lihat kelas yang sepi, kelas yang penuh, dan beban mengajar guru.', 'Klik Cetak / simpan PDF atau Unduh CSV untuk menyimpannya. Setiap unduhan tercatat di Riwayat perubahan.'] },
      { judul: 'Membaca ringkasan keuangan', untuk: bisa('dashboard_keuangan', 'read'), langkah: ['Buka tab Keuangan di Beranda, lalu pilih bulannya.', 'Uang diterima adalah pembayaran yang tercatat pada bulan itu.', 'Pendapatan bulan ini dihitung pada bulan kursusnya. Paket 4 bulan, misalnya, dibagi rata ke 4 bulan.', 'Belum dibayar siswa adalah tagihan yang belum lunas. Terlambat dibayar adalah yang sudah lewat jatuh tempo.', 'Lama tunggakan mengelompokkan tagihan terlambat menurut umurnya. Yang paling lama sebaiknya ditagih lebih dulu.', 'Uang keluar adalah pengeluaran yang sudah dibayar. Rinciannya ada di menu Pengeluaran.'] },
    ],
    catatan: [{ teks: 'Batas angka di Laporan Principal, misalnya kehadiran minimal, diatur Admin atau SA di menu Pengaturan.', untuk: bisa('dashboard_principal', 'read') }, { teks: 'Laporan Principal hanya terlihat oleh Principal, Admin, dan SA. Uang keluar yang dihitung hanya yang dicatat di menu Pengeluaran, termasuk gaji bulanan.', untuk: bisa('dashboard_principal', 'read') }],
  },
  '/kalender': {
    ringkas: 'Menunjukkan kapan kelas masuk dan kapan libur.',
    bagian: [
      { judul: 'Melihat jadwal seminggu', langkah: ['Kolom adalah hari, baris adalah jam. Warna kartu menunjukkan programnya.', 'Klik satu kelas. Semua pertemuannya dalam minggu itu menyala bersama, dan hari, jam, serta ruangnya tampil di atas papan.', 'Klik panah untuk pindah minggu, atau pilih tanggal di kotak tanggal.', 'Di HP, ketuk harinya untuk melihat kelas pada hari itu. Titik di bawah tanggal berarti ada kelas.'] },
      { judul: 'Mencari kelas tertentu', langkah: ['Klik nama program di atas papan untuk menampilkan program itu saja.', 'Pilih nama di kotak Guru untuk menampilkan kelas satu guru.', 'Klik Per kelas untuk melihat satu baris per kelas. Klik Papan mingguan untuk kembali.'] },
      { judul: 'Melihat kelas masuk atau libur', langkah: ['Hari libur berwarna merah. Kelas pada hari itu dicoret dan ditandai "Tidak masuk".', 'Libur dan kegiatan enam minggu ke depan ada di daftar di bawah papan. Klik tanggalnya untuk membuka minggu itu.'] },
      { judul: 'Melihat ujian dan try out', langkah: ['Ujian dan try out tampil di kepala harinya dan di daftar di bawah papan, lengkap dengan jam dan ruangnya.', 'Jadwalnya diubah dari menu Ujian atau Try Out, bukan dari kalender.'] },
      { judul: 'Mengatur waktu libur', untuk: bisa('kalender', 'create'), langkah: ['Klik Atur libur atau kegiatan.', 'Isi judul, pilih Libur, lalu isi tanggal mulai dan tanggal selesai.', 'Pilih siapa yang bisa melihatnya, lalu klik Simpan. Siswa dan guru langsung melihatnya.'] },
      { judul: 'Mengubah atau membatalkan libur', untuk: bisa('kalender', 'create'), langkah: ['Buka minggunya, lalu cari liburnya di daftar Libur dan kegiatan di bawah papan.', 'Klik ikon pensil (Ubah) untuk memperbaiki.', 'Klik ikon mata dicoret (Sembunyikan) bila libur batal. Kelas pada tanggal itu kembali ditandai masuk.'] },
      { judul: 'Menunjuk guru pengganti', untuk: bisa('jadwal', 'update'), langkah: ['Klik kelasnya di papan, lalu klik Guru berhalangan di baris tanggalnya.', 'Centang pertemuan lain bila gurunya berhalangan lebih dari satu kali.', 'Pilih guru pengganti. Guru yang jamnya bentrok tidak bisa dipilih.', 'Isi alasan, lalu klik Simpan dan konfirmasi.'] },
      { judul: 'Meniadakan satu pertemuan', untuk: bisa('jadwal', 'update'), langkah: ['Klik kelasnya di papan, lalu klik Guru berhalangan di baris tanggalnya.', 'Di Tindakan, pilih Tiadakan pertemuan.', 'Isi alasan, lalu klik Simpan dan konfirmasi.'] },
      { judul: 'Mengembalikan ke jadwal biasa', untuk: bisa('jadwal', 'update'), langkah: ['Klik kelasnya di papan, lalu klik Ubah guru pengganti (atau Ubah pertemuan bila ditiadakan).', 'Klik Kembalikan ke guru asli. Tombol ini ditolak bila absensinya sudah diisi guru pengganti.'] },
      { judul: 'Menjadwal ulang kelas privat', untuk: bisa('jadwal', 'update'), langkah: ['Klik kelas privatnya di papan, lalu klik Jadwal ulang di baris tanggalnya.', 'Isi tanggal pengganti, jam, guru, ruang, dan alasannya, lalu klik Simpan. Waktu yang bentrok atau hari libur ditolak.', 'Bila absensinya belum diisi, semua siswanya pindah ke waktu baru. Bila sudah diisi, hanya yang tidak hadir yang mendapat pertemuan pengganti.', 'Untuk membatalkannya, klik pertemuan yang lama, lalu klik Batalkan jadwal ulang. Tidak bisa lagi setelah absensi penggantinya diisi.'] },
      { judul: 'Bila Anda digantikan atau menggantikan', untuk: ['Guru'], langkah: ['Beri tahu kantor bila Anda berhalangan. Koordinator Program atau Staff yang menunjuk pengganti.', 'Kelas yang Anda gantikan muncul di kalender Anda dengan tanda "Menggantikan".', 'Pertemuan Anda yang diajar guru lain bertanda "Digantikan".'] },
      { judul: 'Menghapus permanen', untuk: bisa('kalender', 'delete'), langkah: ['Cari liburnya di daftar Libur dan kegiatan, lalu klik ikon tempat sampah (Hapus). Data yang dihapus tidak bisa dikembalikan.'] },
    ],
    catatan: [{ teks: 'Libur, kegiatan, dan guru pengganti langsung berlaku tanpa persetujuan.', untuk: bisa('kalender', 'create') }, { teks: 'Guru pengganti hanya berlaku pada tanggal yang dipilih. Jadwal utama tidak berubah. Alasannya tidak terlihat oleh siswa dan guru.', untuk: bisa('jadwal', 'update') }, { teks: 'Libur dan kegiatan terlihat oleh semua orang. Kelas yang tampil hanya kelas di program Anda.', untuk: ['KoorProgram'] }, { teks: 'Libur dan kegiatan terlihat oleh semua orang. Kelas yang tampil hanya kelas di level Anda.', untuk: ['KoorLevel'] }, { teks: 'Anda melihat kelas dan ujian semua program, hanya untuk dibaca. Jadwalnya diatur Koordinator Program, Staff, atau Admin.', untuk: ['HRKeuangan'] }],
  },
  '/siswa': {
    ringkas: 'Data siswa yang pendaftarannya sudah disetujui, beserta program, level, dan jadwalnya.',
    bagian: [
      { judul: 'Melihat data siswa', untuk: kecuali(bisa('siswa', 'read'), ...MENGAJAR), langkah: ['Cari dengan nama, nomor induk, email, atau nomor HP.', 'Klik barisnya untuk membuka rincian. Isinya dibagi menjadi tab: Program dan jadwal, Tagihan, Kehadiran, dan Biodata. Tab yang tampil mengikuti hak akses Anda.'] },
      { judul: 'Melihat kehadiran dan nilai', untuk: bisa('absensi', 'read'), langkah: ['Buka rincian siswa, lalu pilih tab Kehadiran.', 'Di sana ada jumlah hadir, izin, sakit, dan alpa di level sekarang, serta lima pertemuan terakhir. Peran yang boleh melihat nilai juga menemukan nilainya di tab yang sama.'] },
      { judul: 'Melihat data siswa', untuk: MENGAJAR, langkah: ['Cari dengan nama atau nomor induk, lalu klik barisnya.', 'Anda melihat umur, kelas di sekolah, tujuan kursus, serta nama dan HP walinya. Untuk data lain, tanyakan kepada Front Office atau Koordinator Program.'] },
      { judul: 'Melihat kartu bayaran', untuk: bisa('tagihan', 'read'), langkah: ['Buka rincian siswa, pilih tab Tagihan, lalu klik Kartu bayaran.', 'Kartu menunjukkan bulan yang sudah lunas, belum dibayar, dan terlambat di setiap program.'] },
      { judul: 'Mengubah data siswa', untuk: PENGURUS, langkah: ['Buka rincian siswa, pilih tab Biodata, lalu klik Ubah data.', 'Perbaiki isiannya, lalu klik Simpan. Email dipakai siswa untuk masuk, jadi hanya Admin dan SA yang bisa mengubahnya.'] },
      { judul: 'Memilih atau memindah jadwal', untuk: PENGURUS, langkah: ['Buka rincian siswa. Jadwalnya ada di tab Program dan jadwal.', 'Klik Pilih jadwal atau Ubah jadwal, centang jadwalnya, lalu klik Simpan.', 'Jadwal yang penuh atau bentrok tidak bisa dipilih.'] },
      { judul: 'Menetapkan atau menaikkan level', untuk: PENAGIH, langkah: ['Buka rincian siswa, pilih tab Tagihan, lalu pilih level baru di bagian Biaya siswa.', 'Klik Tetapkan level untuk siswa Placement Test, atau Naik / ubah level untuk siswa lain.', 'Di jendela yang muncul, pilih setiap buku: beli atau tidak beli. Koordinator Program, Admin, dan SA juga bisa memilih gratis, dengan alasan.', 'Klik Ubah level. Buku yang tidak dipilih tidak ditagihkan. Pilih lagi jadwalnya setelah level berubah.'] },
      { judul: 'Memberi diskon biaya kursus', untuk: KERINGANAN, langkah: ['Buka rincian siswa, pilih tab Tagihan, lalu klik Atur diskon di bagian Biaya siswa.', 'Isi nominal dan alasan. Diskon memotong tagihan bulanan berikutnya, bukan tagihan yang sudah dibuat.', 'Alasannya hanya terlihat oleh staf. Siswa hanya melihat besar potongannya.', 'Paket tidak mendapat diskon ini, karena harga paket sudah termasuk diskon.'] },
      { judul: 'Menjadikan program gratis', untuk: KERINGANAN, langkah: ['Buka rincian siswa, lalu klik ikon kado (Tandai gratis) di baris programnya.', 'Isi alasannya. Biaya kursus berikutnya tidak ditagih.', 'Klik ikon yang sama untuk membatalkannya.'] },
      { judul: 'Melanjutkan setelah pertemuan gratis', untuk: PENAGIH, langkah: ['Siswa dari level tertentu mendapat pertemuan gratis di Coding Level 1. Selama itu biaya kursusnya tidak ditagih; bukunya tetap berbayar.', 'Setelah jatahnya habis, siswanya muncul di Perlu dikerjakan. Yang dihitung hanya pertemuan yang dihadiri.', 'Buka rincian siswa. Di tab Tagihan klik Lanjut berbayar dan pilih bulannya, atau hentikan programnya di tab Program dan jadwal bila tidak dilanjutkan.'] },
      { judul: 'Mengurus kelas privat', untuk: PENAGIH, langkah: ['Buka rincian siswa, lalu pilih tab Tagihan. Di sana ada sisa pertemuannya. Yang mengurangi hanya pertemuan yang dihadiri; izin, sakit, dan alpa tidak hangus.', 'Saat tersisa 2 pertemuan atau kurang, siswanya muncul di Perlu dikerjakan. Klik Tagihkan paket berikutnya, atau biarkan siswa membelinya sendiri dari Home di web siswa.', 'Paket berikutnya baru bisa ditagihkan setelah paket sebelumnya lunas.', 'Untuk berpindah jenis kelas, klik Jadikan kelas privat atau Jadikan kelas biasa, lalu pilih lagi jadwalnya di tab Program dan jadwal.'] },
      { judul: 'Menghentikan info promo', untuk: PENGURUS, langkah: ['Buka rincian siswa, pilih tab Biodata, lalu lihat baris Info promo ECC.', 'Klik Hentikan info promo bila siswa atau walinya tidak mau lagi, atau Izinkan info promo bila sudah menyetujuinya.'] },
      { judul: 'Mengunduh daftar siswa', untuk: bisa('unduh_siswa', 'read'), langkah: ['Saring statusnya bila perlu, lalu klik Unduh CSV. Isinya hanya nomor induk, nama, program, dan status.', 'Setiap unduhan tercatat di Riwayat perubahan.'] },
      { judul: 'Menonaktifkan siswa', untuk: KERINGANAN, langkah: ['Buka rincian siswa, pilih tab Biodata, lalu klik Nonaktifkan. Siswa tidak bisa masuk lagi sampai diaktifkan kembali.', 'Siswa yang nonaktif karena cuti lebih dari 2 bulan harus membayar biaya registrasi lagi saat diaktifkan.'] },
    ],
    catatan: [{ teks: 'Siswa baru ditambahkan lewat menu Registrasi, bukan dari halaman ini.', untuk: PENGURUS }, { teks: 'Daftar tidak menampilkan jumlah seluruh siswa. Pakai pencarian untuk menemukan siswanya.', untuk: TANPA_JUMLAH }, { teks: 'Anda hanya melihat siswa di jadwal yang Anda ajar. Siswa yang belum dipilihkan jadwal terlihat oleh semua guru di levelnya.', untuk: ['Guru'] }, { teks: 'Anda hanya melihat siswa di program atau level yang Anda pegang. Siswa yang ikut dua program terlihat oleh kedua koordinatornya, tetapi tagihan, absensi, dan nilainya hanya dari program Anda sendiri.', untuk: KOORDINATOR }],
  },
  '/guru': {
    ringkas: 'Data guru. Akun untuk masuk dibuat sekaligus saat guru ditambahkan.',
    bagian: [
      { judul: 'Menambah guru dan akunnya', untuk: bisa('guru', 'create'), langkah: ['Klik Tambah guru.', 'Isi nama, email, password awal, dan program yang diajar, lalu klik Simpan & ajukan.', 'Setelah disetujui di menu Persetujuan, guru bisa masuk dengan email dan password awal itu, lalu diminta membuat passwordnya sendiri.'] },
      ubahMaster(bisa('guru', 'create')),
      { judul: 'Melihat data guru', langkah: ['Cari dengan nama guru.', 'Yang tampil mengikuti tugas Anda. Alamat hanya terlihat oleh HR & Keuangan, Admin, SA, dan guru itu sendiri. Sesama guru hanya melihat nama dan programnya.'] },
    ],
    catatan: [{ teks: APPROVAL, untuk: bisa('guru', 'create') }, { teks: 'Guru yang dinonaktifkan tidak bisa masuk lagi setelah disetujui. Akunnya aktif kembali bila gurunya diaktifkan.', untuk: bisa('guru', 'create') }],
  },
  '/level': {
    ringkas: 'Tingkatan belajar di setiap program, misalnya Kinder di Bahasa Inggris.',
    bagian: [
      { judul: 'Menambah level', untuk: bisa('level', 'create'), langkah: ['Klik Tambah level.', 'Pilih program, isi nama level dan urutannya, lalu klik Simpan & ajukan.', 'Angka urutan menentukan posisinya di semua pilihan level: angka kecil tampil lebih dulu. Contohnya SD, lalu SMP, lalu SMA.'] },
      ubahMaster(bisa('level', 'create')),
      { judul: 'Melihat daftar level', langkah: ['Cari dengan nama level atau program. Daftar tersusun menurut program, lalu urutannya.'] },
    ],
    catatan: [{ teks: APPROVAL, untuk: bisa('level', 'create') }, { teks: 'Placement Test hanya untuk Bahasa Inggris, dipakai pendaftar yang belum tahu levelnya.' }, { teks: 'Dapat Coding gratis: siswa level itu mendapat pertemuan gratis di level Coding yang jumlah pertemuan gratisnya diisi.' }],
  },
  '/buku': {
    ringkas: 'Daftar buku, harga, stok, stock opname, dan pembeliannya. Setiap buku dipilih beli, tidak beli, atau gratis saat siswa mendaftar atau ganti level.',
    bagian: [
      { judul: 'Menambah buku', untuk: bisa('buku', 'create'), langkah: ['Klik Tambah buku.', 'Isi judul dan penerbit, pilih program dan levelnya, lalu isi stok awalnya.', 'Isi harga jual dan harga beli bila kolomnya ada, lalu klik Simpan & ajukan.'] },
      ubahMaster(bisa('buku', 'create')),
      { judul: 'Menghitung stok di rak (stock opname)', untuk: bisa('stok_opname', 'update'), langkah: ['Catat dulu buku yang sudah datang dan yang sudah terjual. Lalu buka tab Stock opname, klik Mulai stock opname, dan pilih programnya.', 'Hitung buku di rak, lalu ketik jumlahnya. Angkanya langsung tersimpan, jadi boleh dilanjutkan nanti atau dikerjakan berdua.', 'Bila jumlahnya berbeda dari aplikasi, pilih alasannya. Alasan yang sama untuk banyak judul cukup dipilih sekali di bagian bawah.', 'Klik Ajukan hasil. Stok berubah setelah disetujui. Judul yang tidak dihitung tidak berubah.'] },
      { judul: 'Mengisi stok awal banyak judul sekaligus', untuk: bisa('stok_opname', 'update'), langkah: ['Mulai stock opname untuk programnya, lalu ketik jumlah setiap judul.', 'Di bagian bawah, pilih alasan Stok awal, lalu klik Ajukan hasil.'] },
      { judul: 'Memutuskan hasil stock opname', untuk: memutuskan('stok_opname'), langkah: ['Buka menu Persetujuan, lalu tab Stock opname. Klik Periksa untuk melihat selisih, alasan, dan siapa yang menghitung.', 'Klik Setujui supaya stok disesuaikan, atau Kembalikan dan tulis judul yang perlu dihitung ulang.'] },
      { judul: 'Mengajukan pembelian buku', untuk: bisa('pembelian_buku', 'create'), langkah: ['Buka tab Pembelian, lalu klik Ajukan pembelian.', 'Pilih program, isi dibeli dari siapa, lalu pilih judul, jumlah, dan harga belinya. Klik Tambah judul untuk judul lain.', 'Isi ongkirnya bila ada, pilih asal uangnya, lalu klik Ajukan. Pembelian ini tercatat sendiri di Pengeluaran dan disetujui di sana.', 'Pesan bukunya setelah statusnya Menunggu buku datang.'] },
      { judul: 'Mencatat buku yang datang', untuk: bisa('pembelian_buku', 'update'), langkah: ['Buka tab Pembelian, klik ikon mata (Lihat rincian) di pesanannya, lalu klik Catat buku datang.', 'Hitung bukunya, isi jumlah setiap judul, dan isi 0 untuk yang belum datang. Klik Simpan. Stoknya langsung bertambah.', 'Sisanya dicatat lagi dengan cara yang sama saat datang.'] },
      { judul: 'Memperbaiki catatan buku datang', untuk: bisa('pembelian_buku', 'create'), langkah: ['Buka rincian pembeliannya, lalu klik Batalkan catatan di samping tanggalnya dan isi alasannya. Stoknya dikurangi lagi.', 'Bila sisa pesanan tidak akan datang, klik Tutup sisa pesanan.'] },
      { judul: 'Melihat daftar buku', langkah: ['Cari dengan judul, penerbit, atau program.'] },
    ],
    catatan: [{ teks: APPROVAL, untuk: bisa('buku', 'create') }, { teks: 'Buku yang harganya Belum diisi belum bisa dipilih atau ditagihkan. Klik Ubah dan isi harga jualnya.', untuk: bisa('harga_buku', 'update') }, { teks: 'Stok berkurang sendiri saat buku ditagihkan, termasuk lewat pendaftaran, ganti level, dan buku gratis. Stok kembali bila tagihannya dibatalkan.' }, { teks: 'Stok buku yang sudah aktif tidak bisa diketik di formulir buku. Stoknya berubah lewat Stock opname atau Pembelian.', untuk: bisa('buku', 'create') }, { teks: 'Buku yang terjual selagi stock opname menunggu persetujuan tetap dihitung: yang disetujui adalah selisihnya.', untuk: bisa('stok_opname', 'read') }, { teks: 'Harga beli buku mengikuti pembelian terakhir yang bukunya sudah datang.', untuk: bisa('pembelian_buku', 'create') }, { teks: 'Anda tidak melihat harga buku. Harganya diisi Koordinator Program saat menyetujui pengajuan Anda.', untuk: ['Staff'] }, { teks: 'Stock opname buatan sendiri di program Anda boleh Anda setujui sendiri. Buku baru dan perubahan harga harus disetujui orang lain.', untuk: ['KoorProgram'] }],
  },
  '/jadwal': {
    ringkas: 'Hari, jam, ruang, dan guru untuk setiap kelas.',
    bagian: [
      { judul: 'Membuat jadwal', untuk: bisa('jadwal', 'create'), langkah: ['Pastikan level, guru, dan ruangnya sudah ada.', 'Klik Tambah jadwal, lalu pilih program, level, guru, ruang, hari, dan jam.', 'Isi tanggal mulai dan tanggal selesai, lalu klik Simpan & ajukan.'] },
      { judul: 'Membuat jadwal kelas privat', untuk: bisa('jadwal', 'create'), langkah: ['Isi seperti jadwal biasa, lalu centang Kelas privat.', 'Jadwal privat paling banyak untuk 2 siswa, hanya bisa dipilih siswa privat, dan tidak tampil di formulir pendaftaran.'] },
      ubahMaster(bisa('jadwal', 'create')),
      { judul: 'Melihat jadwal', langkah: ['Cari dengan nama guru, level, program, atau ruang.', 'Guru hanya melihat jadwalnya sendiri. Untuk melihat per tanggal, buka menu Kalender.'] },
    ],
    catatan: [{ teks: 'Guru berhalangan untuk tanggal tertentu diatur di menu Kalender, bukan dengan mengubah jadwal.', untuk: bisa('jadwal', 'create') }, { teks: 'Jadwal buatan sendiri di program Anda boleh Anda setujui sendiri.', untuk: ['KoorProgram'] }, { teks: 'Jadwal yang bentrok guru atau ruang ditolak otomatis.', untuk: bisa('jadwal', 'create') }, { teks: APPROVAL, untuk: bisa('jadwal', 'create') }],
  },
  '/sekolah': {
    ringkas: 'Daftar sekolah yang bisa dipilih di formulir pendaftaran.',
    bagian: [
      { judul: 'Merapikan nama yang diketik pendaftar', untuk: bisa('sekolah', 'update'), langkah: ['Lihat bagian Belum ada di daftar. Bagian ini hanya tampil bila ada nama yang perlu dirapikan.', 'Bila sekolahnya sudah ada dengan ejaan lain, klik Gabungkan, pilih nama yang benar, lalu konfirmasi. Penggabungan tidak bisa dibatalkan.', 'Bila sekolahnya memang baru, klik Tambahkan ke daftar, perbaiki namanya, pilih jenjangnya, lalu klik Simpan.'] },
      { judul: 'Menambah sekolah', untuk: bisa('sekolah', 'create'), langkah: ['Klik Tambah sekolah, isi nama lengkap dan jenjangnya, lalu klik Simpan.', 'Jenjang menentukan sekolahnya muncul untuk kelas berapa. Misalnya SMP dan MTs muncul untuk Kelas 7 sampai 9.'] },
      { judul: 'Mengubah atau menonaktifkan', untuk: bisa('sekolah', 'update'), langkah: ['Klik ikon pensil untuk mengubah. Nama sekolah di data siswanya ikut berubah.', 'Klik ikon daya merah supaya sekolah tidak muncul lagi di formulir. Data siswanya tetap.'] },
      { judul: 'Melihat daftar sekolah', langkah: ['Cari dengan nama atau nomor sekolah, atau saring menurut jenjang.'] },
    ],
    catatan: [{ teks: 'Perubahan di sini langsung berlaku tanpa persetujuan.', untuk: bisa('sekolah', 'update') }],
  },
  '/ruang': {
    ringkas: 'Daftar ruang kelas dan kapasitasnya.',
    bagian: [
      { judul: 'Menambah ruang', untuk: bisa('ruang', 'create'), langkah: ['Klik Tambah ruang, isi kode ruang dan kapasitas, lalu klik Simpan.', 'Kapasitas membatasi jumlah siswa per jadwal. Kosongkan bila tidak dibatasi.'] },
      { judul: 'Menonaktifkan ruang', untuk: bisa('ruang', 'create'), langkah: ['Klik ikon daya merah (Nonaktifkan) di baris ruang. Ruang yang masih dipakai jadwal aktif tidak bisa dinonaktifkan.'] },
      { judul: 'Melihat ruang', langkah: ['Cari dengan kode atau nama ruang.'] },
    ],
    catatan: [{ teks: 'Ruang langsung bisa dipakai tanpa persetujuan.', untuk: bisa('ruang', 'create') }],
  },
  '/cuti': {
    ringkas: 'Pengajuan cuti siswa, guru, dan staf, beserta akibatnya pada tagihan dan kelas.',
    bagian: [
      { judul: 'Mengajukan cuti sendiri', untuk: mengajukan('cuti_pegawai'), langkah: ['Buka tab Cuti saya, lalu isi tanggal mulai, tanggal selesai, dan alasannya.', 'Klik Ajukan cuti. Yang memutuskan: Koordinator Program untuk guru di programnya, serta HR & Keuangan, Principal, Admin, atau SA.', 'Selama menunggu atau sebelum cuti mulai, Anda bisa klik Batalkan.'] },
      { judul: 'Memutuskan cuti siswa', untuk: memutuskan('cuti_siswa'), langkah: ['Buka menu Persetujuan, lalu tab Cuti. Baca tanggal mulainya, bulan bebas biayanya, alasannya, dan tagihan yang akan berubah.', 'Klik Setujui lalu konfirmasi, atau klik Tolak dan isi alasannya.', 'Tagihan bulan cuti yang belum dibayar dibatalkan. Paket atau bulan yang sudah dibayar tidak hangus, tetapi berlaku setelah cuti.'] },
      { judul: 'Menyetujui semua cuti sekaligus', untuk: memutuskan('cuti_pegawai'), langkah: ['Buka menu Persetujuan, lalu tab Cuti. Cuti siswa serta cuti guru dan staf disetujui sendiri-sendiri.', 'Klik Setujui semua, periksa nama dan tanggalnya di popup, lalu klik tombol Setujui.', 'Yang tidak bisa disetujui tetap menunggu dan alasannya ditampilkan.'] },
      { judul: 'Siswa masuk lagi setelah cuti', untuk: PENGURUS, langkah: ['Siswa bisa menekan Masuk lagi di akunnya. Staf juga bisa: di tab Siswa, cari namanya di saringan Sedang cuti, lalu klik Masuk lagi.', 'Pilih mulai hari ini atau tanggal 1 bulan depan. Bulan saat siswa masuk ditagih penuh dan tagihannya langsung dibuat.', 'Siswa muncul lagi di absensi mulai tanggal itu.'] },
      { judul: 'Cuti siswa lewat 2 bulan', untuk: memutuskan('cuti_siswa'), langkah: ['Siswa yang belum masuk lagi setelah 2 bulan dinonaktifkan otomatis, termasuk akunnya. Lihat di saringan Lewat batas.', 'Bila siswa kembali, buka menu Siswa, buka rinciannya, lalu klik Aktifkan.', 'Pilih cara bayar biaya registrasinya, atau bebaskan dengan alasan. Setelah itu siswa bisa masuk lagi dengan password lamanya.'] },
      { judul: 'Memutuskan cuti guru dan staf', untuk: memutuskan('cuti_pegawai'), langkah: ['Buka menu Persetujuan, lalu tab Cuti. Untuk guru, kelas yang terdampak tampil di bawah tanggalnya.', 'Klik Setujui lalu konfirmasi, atau klik Tolak dan isi alasannya.'] },
      { judul: 'Mengatur kelas guru yang cuti', untuk: bisa('jadwal', 'update'), langkah: ['Selama ada kelas yang belum ada penggantinya, lonceng menampilkan Kelas guru cuti belum ada pengganti. Klik baris itu, atau buka cuti gurunya dengan saringan Disetujui.', 'Klik Atur pengganti pada kelas yang belum ada penggantinya. Pertemuan lain selama cuti langsung tercentang.', 'Pilih guru pengganti atau tiadakan pertemuannya, lalu klik Simpan.'] },
    ],
    catatan: [{ teks: 'Cuti siswa boleh mulai tanggal berapa pun. Bila mulai di tengah bulan, bulan itu tetap ditagih penuh dan bebas biaya mulai tanggal 1 bulan berikutnya, paling lama 2 bulan. Contoh: mulai 16 Januari, Januari tetap dibayar, bebas biaya Februari dan Maret.', untuk: PENGURUS }, { teks: 'Siswa boleh cuti lagi setelah satu bulan penuh belajar.', untuk: PENGURUS }, { teks: 'Alasan cuti siswa hanya terlihat oleh yang memutuskannya. Anda melihat tanggalnya saja.', untuk: kecuali(['Principal', 'KoorLevel', 'FrontOffice', 'Staff'], ...memutuskan('cuti_siswa')) }, { teks: 'Siswa yang rencananya cuti 1 bulan tetapi belum menekan Masuk lagi tetap dihitung cuti sampai 2 bulan.', untuk: PENGURUS }, { teks: 'Menyetujui cuti guru tidak otomatis menunjuk pengganti. Kelas yang belum diatur tetap tercatat atas nama guru itu.', untuk: memutuskan('cuti_pegawai') }, { teks: 'Untuk siswa yang ikut dua program, cukup salah satu Koordinator Programnya yang memutuskan.', untuk: ['KoorProgram'] }],
  },
  '/absensi': {
    ringkas: 'Mencatat kehadiran siswa di setiap pertemuan.',
    bagian: [
      { judul: 'Mengisi absensi', untuk: bisa('absensi', 'create'), langkah: ['Di tab Isi absensi, pilih tanggalnya (bawaannya hari ini). Hanya kelas pada hari itu yang muncul.', 'Klik Isi absensi di kelasnya. Pertemuan 14 hari terakhir yang terlewat ada di bagian Belum diisi.', 'Semua siswa sudah ditandai hadir. Ubah hanya yang izin, sakit, atau alpa.', 'Periksa jumlahnya di bawah, lalu klik Simpan absensi. Anda kembali ke daftar kelas untuk mengisi yang berikutnya.'] },
      { judul: 'Mengubah absensi yang sudah diisi', untuk: bisa('absensi', 'update'), langkah: ['Pilih tanggalnya, lalu klik Lihat di kelasnya. Nama pengisi terakhir tertulis di atas daftar siswa.', 'Ubah kehadiran siswa, lalu klik Simpan absensi. Absensi lama diganti, tidak tercatat dua kali.'] },
      { judul: 'Notifikasi absensi yang belum disimpan', untuk: bisa('absensi', 'create'), langkah: ['Setelah jam kelas selesai dan absensinya belum disimpan, angka di lonceng dan di menu Absensi bertambah. Hitungannya mencakup 14 hari terakhir.', 'Klik lonceng, lalu Absensi belum disimpan, dan isi kelasnya. Angkanya berkurang sendiri setelah disimpan.'] },
      { judul: 'Melihat laporan harian', langkah: ['Buka tab Laporan harian dan pilih tanggalnya.', 'Siswa yang disorot perlu perhatian: sering tidak masuk, berturut-turut atau dalam 30 hari terakhir. Batasnya tertulis di atas daftar dan diatur Admin atau SA di menu Pengaturan.', 'Rekap per kelas menunjukkan kelas yang absensinya belum diisi.'] },
      { judul: 'Mengisi absensi sebagai guru pengganti', untuk: ['Guru'], langkah: ['Kelas yang Anda gantikan muncul di daftar yang sama mulai hari pertemuannya, dengan keterangan menggantikan siapa.', 'Klik Isi absensi, ubah yang tidak hadir, lalu klik Simpan absensi.'] },
      { judul: 'Melihat riwayat', langkah: ['Buka tab Riwayat, lalu cari nama siswa atau guru.'] },
    ],
    catatan: [{ teks: 'Bila Anda pindah halaman, kelas, atau tanggal sebelum menyimpan, portal bertanya dulu supaya isiannya tidak hilang.', untuk: bisa('absensi', 'update') }, { teks: 'Tanda hadir otomatis baru tercatat setelah Anda klik Simpan absensi. Bila kelas berisi siswa lama dan siswa yang terdaftar setelah tanggal itu, siswa barunya tidak ditandai otomatis.', untuk: bisa('absensi', 'update') }, { teks: 'Siswa yang belum punya jadwal muncul di semua kelas levelnya. Setelah diabsen di satu kelas, ia tidak bisa diabsen lagi di kelas lain level itu pada tanggal yang sama.', untuk: bisa('absensi', 'update') }, { teks: 'Bila pertemuan digantikan, guru aslinya tidak bisa mengisi absensi tanggal itu. Nilai tetap diisi guru asli.', untuk: bisa('absensi', 'update') }],
  },
  '/nilai': {
    ringkas: 'Nilai siswa per level, dengan rata-rata yang dihitung otomatis.',
    bagian: [
      { judul: 'Mengatur komponen dan bobot', untuk: bisa('komponen_nilai', 'update'), langkah: ['Pilih program, lalu level, lalu klik Atur komponen & bobot.', 'Isi nama komponen (misalnya Tugas, UTS, UAS) dan bobotnya. Totalnya harus 100%.', 'Klik Simpan komponen.'] },
      { judul: 'Mengisi nilai', untuk: bisa('nilai', 'update'), langkah: ['Pilih program, lalu level. Bila Anda hanya mengajar satu level, keduanya langsung terpilih.', 'Isi nilai 0 sampai 100 di setiap kolom, lalu klik Simpan nilai.', 'Rata-rata muncul setelah semua komponen terisi.'] },
      { judul: 'Melihat nilai', untuk: kecuali(bisa('nilai', 'read'), ...bisa('nilai', 'update')), langkah: ['Pilih program, lalu level, untuk menampilkan nilai siswanya.'] },
    ],
    catatan: [{ teks: 'Bila Anda pindah halaman, program, atau level sebelum menyimpan, portal bertanya dulu supaya nilainya tidak hilang.', untuk: bisa('nilai', 'update') }],
  },
  '/ujian': {
    ringkas: 'Ujian Bahasa Inggris, try out Bimbel dan Coding, peserta, serta hasilnya. Nama menunya mengikuti program Anda.',
    bagian: [
      { judul: 'Membuat ujian atau try out', untuk: bisa('ujian', 'update'), langkah: ['Klik tombol Tambah di atas daftar.', 'Isi nama, program, level, tanggal, jam, ruang, dan biaya. Isi biaya 0 bila gratis untuk semua. Ruang yang sudah dipakai pada jam itu ditolak. Program menentukan jenisnya: Bahasa Inggris memakai ujian, Bimbel dan Coding memakai try out. Biayanya terisi dari menu Tarif dan bisa diubah.', 'Centang Aktif supaya siswa bisa melihat dan mendaftar. Jadwalnya juga muncul di kalender guru dan siswa.'] },
      { judul: 'Memilih kelas yang ikut', untuk: bisa('ujian', 'update'), langkah: ['Setelah memilih level, lihat bagian Kelas di bawahnya.', 'Centang satu atau beberapa kelas. Biarkan Semua kelas di level ini bila semuanya ikut.', 'Hanya siswa di kelas itu yang bisa mendaftar atau didaftarkan. Siswa yang belum punya jadwal tetap bisa ikut.'] },
      { judul: 'Mendaftarkan peserta', untuk: bisa('ujian', 'update'), langkah: ['Klik ikon orang (Peserta & hasil) di baris ujian.', 'Klik Daftarkan semua untuk semua siswa di kelas yang dipilih, atau cari satu siswa lalu klik ikon Daftarkan.', 'Bila ujian berbiaya, tagihannya dibuat otomatis.'] },
      { judul: 'Memberi gratis atau diskon ke satu siswa', untuk: KERINGANAN, langkah: ['Saat mendaftarkan siswa, pilih Penuh, Diskon, atau Gratis. Diskon dan gratis perlu alasan.', 'Untuk peserta yang sudah terdaftar, termasuk yang mendaftar sendiri, klik ikon Atur biaya di barisnya.', 'Tagihannya langsung menyesuaikan. Alasannya hanya terlihat oleh staf, dan potongannya tidak bisa melebihi yang belum dibayar.'] },
      { judul: 'Menunjuk pembuat soal, penguji, dan pengawas', untuk: bisa('ujian', 'update'), langkah: ['Klik ikon papan (Petugas) di baris ujian, pilih tugas dan orangnya, lalu klik Tunjuk. Satu ujian boleh punya beberapa petugas.', 'Yang sedang cuti, mengajar kelas lain, atau bertugas di ujian lain pada jam itu tidak bisa dipilih sebagai penguji dan pengawas.', 'Klik Naskah selesai setelah soalnya jadi, dan Hadir setelah pengawas bertugas. Tanpa tanda itu, insentifnya tidak masuk gaji.', 'Bila pengujinya lebih dari satu, pilih siapa yang menguji setiap siswa di Peserta & hasil.'] },
      { judul: 'Bila Anda petugas ujian', untuk: bisa('ujian', 'read'), langkah: ['Tugas Anda tertulis di bawah nama ujiannya.', 'Penguji mengisi nilai lewat ikon orang (Peserta & hasil), walau bukan guru kelasnya.'] },
      { judul: 'Mengisi hasil', untuk: bisa('nilai', 'create'), langkah: ['Klik ikon orang (Peserta & hasil), isi nilai 0 sampai 100, lalu klik Simpan hasil.', 'Hasil baru bisa diisi mulai hari ujiannya.'] },
      { judul: 'Melihat hasil', untuk: kecuali(bisa('nilai', 'read'), ...bisa('nilai', 'create')), langkah: ['Klik ikon orang (Peserta & hasil) di baris ujian.'] },
    ],
    catatan: [{ teks: 'Siswa juga bisa mendaftar sendiri dari akunnya.' }, { teks: 'Hasil ujian dan try out tercantum di raport sebagai catatan. Hasilnya tidak mengubah rata-rata nilai dan tidak menaikkan level.' }, { teks: 'Menu Ujian dipakai untuk ujian kenaikan level. Nilai tugas, ulangan harian, dan ulangan bulanan diisi di menu Nilai.' }],
  },
  '/raport': {
    ringkas: 'Raport berisi nilai, kehadiran, hasil ujian, dan catatan guru.',
    bagian: [
      { judul: '1. Membuat draft', untuk: bisa('raport', 'create'), langkah: ['Klik Buat raport, pilih program dan level, lalu isi periode.', 'Klik Buat draft. Draft dibuat untuk semua siswa aktif di level itu.'] },
      { judul: '2. Menulis catatan', untuk: bisa('raport', 'update'), langkah: ['Klik ikon mata (Lihat) pada raport siswa.', 'Isi Catatan guru, lalu klik Simpan catatan.'] },
      { judul: '3. Menerbitkan', untuk: bisa('raport', 'approve'), langkah: ['Klik ikon mata (Lihat). Bila nilai baru berubah, klik Hitung ulang nilai & absensi.', 'Klik Terbitkan. Siswa langsung bisa melihat raportnya.'] },
      { judul: 'Menghapus draft', untuk: bisa('raport', 'delete'), langkah: ['Klik ikon mata (Lihat) pada draft yang salah, lalu klik Hapus draft dan konfirmasi. Raport yang sudah terbit tidak bisa dihapus.'] },
      { judul: 'Melihat raport', langkah: ['Cari nama siswa atau periode, lalu klik ikon mata (Lihat).'] },
    ],
    catatan: [{ teks: 'Raport tidak bisa diterbitkan bila ada nilai yang kosong, dan tidak bisa diubah setelah terbit.' }],
  },
  '/tagihan': {
    ringkas: 'Tagihan siswa, kwitansi, dan pengingat tagihan. Yang belum lunas tampil di atas, mulai dari yang paling lama terlambat.',
    bagian: [
      { judul: 'Memeriksa pembayaran dari siswa', untuk: PENAGIH, langkah: ['Buka menu Persetujuan, lalu tab Pembayaran siswa. Yang dikabarkan siswa tampil di sana, lengkap dengan cara bayarnya: tunai, QRIS, atau transfer.', 'Klik Lihat bukti bila ada. Bukti tidak wajib, jadi bila tidak ada cocokkan dengan uang yang masuk.', 'Klik Setujui bila uangnya sudah diterima. Pembayaran tercatat otomatis.', 'Klik Tolak dan isi alasannya bila tidak sesuai. Siswa bisa mengirim ulang.'] },
      { judul: 'Mencatat pembayaran langsung', untuk: PENAGIH, langkah: ['Cari siswanya, lalu klik ikon mata (Lihat rincian) di tagihannya.', 'Klik Catat pembayaran, pilih cara bayarnya, lalu isi jumlahnya. Klik Isi sisa tagihan bila dibayar lunas.', 'Klik Simpan pembayaran, lalu konfirmasi jumlahnya. Kwitansinya langsung muncul di rincian.'] },
      { judul: 'Membetulkan pembayaran yang salah dicatat', untuk: PENGOREKSI, langkah: ['Buka rincian tagihannya, lalu klik Koreksi di samping pembayaran yang salah.', 'Pilih yang terjadi: ada yang salah isi, seharusnya tidak dicatat, atau uangnya dikembalikan ke siswa.', 'Isi jumlah dan cara bayar yang benar. Bila salah siswa, centang Masukkan ke tagihan atau siswa lain, lalu pilih siswa dan tagihannya.', 'Isi alasannya, lalu klik Ajukan koreksi. Catatan lama tetap berlaku sampai koreksinya disetujui.', 'Pantau di tab Koreksi. Selama masih menunggu, Anda bisa klik Batalkan koreksi.'] },
      { judul: 'Menyetujui koreksi pembayaran', untuk: memutuskan('koreksi_kas'), langkah: ['Buka menu Persetujuan, lalu tab Koreksi pembayaran. Bandingkan catatan lama dan yang benar.', 'Klik Setujui lalu konfirmasi, atau klik Tolak dan isi alasannya.', 'Kwitansi yang salah ditandai Dibatalkan, dan kwitansi baru dibuat bila uangnya memang ada.'] },
      { judul: 'Membuka tagihan seorang siswa', untuk: PER_SISWA, langkah: ['Ketik nama atau nomor induk di Cari tagihan seorang siswa, lalu pilih siswanya.', 'Semua tagihannya tampil beserta sisa yang belum dibayar. Klik Ganti siswa untuk melayani siswa berikutnya.', 'Bila Anda tahu nomor tagihannya, ketik di kolom Cari di bagian atas portal.'] },
      { judul: 'Melihat dan mencetak kwitansi', untuk: PER_SISWA, langkah: ['Buka tab Kwitansi. Yang tampil adalah pembayaran yang diterima atau dicatat hari ini.', 'Untuk kwitansi lama, cari dan pilih siswanya di bagian atas.', 'Klik ikon kwitansi, lalu klik Cetak / simpan PDF.'] },
      { judul: 'Melihat dan mencetak kwitansi', untuk: DAFTAR_UANG, langkah: ['Buka tab Kwitansi, lalu cari nama siswa atau nomor kwitansinya.', 'Klik ikon kwitansi, lalu klik Cetak / simpan PDF.'] },
      { judul: 'Melihat dan mencetak kartu bayaran', langkah: ['Buka rincian tagihan siswa, lalu klik Kartu bayaran. Tombol yang sama ada di menu Siswa, di tab Tagihan pada rincian siswanya.', 'Hijau berarti lunas, kuning belum dibayar, merah terlambat, dan biru sedang diperiksa. Bulan cuti ditandai Cuti dan tidak ditagih. Tagihan paket mengisi semua bulannya.', 'Klik satu bulan untuk membuka tagihan dan kwitansinya. Klik panah untuk pindah tahun.', 'Klik Cetak / simpan PDF untuk mencetaknya. Kartu terisi sendiri dari pembayaran yang dicatat.'] },
      { judul: 'Mengubah tagihan', untuk: KERINGANAN, langkah: ['Buka rincian tagihan, lalu klik Ubah tagihan.', 'Ubah jatuh tempo atau nominalnya, isi alasannya, lalu klik Simpan perubahan.', 'Tagihan yang sudah ada pembayarannya tidak bisa diubah. Nominal paket mengikuti menu Tarif.'] },
      { judul: 'Menjual buku saja', untuk: PENAGIH, langkah: ['Klik Lainnya, lalu Jual buku. Ketik nama siswa, lalu pilih siswanya. Program, level, dan bukunya langsung tampil.', 'Centang buku yang dibeli dan isi jumlahnya. Untuk buku di luar level siswa, pakai Buku lain.', 'Pilih cara bayar, lalu klik Simpan dan catat lunas. Tagihan, pembayaran, dan kwitansi dibuat sekaligus, dan stok berkurang.', 'Bila belum dibayar, hapus centang Sudah dibayar lunas sekarang, lalu klik Buat tagihan.'] },
      { judul: 'Membuat satu tagihan', untuk: PENAGIH, langkah: ['Klik Buat tagihan, lalu cari dan pilih siswanya.', 'Pilih jenis tagihan dan lengkapi isiannya. Untuk biaya selain kursus, buku, dan ujian, pilih Lain-lain lalu isi keterangan dan nominalnya.', 'Bila uangnya sudah diterima, pilih cara bayar lalu klik Simpan dan catat lunas. Bila belum, klik Buat tagihan. Pembayaran biaya kursus dicatat dari rincian tagihannya.'] },
      { judul: 'Membuat tagihan bulanan sekaligus', untuk: PENAGIH, langkah: ['Klik Lainnya, lalu Buat tagihan bulanan, dan pilih bulannya.', 'Siswa yang sudah ditagih, masih tercakup paket, sedang cuti, baru mendaftar setelah bulan itu, atau masih di Placement Test dilewati otomatis.'] },
      { judul: 'Memberi diskon atau membatalkan', untuk: KERINGANAN, langkah: ['Buka rincian tagihan.', 'Klik Diskon / beasiswa lalu isi nominal dan alasannya, atau klik Batalkan tagihan lalu isi alasannya.', 'Alasan diskon hanya terlihat oleh staf. Siswa hanya melihat besar potongannya.', 'Tagihan paket tidak bisa diberi diskon, karena harga paket sudah termasuk diskon.', 'Tagihan yang sudah ada pembayarannya tidak bisa dibatalkan.'] },
      { judul: 'Membuat pengingat tagihan', untuk: bisa('blast_tagihan', 'create'), langkah: ['Buka tab Pengingat tagihan, lalu klik Buat pengingat.', 'Isi judul dan isi pesan. {total_tagihan} dan {rincian} terisi otomatis untuk setiap siswa.', 'Pilih target. Centang pilihan lewat jatuh tempo bila hanya untuk yang terlambat.', 'Klik Ajukan untuk disetujui.'] },
      { judul: 'Menyetujui pengingat tagihan', untuk: memutuskan('blast_tagihan'), langkah: ['Buka menu Persetujuan, lalu tab Pengingat tagihan.', 'Klik ikon mata (Lihat), lalu klik Setujui & kirim, atau klik Tolak dan isi alasannya. Untuk semuanya sekaligus, klik Setujui semua.', 'Pengingat langsung terkirim ke siswa dan tidak bisa ditarik kembali.'] },
      { judul: 'Menyaring daftar', langkah: ['Pilih status atau jenis tagihan di atas daftar.'] },
      { judul: 'Mengunduh daftar', untuk: bisa('unduh_tagihan', 'read'), langkah: ['Saring dulu bila perlu, lalu klik Lainnya dan Unduh CSV. Buka berkasnya dengan Excel.', 'Setiap unduhan tercatat di Riwayat perubahan.'] },
    ],
    catatan: [{ teks: 'Bulan tagihan dan jatuh tempo tidak bisa sebelum siswa mendaftar. Tagihan yang dibuat setelah jatuh tempo normalnya lewat diberi waktu 7 hari.' }, { teks: 'Nama penerima uang tercatat di setiap pembayaran dan tampil di rincian tagihan.', untuk: PENAGIH }, { teks: 'Penerima uang utama adalah Front Office. Anda bisa mencatat dan memeriksa pembayaran siswa di program Anda saat Front Office tidak ada.', untuk: ['KoorProgram'] }, { teks: 'Pengingat tagihan buatan sendiri di program Anda boleh Anda setujui sendiri.', untuk: ['KoorProgram'] }],
  },
  '/pengeluaran': {
    ringkas: 'Uang yang keluar dari ECC. Ajukan dulu, tunggu disetujui, baru dibayarkan. Yang belum selesai tampil di atas.',
    bagian: [
      { judul: 'Mengajukan pengeluaran', untuk: bisa('pengeluaran', 'create'), langkah: ['Klik Ajukan pengeluaran, lalu isi untuk apa dan jumlahnya.', 'Pilih jenisnya dan asal uangnya: kas loket, kas kantor, atau rekening bank.', 'Lampirkan foto nota atau tagihannya bila sudah ada, lalu klik Ajukan. Nota boleh menyusul.', 'Pengajuan yang salah tidak bisa diubah. Buka rinciannya, klik Batalkan, lalu klik Ajukan lagi.'] },
      { judul: 'Menyetujui pengeluaran', untuk: memutuskan('pengeluaran'), langkah: ['Buka menu Persetujuan, lalu tab Pengeluaran. Klik Periksa untuk melihat rincian dan notanya.', 'Klik Setujui lalu konfirmasi, atau klik Tolak dan isi alasannya. Untuk semuanya sekaligus, klik Setujui semua.', 'Pengeluaran besar hanya disetujui Principal, Admin, atau SA. Batas rupiahnya diatur di menu Pengaturan.', 'Yang sudah disetujui tetapi tidak jadi dibayar bisa dibatalkan dari rinciannya, dengan alasan.'] },
      { judul: 'Mencatat uang yang dibayarkan', untuk: bisa('bayar_pengeluaran', 'create'), langkah: ['Buka rincian pengeluaran yang berstatus Belum dibayar, lalu klik Catat pembayaran.', 'Isi jumlah yang benar-benar dibayar. Boleh lebih kecil, tetapi tidak boleh lebih besar dari yang disetujui.', 'Lampirkan notanya, lalu klik Simpan pembayaran.', 'Bila ternyata salah catat, klik Koreksi di samping pembayarannya.'] },
      { judul: 'Melihat total sebulan', untuk: bisa('dashboard_keuangan', 'read'), langkah: ['Pilih bulannya di bagian atas. Klik Rincian per jenis untuk melihat pembagiannya.', 'Perbandingan dengan uang yang diterima ada di Beranda, tab Keuangan.'] },
    ],
    catatan: [{ teks: 'Anda melihat pengeluaran yang Anda ajukan, dan yang menunggu dibayar dari kas loket.', untuk: ['FrontOffice'] }, { teks: 'Anda melihat pengeluaran yang Anda ajukan.', untuk: ['Staff'] }, { teks: 'Anda mengajukan dan melihat pengeluaran untuk program Anda saja.', untuk: ['KoorProgram'] }, { teks: 'Pembelian buku diajukan di menu Buku, tab Pembelian, lalu muncul di sini untuk disetujui dan dibayar. Stoknya bertambah saat bukunya dicatat datang.' }, { teks: 'Gaji dan THR masuk ke sini sendiri setelah disetujui di Payroll, sebagai satu jumlah tanpa nama. Tidak perlu diajukan lagi.', untuk: bisa('dashboard_keuangan', 'read') }],
  },
  '/payroll': {
    ringkas: 'Gaji dan THR semua pegawai: datanya, hitungannya, dan persetujuannya. Hanya HR & Keuangan, Principal, dan SA yang bisa membukanya.',
    bagian: [
      { judul: 'Menyiapkan data gaji', untuk: bisa('payroll', 'update'), langkah: ['Buka tab Data gaji, klik Tambah data gaji, lalu pilih orangnya.', 'Isi tanggal mulai bekerja dan rekeningnya. NIK dan NPWP dipakai untuk pajak dan BPJS.', 'Setelah tersimpan, isi tarifnya: gaji pokok, honor mengajar per jam, atau keduanya. Honor boleh berbeda per program.', 'Untuk guru yang gaji pokoknya sudah mencakup sejumlah jam, isi juga Jam mengajar yang sudah termasuk gaji pokok.'] },
      { judul: 'Menaikkan gaji atau honor', untuk: bisa('payroll', 'update'), langkah: ['Buka datanya di tab Data gaji, lalu isi tarif baru dengan bulan mulainya.', 'Bulan sebelumnya tetap memakai tarif lama.', 'Bulan yang gajinya sudah diajukan tidak bisa diganti tarifnya. Selisihnya ditambahkan sebagai Koreksi bulan lalu.'] },
      { judul: 'Mengisi insentif ujian dan iuran BPJS', untuk: bisa('payroll', 'update'), langkah: ['Buka tab Pengaturan.', 'Isi insentif pembuat soal per naskah, penguji per siswa, dan pengawas per ujian.', 'Cocokkan persen iuran BPJS dengan tagihan BPJS, lalu klik Simpan pengaturan.'] },
      { judul: 'Menyiapkan gaji sebulan', untuk: bisa('payroll', 'update'), langkah: ['Di tab Bulanan, klik Siapkan sekarang. Portal menghitung gaji pokok, honor, insentif, cicilan, dan BPJS.', 'Baca kotak Periksa dulu, misalnya pertemuan yang belum ada absensinya. Minta gurunya mengisi, lalu klik Hitung ulang.', 'Klik ikon pensil di samping nama untuk menambah bonus, tunjangan, pajak, atau potongan. Keterangannya wajib dan dibaca pegawainya.', 'Setelah bulannya berakhir, klik Ajukan ke Principal.'] },
      { judul: 'Mencatat kasbon', untuk: bisa('payroll', 'update'), langkah: ['Buka data orangnya di tab Data gaji, lalu klik Catat kasbon.', 'Isi jumlah, cicilan per bulan, dan bulan mulai dipotong. Pegawainya harus sudah menyetujui secara tertulis.', 'Cicilan dipotong sendiri setiap bulan, dan sisanya tampil di slip. Klik Ubah cicilan untuk mengubah atau menundanya.'] },
      { judul: 'Membuka kunci slip', untuk: bisa('payroll', 'update'), langkah: ['Slip terkunci untuk akun baru, dan setiap kali passwordnya diatur lewat orang lain.', 'Pastikan langsung bahwa orangnya sendiri yang memegang akunnya dan sudah membuat password sendiri.', 'Buka datanya di tab Data gaji, lalu klik Buka slip.'] },
      { judul: 'Membayar gaji', untuk: bisa('payroll', 'update'), langkah: ['Setelah payroll disetujui, klik Catat pembayaran di halaman bulan itu.', 'Transfer ke masing-masing pegawai, lalu catat jumlah totalnya di Pengeluaran. Gaji dibayar paling lambat tanggal 5.', 'Tanggal bayarnya langsung tampil di slip.'] },
      { judul: 'Menyiapkan THR', untuk: bisa('payroll', 'update'), langkah: ['Buka tab THR, klik Siapkan THR, lalu pilih hari raya dan tanggalnya. Portal menampilkan batas bayarnya, yaitu 7 hari sebelumnya.', 'Portal menghitung THR setiap orang: satu bulan upah untuk yang sudah bekerja 12 bulan, dan sebanding dengan lama bekerjanya untuk yang belum. Yang belum sebulan bekerja tidak ikut.', 'Upah sebulan adalah gaji pokok ditambah tunjangan tetap. Untuk guru yang hanya dibayar honor, dipakai rata-rata honor dan insentif dari paling banyak 12 payroll terakhir.', 'Baca kotak Periksa dulu. Bila upah seorang guru belum lengkap di portal, klik ikon pensil di samping namanya, isi Upah sebulan yang dipakai, lalu tulis alasannya.', 'Klik Ajukan ke Principal. Setelah disetujui, klik Catat pembayaran seperti gaji biasa.'] },
      { judul: 'THR untuk hari raya yang berbeda', untuk: bisa('payroll', 'update'), langkah: ['Semua orang ikut THR yang sedang disiapkan. Bila ada yang menerima THR di hari rayanya sendiri, buka datanya lalu pilih Tidak ikut dan tulis alasannya.', 'Saat hari rayanya mendekat, siapkan THR baru untuk hari raya itu. Yang sudah menerima THR tahun itu otomatis tidak ikut lagi.'] },
      { judul: 'Menyetujui payroll dan THR', untuk: memutuskan('payroll'), langkah: ['Buka menu Persetujuan, lalu tab Payroll.', 'Periksa totalnya, lalu klik ikon mata di samping nama untuk melihat rinciannya. Di THR, periksa juga yang tidak ikut dan alasannya. Yang bertanda "ada yang perlu dilihat" misalnya petugas ujian yang menunjuk dirinya sendiri.', 'Klik Setujui, atau klik Kembalikan dan tulis yang perlu diperbaiki.', 'Gaji Principal hanya disetujui SA. Slip terbit setelah semuanya disetujui.'] },
    ],
    catatan: [{ teks: 'Slip yang sudah terbit tidak bisa diubah. Kesalahan diperbaiki dengan Koreksi bulan lalu di bulan berikutnya.' }, { teks: 'Absensi yang baru diisi setelah gajinya disetujui dibayar bulan berikutnya, dengan tulisan susulan.' }, { teks: 'Total potongan paling banyak 50% dari gaji bulan itu.' }, { teks: 'Membuka gaji orang lain tercatat di Riwayat perubahan. Catatannya tanpa nominal dan hanya terlihat oleh Principal dan SA.' }, { teks: 'Pajak belum dihitung otomatis, juga untuk THR. Isi sendiri sebagai potongan.', untuk: bisa('payroll', 'update') }, { teks: 'Potongan kasbon dan BPJS tidak diambil dari THR.', untuk: bisa('payroll', 'update') }],
  },
  '/slip-gaji': {
    ringkas: 'Slip gaji dan slip THR Anda sendiri. Orang lain tidak bisa membukanya dari sini, dan Anda tidak bisa membuka milik orang lain.',
    bagian: [
      { judul: 'Membaca slip', langkah: ['Pilih bulannya, atau THR-nya. Yang tampil pertama adalah yang terakhir.', 'Penghasilan dikurangi potongan adalah uang yang Anda terima. Cara menghitungnya tertulis di bawah setiap baris.', 'Untuk guru, klik Rincian pertemuan untuk melihat setiap kelas yang dibayar.'] },
      { judul: 'Mencetak slip', langkah: ['Buka slipnya, lalu klik Cetak / simpan PDF.'] },
      { judul: 'Bila slip terkunci', langkah: ['Temui HR & Keuangan secara langsung supaya mereka tahu akun ini memang milik Anda.', 'Setelah dibuka, semua slip Anda langsung tampil.', 'Bila lupa password, slip terkunci lagi setelah password diatur lewat tautan reset. Mengganti password sendiri dari Profil tidak menguncinya.'] },
      { judul: 'Honor kelas privat', untuk: ['Guru'], langkah: ['Pertemuan privat yang tidak dihadiri siswa tidak dihitung, karena dijadwal ulang. Honornya dihitung saat pertemuan penggantinya berjalan.'] },
      { judul: 'Bila ada pertemuan yang belum dibayar', untuk: ['Guru'], langkah: ['Lihat daftar pertemuan yang belum ada absensinya di halaman ini, lalu klik untuk mengisinya.', 'Bila gajinya sudah disetujui, honornya masuk bulan berikutnya sebagai susulan.'] },
    ],
    catatan: [{ teks: 'Slip yang sudah terbit tidak berubah. Bila ada yang salah, beri tahu HR & Keuangan supaya dikoreksi bulan berikutnya.' }],
  },
  '/tutup-buku': {
    ringkas: 'Mencocokkan uang di loket dengan catatan portal di akhir hari.',
    bagian: [
      { judul: 'Menutup buku di akhir hari', untuk: bisa('tutup_buku', 'create'), langkah: ['Selesaikan dulu yang tertulis di kotak biru, misalnya pendaftaran tunai yang belum disetujui.', 'Hitung semua uang tunai di laci, lalu isi Uang tunai di loket sekarang. Angka menurut portal sengaja tidak tampil sebelum Anda selesai menghitung.', 'Isi uang yang disetor ke kas kantor atau bank. Sisanya menjadi uang awal hari berikutnya.', 'Bila ada uang yang memang belum tercatat, centang pilihannya lalu tulis uang apa itu.', 'Klik Tutup buku, lalu konfirmasi. Hasilnya langsung tampil.'] },
      { judul: 'Menjelaskan selisih', untuk: bisa('tutup_buku', 'create'), langkah: ['Bila uangnya lebih atau kurang, buka rinciannya dan klik Jelaskan selisihnya.', 'Bila penyebabnya pembayaran yang salah dicatat, ajukan koreksi dari rincian tagihannya.'] },
      { judul: 'Menutup hari yang terlewat', untuk: bisa('tutup_buku', 'create'), langkah: ['Hari yang belum ditutup ikut dihitung sekaligus pada tutup buku berikutnya.', 'Untuk menutup hari kemarin saja, ubah Tutup sampai tanggal sebelum mengisi uangnya.'] },
      { judul: 'Memeriksa selisih', untuk: memutuskan('selisih_kas'), langkah: ['Buka menu Persetujuan, lalu tab Selisih kas. Klik Periksa untuk melihat hitungan dan penjelasannya.', 'Klik Tandai sudah diperiksa, lalu tulis hasilnya, misalnya kekurangan sudah diganti.'] },
      { judul: 'Membuka lagi hari yang salah hitung', untuk: memutuskan('selisih_kas'), langkah: ['Buka rincian tutup buku yang paling akhir, lalu klik Buka lagi dan isi alasannya.', 'Hari itu harus dihitung dan ditutup ulang. Hari yang lebih lama tidak bisa dibuka; betulkan lewat koreksi pembayaran.'] },
    ],
    catatan: [{ teks: 'Uang yang dicatat setelah buku ditutup masuk hari berikutnya. Tanggal bayarnya di kwitansi tidak berubah.' }, { teks: 'QRIS dan transfer hanya ditampilkan untuk dicocokkan dengan mutasi rekening, tidak ikut menghitung selisih.' }, { teks: 'Rincian uang hanya tampil pada hari Anda menutup buku. Setelah itu yang terlihat tinggal selisih dan statusnya.', untuk: ['FrontOffice'] }],
  },
  '/tarif': {
    ringkas: 'Harga biaya kursus untuk setiap program dan level.',
    bagian: [
      { judul: 'Mengatur tarif', untuk: PENUH, langkah: ['Pilih program. Kosongkan level bila harganya sama untuk semua level.', 'Isi harga per bulan untuk 1 bulan, 2-3 bulan, dan lebih dari 3 bulan. Total paket dihitung sendiri: harga per bulan dikali jumlah bulannya. Ujian / try out dipakai sebagai biaya awal saat ujian baru dibuat.', 'Klik Simpan tarif. Untuk mengubah harga yang sudah ada, klik Ubah di tabel. Kosongkan harganya bila pilihan itu tidak ada.'] },
      { judul: 'Mengusulkan tarif baru', untuk: ['KoorProgram'], langkah: ['Di Usulkan tarif, pilih program dan levelnya, lalu ubah harga per bulannya.', 'Klik Kirim usulan. Tarif lama tetap berlaku sampai usulannya disetujui.', 'Pantau statusnya di Usulan tarif. Selama masih menunggu, Anda bisa klik Batalkan usulan.'] },
      { judul: 'Memutuskan usulan tarif', untuk: memutuskan('tarif'), langkah: ['Buka menu Persetujuan, lalu tab Usulan tarif. Bandingkan harga lama dan harga barunya.', 'Klik Setujui lalu konfirmasi, atau klik Tolak dan isi alasannya. Untuk semuanya sekaligus, klik Setujui semua.', 'Tarif baru berlaku untuk tagihan berikutnya, bukan tagihan yang sudah dibuat.'] },
      { judul: 'Melihat tarif', langkah: ['Bila ada tarif khusus level, tarif itu yang dipakai. Bila tidak ada, dipakai tarif umum programnya.'] },
    ],
    catatan: [{ teks: 'Paket 2 dan 3 bulan muncul di formulir pendaftaran bila harga 2-3 bulan diisi; paket 4 sampai 6 bulan bila harga lebih dari 3 bulan diisi.', untuk: bisa('tarif', 'create') }, { teks: 'Privat, 8 pertemuan adalah harga untuk 8 pertemuan sekaligus, per siswa. Bila dikosongkan, kelas privat tidak bisa dipilih.', untuk: bisa('tarif', 'create') }],
  },
  '/pesan': {
    ringkas: 'Pengumuman ke kotak masuk siswa di web.',
    bagian: [
      { judul: 'Membuat pesan', untuk: bisa('pesan', 'create'), langkah: ['Klik Buat pesan, lalu isi judul dan isi pesan.', 'Pilih target: semua siswa, per program, per level, atau siswa tertentu.', 'Klik Lihat jumlah penerima atau Periksa penerima untuk memeriksa, lalu klik Ajukan untuk disetujui.', 'Koordinator dan guru hanya bisa mengirim ke siswa yang dipegangnya.'] },
      { judul: 'Menyetujui pesan', untuk: memutuskan('pesan'), langkah: ['Buka menu Persetujuan, lalu tab Pesan. Klik ikon mata (Lihat) pada pesan yang menunggu.', 'Klik Setujui & kirim lalu konfirmasi, atau klik Tolak dan isi alasannya.'] },
      { judul: 'Menyetujui semua pesan sekaligus', untuk: memutuskan('pesan'), langkah: ['Buka menu Persetujuan, lalu tab Pesan. Klik Setujui semua di atas daftar, lalu periksa judulnya di popup. Untuk membaca isinya dulu, tutup popup lalu klik ikon mata (Lihat).', 'Klik tombol Setujui di popup. Semuanya langsung terkirim ke siswa dan tidak bisa ditarik kembali.'] },
    ],
    catatan: [{ teks: 'Tulis {nama} di isi pesan untuk menyebut nama setiap siswa secara otomatis.' }, { teks: 'Pesan hanya masuk ke akun siswa di web, belum lewat WhatsApp atau email.' }],
  },
  '/registrasi': {
    ringkas: 'Pendaftaran siswa baru, dari web maupun yang dibuat staf. Isian formulirnya sama.',
    bagian: [
      { judul: 'Mendaftarkan siswa dari kantor', untuk: bisa('registrasi', 'create'), langkah: ['Klik Pendaftaran baru. Formulirnya tiga langkah, sama dengan di web: Data diri, Program, lalu Akun dan pembayaran. Klik Lanjut untuk pindah langkah, atau Kembali untuk memperbaiki.', 'Isi data siswa. Umur siswa harus 2 sampai 60 tahun. Data wali wajib untuk siswa di bawah 18 tahun.', 'Pilih program dan levelnya. Placement Test hanya ada di Bahasa Inggris, untuk siswa yang belum tahu levelnya.', 'Pilih bulanan atau paket.', 'Centang buku yang dibeli. Buku yang tidak dicentang tidak ditagihkan.', 'Pilih cara bayar (wajib): tunai, QRIS, atau transfer. Unggah bukti QRIS atau transfer bila ada.', 'Data tambahan boleh dikosongkan. Bila diisi, pilih Kelas di sekolah dulu, lalu ketik sebagian nama atau nomor di kolom Sekolah, misalnya 53, dan pilih dari daftar. Bila tidak ada, ketik nama lengkapnya lalu pilih Sekolah lain. Untuk yang tidak bersekolah, pilih Sudah tidak sekolah.', 'Bacakan teks Persetujuan data kepada siswa atau walinya, lalu centang Sudah disetujui secara lisan. Tanpa centang ini pendaftaran tidak bisa dikirim.', 'Tanyakan terpisah soal info promo. Boleh ditolak. Lalu klik Kirim pendaftaran.'] },
      { judul: 'Menyetujui pendaftaran', untuk: memutuskan('registrasi_siswa'), langkah: ['Buka menu Persetujuan, lalu tab Pendaftaran. Menu Registrasi menampilkan daftar yang sama.', 'Klik baris pendaftar, lalu periksa data dan pembayarannya.', 'Bukti bayar tidak wajib. Bila tidak ada, pastikan uangnya sudah diterima, atau centang Bebaskan biaya registrasi (hanya Koordinator Program, Admin, dan SA).', 'Klik Lanjut: pilih jadwal, lalu pilih jadwalnya atau centang Tentukan nanti.', 'Klik Lanjut: periksa biaya, lalu periksa bukunya: beli, tidak beli, atau gratis. Gratis perlu alasan dan hanya bisa dipilih Koordinator Program, Admin, dan SA.', 'Isi jumlah uang yang diterima dan cara bayarnya, lalu klik Setujui dan buat tagihan. Akun siswa langsung aktif.'] },
      { judul: 'Meminta revisi atau menolak', untuk: memutuskan('registrasi_siswa'), langkah: ['Di langkah pertama, klik Minta revisi bila pembayarannya perlu diperbaiki, atau Tolak bila pendaftaran tidak diterima.', 'Isi alasannya. Pendaftar membacanya di halaman Cek status.', 'Data pribadi dan bukti bayar pendaftar yang ditolak atau dibatalkan dihapus otomatis setelah 90 hari. Kode, program, dan statusnya tetap ada.'] },
      { judul: 'Mencocokkan uang pendaftaran', untuk: ['HRKeuangan'], langkah: ['Cari dengan nama atau kode, lalu klik barisnya.', 'Anda melihat program, biaya, cara bayar, dan bukti bayarnya.'] },
      { judul: 'Melengkapi bukti bayar', untuk: kecuali(bisa('registrasi', 'update'), ...LIHAT_UANG), langkah: ['Kolom Pembayaran menunjukkan Sudah ada bukti atau Belum ada bukti.', 'Bila belum ada, klik barisnya lalu unggah buktinya. Isi bukti dan biayanya diperiksa Front Office.'] },
    ],
    catatan: [{ teks: 'Bila uang yang diterima kurang, sisanya menjadi tagihan. Bila lebih, pendaftaran tidak bisa disetujui sampai jumlahnya sesuai.', untuk: memutuskan('registrasi_siswa') }, { teks: 'Pendaftaran yang Anda buat sendiri harus disetujui orang lain.', untuk: ['Staff', 'FrontOffice'] }, { teks: 'Anda melihat dan memutuskan pendaftaran untuk program Anda saja.', untuk: ['KoorProgram'] }],
  },
  '/approval': {
    ringkas: 'Semua yang menunggu keputusan Anda di satu tempat, satu tab per jenis.',
    bagian: [
      { judul: 'Memilih yang diputuskan', langkah: ['Halaman terbuka di jenis pertama yang ada isinya. Angka di tab menunjukkan jumlah yang menunggu Anda.', 'Klik tab lain untuk jenis lainnya. Tab yang tampil hanya yang sesuai peran Anda.'] },
      { judul: 'Memutuskan pengajuan data master', untuk: memutuskan('buku'), langkah: ['Buka tab Data master dan baca perubahannya. Nilai lama dicoret, nilai baru di sebelahnya.', 'Untuk buku yang belum ada harganya, isi harga jual dan harga beli lebih dulu. Harga hanya bisa diisi Koordinator Program, Admin, dan SA.', 'Klik Setujui lalu konfirmasi, atau klik Minta revisi atau Tolak dan isi alasannya.', 'Pilih Riwayat di samping kolom Cari untuk melihat yang sudah diputuskan.'] },
      { judul: 'Memutuskan ubah data siswa', untuk: memutuskan('ubah_data_siswa'), langkah: ['Buka tab Ubah data siswa, lalu bandingkan kolom Sekarang dan Diajukan.', 'Klik Setujui lalu konfirmasi untuk menerapkan perubahan, atau klik Tolak dan isi alasannya.'] },
      { judul: 'Menyetujui semua sekaligus', untuk: SETUJU_MASSAL, langkah: ['Buka tabnya, lalu klik Setujui semua. Di Data master, Anda bisa memilih jenis datanya dulu.', 'Periksa daftar di popup, lalu klik tombol Setujui.', 'Yang tidak bisa disetujui, misalnya jadwal bentrok, tetap menunggu dan alasannya ditampilkan.'] },
      { judul: 'Memantau pengajuan sendiri', untuk: mengajukan('buku'), langkah: ['Di tab Data master, pilih Pengajuan saya untuk melihat statusnya.', 'Klik Batalkan bila pengajuan tidak jadi.'] },
    ],
    catatan: [{ teks: 'Pendaftaran siswa dan pembayaran dari siswa disetujui satu per satu, karena uangnya harus dicocokkan dulu. Caranya ada di panduan Registrasi dan Tagihan.', untuk: memutuskan('registrasi_siswa') }, { teks: 'Selisih kas juga diperiksa satu per satu, karena hasil pemeriksaannya harus ditulis.', untuk: memutuskan('selisih_kas') }, { teks: 'Pengajuan yang Anda buat sendiri boleh Anda setujui, dan ikut disetujui saat Anda memakai Setujui semua.', untuk: PENUH }, { teks: 'Buatan sendiri yang boleh Anda setujui hanya jadwal, stock opname, dan pengingat tagihan di program Anda. Lainnya menunggu Principal, Admin, atau SA.', untuk: ['KoorProgram'] }],
  },
  '/access': {
    ringkas: 'Akun yang bisa masuk ke portal dan web, beserta perannya.',
    bagian: [
      { judul: 'Membuat akun', langkah: ['Klik Tambah akun, isi nama, email, dan password awal, lalu pilih peran dan klik Simpan akun. Password minimal 12 karakter.', 'Beri tahu password awal itu kepada orangnya. Ia diminta menggantinya saat pertama masuk.', 'Untuk guru, pakai menu Guru supaya data dan akunnya dibuat sekaligus.'] },
      { judul: 'Membuat akun koordinator', langkah: ['Pilih peran Koordinator Program, lalu centang program yang dipegangnya. Boleh lebih dari satu.', 'Untuk Koordinator Level, centang level yang dipegangnya.', 'Orang itu hanya bisa membuka data di program atau level yang dicentang. Ubah kapan saja lewat Ubah peran.'] },
      { judul: 'Mengubah peran', langkah: ['Klik ikon orang bergerigi (Ubah peran) di baris akunnya.', 'Centang peran yang sesuai, lalu klik Simpan peran.', 'Peran akun siswa tidak bisa diubah, jadi ikonnya tidak ada di baris siswa. Bila siswa juga bekerja sebagai guru atau staf, buat akun baru dengan email lain.', 'Portal memberi peringatan bila HR & Keuangan atau Principal digabung dengan peran lain yang tidak boleh melihat gaji orang.'] },
      { judul: 'Membantu yang lupa password', langkah: ['Klik ikon kunci (Reset password) pada permintaan yang masuk atau di baris akunnya.', 'Pastikan yang meminta memang pemilik akun, lalu kirim tautannya lewat WhatsApp.', 'Setelah membuat password baru, pemilik akun masuk lagi dengan password itu.'] },
      { judul: 'Menonaktifkan akun', langkah: ['Cari akunnya, lalu klik ikon daya merah (Nonaktifkan) dan konfirmasi. Orang itu tidak bisa masuk sampai diaktifkan kembali.'] },
    ],
    catatan: [{ teks: 'Akun SA, Principal, dan HR & Keuangan hanya bisa dibuat, diubah, direset, dinonaktifkan, atau dihapus oleh SA. Hanya SA yang bisa memberi ketiga peran itu.', untuk: ['Admin'] }],
  },
  '/pengaturan': {
    ringkas: 'Biaya pendaftaran, cara pembayaran, nomor WhatsApp, alert, dan semua batas angka.',
    bagian: [
      { judul: 'Mengubah pengaturan umum', langkah: ['Di tab Umum, isi biaya registrasi. Isi 0 bila gratis.', 'Isi info pembayaran, misalnya nomor rekening. Teks ini tampil di formulir pendaftaran, di halaman Cek status, dan saat siswa membayar tagihan.', 'Isi nomor WhatsApp admin dengan awalan 62. Tanpa nomor ini, siswa tidak melihat tombol Hubungi admin.', 'Klik Simpan.'] },
      { judul: 'Mengubah batas atau penerima alert', langkah: ['Buka tab Alert dan batas angka, lalu klik ikon pensil (Ubah) di baris alertnya.', 'Ubah angkanya, misalnya stok kurang dari 5, lalu centang peran yang perlu melihatnya.', 'Klik Simpan. Beranda dan lonceng langsung menyesuaikan.'] },
      { judul: 'Menambah alert', langkah: ['Klik Tambah alert, lalu pilih kondisi yang dipantau.', 'Isi angka batasnya dan centang perannya, lalu klik Simpan.', 'Kondisi yang sama boleh dipakai lebih dari sekali, misalnya batas stok yang berbeda untuk peran yang berbeda.'] },
      { judul: 'Menonaktifkan atau menghapus alert', langkah: ['Klik ikon daya (Nonaktifkan) bila hanya ingin berhenti sementara. Klik lagi untuk mengaktifkannya.', 'Klik ikon tempat sampah (Hapus) bila tidak dipakai lagi.'] },
      { judul: 'Mengatur batas angka di halaman lain', langkah: ['Di tab Alert dan batas angka, gulir ke Batas angka di halaman lain.', 'Ubah angka di dalam kalimatnya, misalnya kehadiran di bawah 80 persen. Batas ini dipakai di laporan absensi harian, Tindak lanjut siswa, dan Laporan Principal.', 'Batas rupiah di bagian Pengeluaran menentukan mulai berapa sebuah pengeluaran harus disetujui Principal, Admin, atau SA.', 'Klik Simpan batas angka.'] },
    ],
    catatan: [{ teks: 'Biaya registrasi baru hanya berlaku untuk pendaftar berikutnya.' }, { teks: 'Koordinator dan guru hanya mendapat alert dari program, level, atau kelasnya sendiri.' }, { teks: 'Alert buku untuk ujian menghitung buku level berikutnya menurut angka urutan di menu Level.' }],
  },
  '/audit': {
    ringkas: 'Catatan siapa melakukan apa dan kapan.',
    bagian: [{ judul: 'Menelusuri perubahan', langkah: ['Setiap baris menyebut siapa melakukan apa, misalnya “Admin mengubah data siswa Budi”.', 'Cari dengan nama pelakunya atau kegiatannya, misalnya menyetujui atau mengubah data siswa.', 'Catatan terbaru ada di paling atas dan tidak bisa diubah.'] }],
  },
};
