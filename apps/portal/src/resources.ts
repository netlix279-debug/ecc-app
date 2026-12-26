export type Source = 'programs' | 'levels' | 'guru' | 'ruang' | 'hari';
export interface Field {
  key: string;
  label: string;
  type: 'text' | 'number' | 'money' | 'select' | 'time' | 'date' | 'tel' | 'email' | 'bool' | 'password' | 'programs';
  source?: Source;
  required?: boolean;
  /** aturan khusus: nama orang (hanya huruf) */
  kind?: 'nama';
  /** hanya tampil di tabel / hanya di form */
  hideInTable?: boolean;
  /** hanya diisi saat membuat data baru */
  createOnly?: boolean;
  hint?: string;
  /** hanya diisi peran yang boleh mengubah harga buku */
  harga?: boolean;
  /** di tabel, kolom ini digabung dengan kolom akhir rentangnya (mis. jam mulai + jam selesai) memakai judul singkat */
  rentang?: { sampai: string; label: string };
}
export interface Resource {
  key: 'level' | 'buku' | 'guru' | 'jadwal';
  title: string;
  /** kolom di kartu HP: judul, info penting, status (lihat Layout) */
  kartu: string;
  /** arti dan kegunaan data ini, tampil saat daftarnya masih kosong */
  kosong: string;
  fields: Field[];
  /** peran tanpa hak kelola tidak menerima kolom ini dari API; tabel menyesuaikan otomatis */
  guruAccount?: boolean;
}

export const HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

export const RESOURCES: Record<Resource['key'], Resource> = {
  level: {
    key: 'level', title: 'Level', kartu: 'Nama level,Program,Status', kosong: 'Level adalah tingkatan belajar di setiap program. Jadwal dan tarif memerlukan level.',
    fields: [
      { key: 'program_id', label: 'Program', type: 'select', source: 'programs', required: true },
      { key: 'nama', label: 'Nama level', type: 'text', required: true },
      { key: 'urutan', label: 'Urutan', type: 'number' },
      { key: 'dapat_coding', label: 'Dapat Coding gratis', type: 'bool', hint: 'Siswa level ini mendapat pertemuan gratis di level Coding yang jumlah pertemuan gratisnya diisi' },
      { key: 'pertemuan_gratis', label: 'Jumlah pertemuan gratis', type: 'number', hideInTable: true, hint: 'Hanya untuk level yang digratiskan, misalnya Coding Level 1. Isi 0 bila tidak ada' },
    ],
  },
  buku: {
    key: 'buku', title: 'Buku', kartu: 'Judul,Harga jual,Status', kosong: 'Buku yang terdaftar bisa dipilih saat siswa mendaftar atau naik level.',
    fields: [
      { key: 'judul', label: 'Judul', type: 'text', required: true },
      { key: 'penerbit', label: 'Penerbit', type: 'text', required: true },
      { key: 'program_id', label: 'Program', type: 'select', source: 'programs', required: true },
      { key: 'level_id', label: 'Level', type: 'select', source: 'levels', required: true },
      { key: 'harga_jual', label: 'Harga jual', type: 'money', required: true, harga: true },
      { key: 'harga_beli', label: 'Harga beli', type: 'money', required: true, harga: true },
      { key: 'stok', label: 'Stok', type: 'number', required: true },
      { key: 'hp_sales', label: 'HP sales penerbit', type: 'tel' },
    ],
  },
  guru: {
    key: 'guru', title: 'Guru', kartu: 'Nama,No. HP,Status', kosong: 'Tambahkan guru sebelum membuat jadwal. Akun untuk masuk dibuat sekaligus.', guruAccount: true,
    fields: [
      { key: 'nama', label: 'Nama', type: 'text', required: true, kind: 'nama' },
      { key: 'email', label: 'Email', type: 'email', required: true },
      { key: 'password', label: 'Password awal akun', type: 'password', required: true, hideInTable: true, createOnly: true, hint: 'Minimal 12 karakter. Akun login guru dibuat otomatis dengan email di atas dan aktif setelah data disetujui. Guru diminta menggantinya saat pertama masuk.' },
      { key: 'program_ids', label: 'Program yang diajar', type: 'programs', hint: 'Menentukan Koordinator Program yang mengurus guru ini.' },
      { key: 'hp', label: 'No. HP', type: 'tel' },
      { key: 'alamat', label: 'Alamat', type: 'text', hideInTable: true },
    ],
  },
  jadwal: {
    key: 'jadwal', title: 'Jadwal', kartu: 'Level,Hari,Jam,Status', kosong: 'Jadwal menentukan hari, jam, ruang, dan guru setiap kelas. Siapkan level, guru, dan ruangnya dulu.',
    fields: [
      { key: 'program_id', label: 'Program', type: 'select', source: 'programs', required: true },
      { key: 'level_id', label: 'Level', type: 'select', source: 'levels', required: true },
      { key: 'guru_id', label: 'Guru', type: 'select', source: 'guru', required: true },
      { key: 'ruang_id', label: 'Ruang', type: 'select', source: 'ruang', required: true },
      { key: 'hari', label: 'Hari', type: 'select', source: 'hari', required: true },
      { key: 'jam_mulai', label: 'Jam mulai', type: 'time', required: true, rentang: { sampai: 'jam_selesai', label: 'Jam' } },
      { key: 'jam_selesai', label: 'Jam selesai', type: 'time', required: true, hideInTable: true },
      { key: 'privat', label: 'Kelas privat', type: 'bool', hint: 'Untuk 1-2 siswa yang membayar per 8 pertemuan. Hanya bisa dipilih siswa privat.' },
      { key: 'tanggal_mulai', label: 'Tanggal mulai', type: 'date', required: true, rentang: { sampai: 'tanggal_selesai', label: 'Periode' } },
      { key: 'tanggal_selesai', label: 'Tanggal selesai', type: 'date', required: true, hideInTable: true },
      { key: 'catatan', label: 'Catatan', type: 'text', hideInTable: true },
    ],
  },
};

export const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft', pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', inactive: 'Nonaktif',
  needs_revision: 'Perlu revisi', cancelled: 'Dibatalkan',
};
/** Status data (guru, level, buku, jadwal), bukan status pengajuannya: yang sudah disetujui berarti aktif dipakai. */
export const STATUS_DATA: Record<string, string> = { ...STATUS_LABEL, approved: 'Aktif' };
export const ACTION_LABEL: Record<string, string> = { create: 'Data baru', update: 'Perubahan data', deactivate: 'Nonaktifkan', activate: 'Aktifkan kembali' };
