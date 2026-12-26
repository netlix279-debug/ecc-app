import type { ReactNode } from 'react';
import { MessageCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePublicInfo, waLink } from '../contact';

const UMUM: [string, ReactNode][] = [
  ['Bagaimana cara mendaftar?', <>Buka <Link to="/daftar">Daftar</Link>, isi tiga langkah formulirnya, lalu simpan kode pendaftaran yang muncul. Isian tersimpan di perangkat Anda, jadi bisa dilanjutkan nanti.</>],
  ['Ke mana saya membayar pendaftaran?', <>Pilih tunai, QRIS, atau transfer di formulir. Nomor rekening atau QRIS langsung tampil, dan bisa dibuka lagi di <Link to="/status">Cek status</Link>. Bila tunai, bayar di kantor ECC dan sebutkan kode pendaftaran.</>],
  ['Apakah ada kelas privat?', <>Ada untuk Bahasa Inggris, berisi 1 atau 2 siswa. Di langkah Program pada formulir <Link to="/daftar">Daftar</Link>, pilih Bahasa Inggris, lalu level Private. Biayanya dibayar di muka untuk 8 pertemuan, dan hari serta jamnya disepakati dengan admin.</>],
  ['Kapan saya bisa masuk ke akun?', <>Setelah admin menyetujui pendaftaran. Masuk dengan email dan password yang Anda buat di formulir. Bila Anda didaftarkan di kantor dan passwordnya dibuatkan, Anda diminta membuat password sendiri saat pertama masuk. Kami tidak mengirim email, jadi cek statusnya secara berkala.</>],
  ['Saya kehilangan kode pendaftaran', <>Buka <Link to="/status">Cek status</Link> di perangkat yang dipakai mendaftar. Kodenya terisi otomatis. Bila tidak ada, hubungi admin.</>],
  ['Kenapa saya diminta membuat password baru?', <>Password akun Anda dibuatkan admin. Ganti dengan password sendiri (minimal 8 karakter) supaya hanya Anda yang tahu.</>],
  ['Saya lupa password', <>Hubungi admin. Admin mengirim tautan untuk membuat password baru.</>],
];
const SISWA: [string, ReactNode][] = [
  ['Bagaimana cara membayar tagihan?', <>Buka <Link to="/akun/tagihan">Tagihan</Link>, tekan Bayar, lalu pilih tunai, QRIS, atau transfer. Setelah membayar, tekan Saya sudah bayar. Bukti boleh dilampirkan supaya lebih cepat diperiksa. Status menjadi Lunas setelah admin memeriksanya.</>],
  ['Saya membayar tunai di kantor', <>Admin mencatat pembayarannya, jadi Anda tidak perlu mengirim apa pun. Bila belum tercatat, tekan Bayar di tagihannya, pilih Tunai, lalu Saya sudah bayar.</>],
  ['Bulan mana saja yang sudah saya bayar?', <>Buka <Link to="/akun/tagihan?tab=kartu">Tagihan, tab Kartu</Link>. Hijau berarti lunas, kuning belum dibayar, dan merah terlambat. Ketuk bulannya untuk membayar atau melihat kwitansi. Kartunya bisa dicetak.</>],
  ['Di mana kwitansi saya?', <>Buka <Link to="/akun/tagihan?tab=kwitansi">Tagihan, tab Kwitansi</Link>. Setiap pembayaran punya kwitansi yang bisa dicetak atau disimpan sebagai PDF.</>],
  ['Kapan kelas saya berikutnya?', <>Lihat di <Link to="/akun/beranda">Home</Link>, atau buka <Link to="/akun/kalender">Kalender</Link> untuk jadwal seminggu. Ujian atau try out juga tampil di sana, lengkap dengan jam dan ruangnya. Hari libur berwarna merah.</>],
  ['Berapa sisa pertemuan kelas privat saya?', <>Lihat di <Link to="/akun/beranda">Home</Link>. Sisanya berkurang hanya setelah Anda hadir. Saat tersisa 2 pertemuan atau kurang, muncul tombol Beli paket berikutnya.</>],
  ['Saya tidak bisa datang ke kelas privat', <>Pertemuannya tidak hangus. Hubungi admin untuk menentukan waktu penggantinya. Jadwal barunya tampil di <Link to="/akun/kalender">Kalender</Link>.</>],
  ['Di mana saya melihat nilai?', <>Buka <Link to="/akun/raport">Raport</Link> untuk raport yang sudah terbit, dan <Link to="/akun/ujian">Ujian atau Try Out</Link> untuk hasilnya.</>],
  ['Bagaimana cara ikut ujian atau try out?', <>Buka <Link to="/akun/ujian">Ujian atau Try Out</Link>, lalu tekan Daftar di ujian yang ingin diikuti. Bila berbiaya, tagihannya muncul di <Link to="/akun/tagihan">Tagihan</Link>.</>],
  ['Bagaimana cara cuti?', <>Buka <Link to="/akun/cuti">Cuti</Link>, pilih tanggal mulai dan lamanya, lalu ajukan. Bila cuti mulai di tengah bulan, bulan itu tetap ditagih penuh. Bebas biaya kursus mulai tanggal 1 berikutnya, paling lama 2 bulan. Saat siap belajar lagi, tekan Masuk lagi di halaman yang sama.</>],
  ['Apa yang terjadi bila cuti lebih dari 2 bulan?', <>Akun menjadi nonaktif. Hubungi admin dan bayar biaya pendaftaran lagi supaya akun aktif kembali.</>],
  ['Data saya salah', <>Buka <Link to="/akun/profil">Data saya</Link> dan ajukan perubahannya. Data berubah setelah disetujui admin.</>],
  ['Saya ingin mengganti password', <>Buka <Link to="/akun/profil">Data saya</Link>, lalu isi bagian Ganti password. Setelah itu Anda diarahkan ke halaman masuk untuk masuk dengan password baru.</>],
];

/** Bantuan singkat. Siswa yang sudah masuk melihat pertanyaan seputar akunnya, pengunjung melihat pertanyaan seputar pendaftaran. */
export default function Bantuan({ siswa }: { siswa?: boolean }) {
  const wa = usePublicInfo()?.kontak_wa;
  return (
    <section className="bantuan">
      <h2>Bantuan</h2>
      {(siswa ? SISWA : UMUM).map(([t, j]) => <details key={t}><summary>{t}</summary><p>{j}</p></details>)}
      {wa
        ? <p>Belum terjawab? <a className="btn-link" href={waLink(wa, 'Halo admin ECC, saya butuh bantuan.')} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden />Tanya admin lewat WhatsApp</a></p>
        : <p className="muted">Belum terjawab? Tanyakan langsung ke kantor ECC.</p>}
    </section>
  );
}
