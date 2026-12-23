export type Source = 'programs' | 'levels' | 'guru' | 'ruang' | 'hari';
export interface Field {
  key: string;
  label: string;
  type: 'text' | 'number' | 'money' | 'select' | 'time' | 'date' | 'tel' | 'email' | 'bool' | 'password';
  source?: Source;
  required?: boolean;
  /** aturan khusus: nama orang (hanya huruf) */
  kind?: 'nama';
  /** hanya tampil di tabel / hanya di form */
  hideInTable?: boolean;
  /** hanya diisi saat membuat data baru */
  createOnly?: boolean;
  hint?: string;
  /** di tabel, kolom ini digabung dengan kolom akhir rentangnya (mis. jam mulai + jam selesai) memakai judul singkat */
  rentang?: { sampai: string; label: string };
}
export interface Resource {
  key: 'level' | 'buku' | 'guru' | 'jadwal';
  title: string;
  fields: Field[];
  /** peran tanpa hak kelola tidak menerima kolom ini dari API; tabel menyesuaikan otomatis */
  guruAccount?: boolean;
}

export const HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

export const RESOURCES: Record<Resource['key'], Resource> = {
  level: {
    key: 'level', title: 'Level',
    fields: [
      { key: 'program_id', label: 'Program', type: 'select', source: 'programs', required: true },
      { key: 'nama', label: 'Nama level', type: 'text', required: true },
      { key: 'urutan', label: 'Urutan', type: 'number' },
    ],
  },
  buku: {
    key: 'buku', title: 'Buku',
    fields: [
      { key: 'judul', label: 'Judul', type: 'text', required: true },
      { key: 'penerbit', label: 'Penerbit', type: 'text', required: true },
      { key: 'program_id', label: 'Program', type: 'select', source: 'programs' },
      { key: 'level_id', label: 'Level', type: 'select', source: 'levels' },
      { key: 'harga_jual', label: 'Harga jual', type: 'money', required: true },
      { key: 'harga_beli', label: 'Harga beli', type: 'money', required: true },
      { key: 'stok', label: 'Stok', type: 'number', required: true },
      { key: 'hp_sales', label: 'HP sales penerbit', type: 'tel' },
      { key: 'wajib', label: 'Buku wajib (ditagih otomatis ke siswa level ini)', type: 'bool' },
    ],
  },
  guru: {
    key: 'guru', title: 'Guru', guruAccount: true,
    fields: [
      { key: 'nama', label: 'Nama', type: 'text', required: true, kind: 'nama' },
      { key: 'email', label: 'Email', type: 'email', required: true },
      { key: 'password', label: 'Password awal akun', type: 'password', required: true, hideInTable: true, createOnly: true, hint: 'Minimal 8 karakter. Akun login guru dibuat otomatis dengan email di atas dan aktif setelah data disetujui.' },
      { key: 'hp', label: 'No. HP', type: 'tel' },
      { key: 'alamat', label: 'Alamat', type: 'text', hideInTable: true },
    ],
  },
  jadwal: {
    key: 'jadwal', title: 'Jadwal',
    fields: [
      { key: 'program_id', label: 'Program', type: 'select', source: 'programs', required: true },
      { key: 'level_id', label: 'Level', type: 'select', source: 'levels', required: true },
      { key: 'guru_id', label: 'Guru', type: 'select', source: 'guru', required: true },
      { key: 'ruang_id', label: 'Ruang', type: 'select', source: 'ruang', required: true },
      { key: 'hari', label: 'Hari', type: 'select', source: 'hari', required: true },
      { key: 'jam_mulai', label: 'Jam mulai', type: 'time', required: true, rentang: { sampai: 'jam_selesai', label: 'Jam' } },
      { key: 'jam_selesai', label: 'Jam selesai', type: 'time', required: true, hideInTable: true },
      { key: 'tanggal_mulai', label: 'Tanggal mulai', type: 'date', required: true, rentang: { sampai: 'tanggal_selesai', label: 'Periode' } },
      { key: 'tanggal_selesai', label: 'Tanggal selesai', type: 'date', required: true, hideInTable: true },
      { key: 'catatan', label: 'Catatan', type: 'text', hideInTable: true },
    ],
  },
};

export const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft', pending: 'Menunggu approval', approved: 'Disetujui', rejected: 'Ditolak', inactive: 'Nonaktif',
  needs_revision: 'Perlu revisi', cancelled: 'Dibatalkan',
};
export const ACTION_LABEL: Record<string, string> = { create: 'Data baru', update: 'Perubahan data', deactivate: 'Nonaktifkan', activate: 'Aktifkan kembali' };
