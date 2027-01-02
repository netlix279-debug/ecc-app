# Checklist UAT (uji penerimaan pengguna)

Jalankan sekali di lokal (data dummy) dan sekali di server hasil deploy (database terpisah dari data nyata bila memungkinkan).
Uji otomatis alur utama: `npm run smoke` (lihat DEPLOY.md bagian 4). Daftar di bawah untuk pengecekan manual oleh orang.

## Web publik (HP dan desktop)
- [ ] Header: Home, Daftar, Cek status, Bantuan, dan Masuk untuk pengunjung; hanya Home untuk siswa yang sudah masuk, menuju beranda akunnya. Kartu program tanpa teks harga dan jadwal.
- [ ] Tidak ada centang persetujuan data, di web maupun portal. Info promo, tahu ECC dari mana, dan tujuan kursus boleh kosong.
- [ ] Kelas 8 hanya menampilkan SMP dan MTs; ketik "53" menemukan SMPN 53 Jakarta; sekolah yang tidak ada bisa dikirim lewat Sekolah lain, lalu dirapikan staf di menu Sekolah.
- [ ] Daftar dewasa: HP wajib; password minimal 8 karakter.
- [ ] Daftar anak (< 18 tahun): data wali muncul dan wajib; sekolah muncul.
- [ ] Isian data pendaftar di portal (Pendaftaran baru) sama dengan web publik; cara bayar wajib dipilih di keduanya.
- [ ] Placement Test hanya muncul di Bahasa Inggris.
- [ ] Pilih level "Placement Test"; tambah program kedua; program tidak bisa dipilih dua kali.
- [ ] Daftar dengan cara bayar tunai, QRIS, dan transfer; tanpa bukti tetap terkirim dan bisa disetujui setelah jumlah diterima diisi.
- [ ] Unggah foto bukti bayar besar (3-8 MB) dan tangkapan layar HP: otomatis dikecilkan, terkirim, dan tulisannya tetap terbaca.
- [ ] Kode pendaftaran bisa disalin; "Cek status" terisi otomatis; tampil tahapan.
- [ ] Refresh di `/status` dan `/akun/tagihan` tidak 404.
- [ ] Setelah siswa masuk: menu Daftar, Cek status, dan Masuk tidak tampil; `/daftar` dan `/status` kembali ke area siswa.
- [ ] Login siswa belum disetujui ditolak; sesudah disetujui bisa masuk; menu bawah (Tagihan, Raport, Ujian, Pesan, Data saya) berfungsi.

## Portal per peran
| Peran | Harus bisa | Tidak boleh |
|---|---|---|
| SA | Semua, termasuk Laporan Principal, Akun pengguna dan Riwayat perubahan | - |
| Admin | Semua modul seperti SA, termasuk menyetujui buatannya sendiri dan Akun pengguna | Mengubah, mereset, atau menghapus akun SA; memberi peran SA |
| Koordinator Program | Jadwal, guru pengganti, buku, ujian, raport, tagihan, dan persetujuan di programnya; mencatat pembayaran sebagai cadangan; mengusulkan tarif | Data program lain; menyetujui guru, level, buku baru, atau tarif buatannya sendiri |
| Koordinator Level | Melihat siswa, nilai, absensi, dan raport levelnya; catatan raport; pesan ke siswanya | Data level lain, tagihan, mengisi absensi |
| Front Office | Pendaftaran (input langsung jadi, menyetujui yang dari web), tagihan, pembayaran, penjualan buku, pengingat tagihan | Diskon selain saat pendaftaran, pembebasan biaya, pembatalan tagihan, nilai, raport |
| HR & Keuangan | Dashboard keuangan, melihat tagihan dan pembayaran, memutuskan cuti pegawai | Mencatat pembayaran, data siswa, nilai |
| Staff | Data master dan data siswa, absensi, buat pendaftaran, cadangan jadwal dan guru pengganti | Harga buku, tarif, tagihan, dashboard keuangan, menyetujui apa pun |
| Guru | Absensi, nilai, catatan raport untuk kelasnya | Siswa, nilai, raport, dan hasil ujian kelas lain, termasuk kelas guru lain di level yang sama; blast tagihan |
| Principal | Laporan Principal, lihat semuanya, setujui tarif, data master, pesan, dan cuti pegawai | Mengubah data langsung |
| Siswa | Melihat tagihan, raport, ujian, pesan sendiri; ajukan ubah data | Portal, data siswa lain, pendaftaran orang lain |

- [ ] Masuk dengan akun contoh tiap peran (`docs/DEPLOY.md` 3b): menu, beranda, dan user manualnya sesuai perannya.
- [ ] Koordinator Bahasa Inggris: siswa, buku, jadwal, tagihan, dan nilai Bimbel atau Coding tidak muncul di daftar maupun pencarian. Siswa yang ikut dua program muncul, tanpa tagihan program lain.
- [ ] Menu ujian: bernama Ujian bagi pemegang Bahasa Inggris, Try Out bagi Bimbel, Ujian & Try Out bagi yang memegang semua, dan tidak ada bagi yang hanya Coding. Berlaku juga di akun siswa.
- [ ] Ujian dengan jam dan ruang tampil di kalender guru kelasnya dan siswa levelnya. Ruang yang sudah dipakai pada jam itu ditolak.
- [ ] Daftarkan peserta ujian berbiaya dengan diskon dan dengan gratis (alasan wajib): tagihan siswa menyesuaikan, alasannya tidak terlihat siswa.
- [ ] Koordinator Program mengusulkan tarif; tarif lama tetap berlaku sampai Principal menyetujui.
- [ ] Staff menambah buku tanpa harga; penyetuju tidak bisa menyetujui sebelum harganya diisi.
- [ ] Laporan Principal: ganti bulan, cetak, dan unduh CSV. Admin juga melihat tabnya. Unduhannya tercatat di Riwayat perubahan.
- [ ] Unduh CSV siswa hanya ada untuk SA dan Admin; unduh tagihan tidak ada untuk Front Office. Absensi tidak punya unduhan.
- [ ] Pendaftaran baru di portal: layar penuh, langsung menjadi siswa aktif tanpa persetujuan, lengkap dengan jadwal, tagihan, dan pembayarannya. Front Office bisa memberi diskon biaya kursus dengan alasan, dan menggratiskan buku dengan alasan, tetapi tidak melihat pembebasan; Staff tidak mengisi uang dan tagihannya terbuka.
- [ ] Urutan Pendaftaran baru: Data siswa, Data wali, Akun, Program dan jadwal, Biaya dan pembayaran, Survey. Tiap buku punya pilihan Beli, Tidak beli, Gratis.
- [ ] Pendaftaran baru tanpa email: siswa mendapat <nomor induk>@ecc.id dan bisa masuk dengannya. Email yang sama dengan kakaknya diterima; adiknya masuk dengan email otomatis.
- [ ] Web: mendaftar dengan email yang sudah dipakai kakaknya diterima; setelah disetujui, Cek status menampilkan email untuk masuk.
- [ ] Tanggal lahir di HP (Android dan iPhone) terbaca jelas, tidak bertumpuk.
- [ ] Tambah program di data siswa: jadwal, biaya kursus, dan buku diisi di tempat yang sama; tagihannya langsung ada di tab Tagihan, tanpa biaya registrasi.
- [ ] Meninggalkan Pendaftaran baru yang sudah diisi: ditanya dulu.
- [ ] Tambah ujian: pilih level, lalu satu kelas. Hanya siswa dan guru kelas itu yang melihatnya; Daftarkan semua hanya memuat siswa kelas itu.
- [ ] Pengaturan, tab Alert dan batas angka (SA, Admin): ubah batas stok buku, lalu lihat Beranda dan lonceng koordinator menyesuaikan. Nonaktifkan alert: barisnya hilang. Ubah batas kelas sepi: Laporan Principal ikut berubah.
- [ ] Beranda Koordinator Program dan Koordinator Level: jumlah dan persentase belum lunas tanpa nominal, siswa tidak masuk berturut-turut, dan nilai yang turun; hanya program atau levelnya.
- [ ] Halaman Siswa di layar lebar: saringan status menempel di kanan.
- [ ] SA mengubah level/buku/guru/jadwal lalu menyetujuinya sendiri: berhasil. Admin melakukan hal sama: berhasil.
- [ ] Login sebagai Admin: Akun pengguna bisa membuat, mengubah peran, menonaktifkan, menghapus, dan mereset akun lain. Baris akun SA tidak punya tombol, dan pilihan peran SA tidak ada.
- [ ] Setujui semua di Persetujuan, tab Ubah data siswa, Cuti, Data master, Pesan, Pengingat tagihan, dan Usulan tarif: popup menampilkan daftarnya termasuk buatan sendiri, yang gagal tetap menunggu dengan alasannya. Di tab Pendaftaran dan Pembayaran siswa tombolnya tidak ada.
- [ ] Akun pengguna, Tambah akun, pilih peran Guru saja: diarahkan ke formulir Guru dengan nama dan email terisi. Setelah nama atau email guru diubah dan disetujui, akunnya ikut berubah.
- [ ] Tambah guru (dengan password awal): akun muncul di Akun pengguna sebagai "Menunggu data guru disetujui", belum bisa masuk; setelah disetujui bisa masuk.
- [ ] Angka di menu Persetujuan sama dengan jumlah di tab-tabnya; baris di Perlu dikerjakan dan kotak angka di Beranda bisa diklik.
- [ ] Front Office: tombol Pendaftaran baru, Terima pembayaran, Jual buku, Cari siswa, dan Tutup buku di Beranda langsung membuka halamannya.
- [ ] Staff mengajukan pengeluaran dengan foto nota. HR & Keuangan menyetujuinya di Persetujuan, lalu Front Office mencatat uang keluarnya. Sebelum disetujui, tombol Catat pembayaran tidak ada.
- [ ] Pengeluaran mulai Rp 1.000.000 (batas di Pengaturan, tab Alert dan batas angka) hanya bisa disetujui Principal, Admin, atau SA.
- [ ] Front Office menutup buku: uang tunai dihitung dulu, jumlah menurut portal dan selisihnya baru tampil setelah ditutup. Selisih muncul di Persetujuan untuk HR & Keuangan.
- [ ] Setelah buku ditutup, pembayaran baru masuk hari buku berikutnya, termasuk di laporan.
- [ ] Koreksi pembayaran (jumlah, cara bayar, siswa, batal, uang dikembalikan) disetujui orang lain. Sisa tagihan berubah, dan kwitansi yang batal bertanda DIBATALKAN di portal dan web siswa.
- [ ] Tolak/minta revisi tanpa alasan menampilkan "Wajib diisi" (tidak diam-diam batal).
- [ ] Detail baris terbuka sebagai panel kanan (layar penuh di HP); Esc menutup.
- [ ] Tabel di HP tampil sebagai kartu tanpa geser samping.

## Keuangan
- [ ] Tarif program/level; buat tagihan course fee; pembayaran sebagian lalu lunas; status ikut berubah.
- [ ] Ubah jatuh tempo dan nominal hanya Admin/SA dan sebelum ada pembayaran; bulan atau jatuh tempo sebelum tanggal daftar ditolak.
- [ ] Diskon pada tagihan dan pembatalan hanya Koordinator Program, Admin, dan SA; tagihan buku mengurangi stok.
- [ ] Diskon menurut status tagihan: belum dibayar bisa; dibayar sebagian paling banyak sebesar sisanya; lunas dibayar tombolnya hilang (juga Atur biaya di menu Ujian); digratiskan (Rp 0) tetap bisa diubah; setelah uang kembali disetujui bisa lagi.
- [ ] Buku, tab Stock opname: mulai untuk satu program, isi beberapa jumlah, jual satu buku selagi menunggu, lalu setujui. Stok akhir = hasil hitung dikurangi yang terjual. Selisih tanpa alasan ditolak.
- [ ] Buku, tab Pembelian (Koordinator Program): ajukan, setujui sebagai HR & Keuangan di tab Pengeluaran, catat datang sebagian sebagai Staff (tanpa harga). Stok bertambah, sisanya tetap ditunggu.
- [ ] Formulir ubah buku tidak punya isian Stok untuk buku aktif.
- [ ] Ganti level atau tetapkan level Placement Test: dialog menampilkan buku level baru; hanya buku yang dipilih Beli atau Gratis yang ditagihkan. Staff tidak melihat pilihan Gratis.
- [ ] Dashboard: akrual dan kas bulan berjalan masuk akal; piutang cocok dengan daftar tagihan.

## Pesan
- [ ] Buat pesan (Staff) -> Admin menyetujui -> muncul di kotak masuk siswa; ditandai dibaca mengurangi badge.
- [ ] Kirim Tagihan hanya ke siswa yang masih punya sisa tagihan.

## Lupa password portal
- [ ] Di halaman masuk, "Lupa password?" menerima email dan memberi jawaban yang sama untuk email terdaftar maupun tidak.
- [ ] Permintaan reset tampil bagi Admin dan SA; permintaan akun SA hanya tampil bagi SA.
- [ ] Tautan reset mengganti password satu kali; dibuka kedua kali ditolak; password lama tidak berlaku.

## Pencarian, kalender, dan user manual
- [ ] Pencarian: Guru hanya menemukan siswa dan jadwal kelasnya; siswa hanya menemukan tagihan, ujian, pesan, dan kalendernya.
- [ ] Web tanpa login: header hanya berisi Daftar, Cek status, dan Masuk, tanpa pencarian dan Kalender. Setelah siswa masuk, keduanya muncul.
- [ ] Papan mingguan: klik satu kelas yang bertemu 2x seminggu, kedua pertemuannya menyala. Filter program dan guru bekerja, dan tombol Per kelas menampilkan satu baris per kelas (portal saja).
- [ ] Staff mengatur libur di menu Kalender: siswa dan guru melihat kelas pada tanggal itu sebagai "Tidak masuk". Setelah disembunyikan, kelas kembali masuk.
- [ ] Guru, Principal, dan siswa tidak punya tombol untuk mengatur libur.
- [ ] Staff menunjuk guru pengganti dari Kalender: langsung tampil bagi siswa ("Guru pengganti"), guru asli ("Digantikan"), dan pengganti ("Menggantikan"). Minggu berikutnya kembali ke guru asli.
- [ ] Guru yang jamnya bentrok tidak bisa dipilih sebagai pengganti.
- [ ] Guru pengganti mengisi absensi tanggal itu; guru asli ditolak; riwayat mencatat pengganti.
- [ ] Pertemuan yang ditiadakan tampil "Tidak masuk" dan absensinya tidak bisa diisi.
- [ ] Ikon tanda tanya membuka panduan halaman yang sedang dibuka, dan isinya sesuai peran.

## Absensi dan nilai
- [ ] Guru membuka Absensi: kelas hari ini dan yang belum diisi tampil; satu klik membuka daftar siswa dengan semua bertanda hadir. Ubah satu siswa, simpan, dan kelasnya berubah menjadi "Absensi terisi".
- [ ] Memilih tanggal hanya menampilkan kelas pada hari itu; tanggal setelah hari ini tidak bisa dipilih; pertemuan yang ditiadakan tidak punya tombol isi.
- [ ] Absensi yang sudah diisi dibuka lagi lalu disimpan: tetap satu catatan per siswa, dan nama pengisi terakhir tampil.
- [ ] Kelas yang sudah selesai tetapi absensinya belum disimpan menambah angka di lonceng guru dan Staff; setelah disimpan angkanya berkurang tanpa memuat ulang.
- [ ] Laporan harian: siswa yang tidak masuk 2x berturut-turut atau 3x dalam 30 hari disorot; kelas yang belum diisi terhitung.
- [ ] Admin bisa mengisi absensi dan nilai baru.
- [ ] Meninggalkan absensi yang sudah diubah tanpa menyimpan memunculkan pertanyaan.
- [ ] Nilai: level baru bisa dipilih setelah program; mengganti program mengosongkan level. Nilai di atas 100 tidak bisa disimpan.

## Payroll, slip gaji, dan petugas ujian
- [ ] Admin, Front Office, Staff, koordinator, dan guru tidak punya menu Payroll. Semua punya Slip gaji, dan hanya melihat miliknya sendiri. Admin melihat gaji hanya sebagai satu jumlah di Pengeluaran.
- [ ] Guru dinonaktifkan: HR & Keuangan mendapat pengingat, dan barisnya di Data gaji bertanda "Isi tanggal berhenti" sampai tanggalnya diisi.
- [ ] HR & Keuangan mengisi data gaji dan tarif, lalu Mulai payroll pertama. Honor guru sama dengan jumlah pertemuan yang absensinya terisi dikali jam dan tarifnya; guru pengganti dibayar dengan tarifnya sendiri.
- [ ] Pertemuan tanpa absensi tampil di kotak Periksa dulu, dan di halaman Slip gaji gurunya.
- [ ] Potongan yang membuat total di atas 50% ditolak. Bonus tanpa keterangan ditolak.
- [ ] Kasbon dicicil: slip menampilkan cicilan ke berapa dan sisanya.
- [ ] Payroll bulan berjalan belum bisa diajukan. Principal mengembalikan dengan catatan, HR & Keuangan memperbaiki dan mengajukan lagi.
- [ ] Setelah Principal menyetujui, statusnya Menunggu SA bila gaji Principal ikut. Setelah SA menyetujui, total muncul di Pengeluaran sebagai Belum dibayar dan slip terbit.
- [ ] Slip pertama kali terkunci. Setelah HR & Keuangan membukanya, pegawai bisa membaca dan mencetaknya. Setelah Admin mengatur ulang password orang itu, slipnya terkunci lagi.
- [ ] SA mencentang Principal dan Guru sekaligus di Ubah peran: muncul peringatan.
- [ ] Koordinator Program menunjuk pembuat soal, penguji, dan pengawas. Orang yang mengajar pada jam itu tidak bisa dipilih sebagai pengawas. Tidak ada nominal di menu Ujian.
- [ ] Penguji dari luar kelas bisa mengisi nilai. Setelah tugas ditandai, insentifnya ada di payroll bulan itu.

## Tampilan per halaman (paket C)
- [ ] Rincian siswa memakai tab. Front Office dan Staff melihat Kehadiran tanpa nilai; guru tidak melihat Tagihan.
- [ ] Riwayat perubahan berupa kalimat dengan nama datanya, dan bisa dicari dengan kata seperti "menyetujui".
- [ ] Isian tanggal terbaca "25 Des 2026" setelah dipilih, di laptop dan HP.
- [ ] Web siswa di HP: Kalender membuka hari terdekat yang ada kelasnya; ujian yang sudah didaftar tidak muncul lagi di Yang bisa diikuti; raport satu baris per komponen.
- [ ] Pendaftaran di portal dan web: tiga langkah dengan isian yang sama; Alamat wajib di langkah pertama (minimal 5 karakter), Survey ada di langkah ketiga dan boleh kosong.
- [ ] Pendaftaran siswa di bawah 18 tahun tidak meminta No. HP siswa; pendaftar dewasa mengisi No. HP sendiri.
- [ ] Bahasa Inggris punya level Private: biayanya 8 pertemuan, tanpa pilihan bulan. Bimbel dan Coding tidak punya pilihan privat.
- [ ] Level yang mendapat Coding gratis menampilkan "Termasuk gratis 5 pertemuan Coding Level 1" di bawah level dan baris Rp 0 di rincian biaya. Level lain tidak.
- [ ] Mengubah level siswa ke Private melepas jadwalnya dan menagihkan satu paket; mengubahnya kembali membuat siswa ditagih per bulan lagi.
- [ ] Siswa lama tanpa alamat tetap bisa diubah datanya yang lain.

## THR
- [ ] HR & Keuangan membuka Payroll, tab THR, lalu menyiapkan THR Idul Fitri. Batas bayarnya 7 hari sebelum tanggal yang diisi.
- [ ] Pegawai bergaji pokok yang sudah setahun mendapat gaji pokok ditambah tunjangan tetap. Yang baru 7 bulan mendapat 7/12-nya. Yang belum sebulan ada di daftar Tidak ikut.
- [ ] Guru yang hanya dibayar honor memakai rata-rata payroll yang sudah disetujui. Mengganti Upah sebulan tanpa alasan ditolak.
- [ ] Yang ditandai Tidak ikut hilang dari total, dan Principal melihat alasannya.
- [ ] Setelah Principal dan SA menyetujui, total muncul di Pengeluaran dengan jenis THR, dan slip THR terbuka di menu Slip gaji masing-masing. Admin tidak melihat nama atau rinciannya.
- [ ] THR untuk hari raya kedua di tahun yang sama hanya berisi yang belum menerima.

## Perbaikan temuan UAT per role
- [ ] Memuat ulang halaman beberapa kali dengan cepat tidak membuat pengguna keluar.
- [ ] Tambah akun: belum ada peran yang tercentang, dan Simpan akun baru aktif setelah satu peran dipilih.
- [ ] HR & Keuangan: menu Buku menampilkan nama level, dan Kalender berisi libur, kegiatan, kelas, dan ujian semua program tanpa tombol untuk mengubah. Menu Jadwal dan Ujian tidak ada.
- [ ] Menu Buku: buku nonaktif ada di urutan terakhir.
- [ ] Menu Siswa dengan saringan yang kosong menampilkan kalimat sesuai saringannya dan tombol Tampilkan semua siswa.
- [ ] Ujian yang tanggalnya belum tiba: kolom hasil tidak bisa diisi dan tertulis mulai kapan. Tagihan untuk bulan lebih dari 12 bulan ke depan ditolak.

## Formulir pendaftaran lebih singkat dan pilihan bulan
- Portal dan web: kelas dan sekolah wajib di langkah 1. Pilih Lainnya: kolom sekolah hilang dan pendaftaran tetap bisa dilanjutkan.
- Kelas 8 lalu Bimbel: level SMP 8 langsung tertulis tanpa ditanya. Kembali ke langkah 1, ganti ke Kelas 5: levelnya menjadi SD 5. Kelas 12: memilih SMA 12 atau Kelas UTBK. Kuliah: muncul penjelasan bahwa Bimbel belum ada untuk kelas itu.
- Pilihan bulan: satu bulan sudah terpilih. Tekan bulan ketiga: tiga bulan berurutan terpilih, harga per bulan dan totalnya berubah. Tidak ada tulisan 0 bulan. Coding dan UTBK hanya satu bulan.
- Buat tagihan, Biaya kursus: bulan yang sudah ditagih dan bulan cuti tidak bisa dipilih, dan total di layar sama dengan tagihan yang dibuat.

## Popup ringkasan uang dan tutup buku
- [ ] Setiap tombol yang membuat tagihan, mengubah tagihan, atau mencatat uang menampilkan popup berisi untuk siapa, totalnya, yang diterima, cara bayar, dan sisanya. Klik Batal: tidak ada yang tersimpan dan isian formulirnya tetap ada.
- [ ] Pendaftaran baru, Tambah program, dan persetujuan pendaftaran: popup merinci registrasi, biaya kursus, diskon, dan buku. Totalnya sama dengan tagihan yang dibuat.
- [ ] Buat tagihan bulanan: popup menyebut jumlah tagihan dan totalnya sebelum dibuat (Front Office hanya melihat bulannya).
- [ ] Tutup buku dengan uang yang cocok: popup menampilkan modal, cash, pengeluaran, isi laci, transfer, QRIS, dan tulisan Cocok.
- [ ] Tutup buku dengan uang kurang atau lebih: popup menampilkan besar selisihnya dan yang biasanya menyebabkannya. Tanpa penjelasan, buku tidak bisa ditutup.
- [ ] Klik Batal di popup, ubah hitungannya, lalu tutup: pemeriksa melihat Hitungan sebelum diganti di rincian tutup buku.
- [ ] Siswa di web: Saya sudah bayar menampilkan ringkasan sebelum dikirim.
