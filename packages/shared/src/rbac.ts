import { dariPayroll } from './constants';

/**
 * Matriks izin (docs: Audit & Rencana Revamp, bagian 4.3 dan 4.4; pembagian peran di docs/decisions.md).
 * Sel = token dipisah spasi. Token = huruf aksi + opsional "@scope".
 * C create, R read, U update, D delete (soft), A approve. Scope: all (default), program, level, kelas, own.
 * Contoh: 'R U@own' = baca semua, ubah milik sendiri.
 * Scope program dan level = yang dipegang akun itu (tabel user_program dan user_level).
 */
export const ROLES = ['SA', 'Admin', 'Principal', 'KoorProgram', 'KoorLevel', 'Guru', 'FrontOffice', 'HRKeuangan', 'Staff', 'Siswa', 'Publik'] as const;
export type Role = (typeof ROLES)[number];
/** Nama yang dibaca pengguna. */
export const ROLE_LABEL: Record<Role, string> = {
  SA: 'Super Admin', Admin: 'Admin', Principal: 'Principal', KoorProgram: 'Koordinator Program', KoorLevel: 'Koordinator Level',
  Guru: 'Guru', FrontOffice: 'Front Office', HRKeuangan: 'HR & Keuangan', Staff: 'Staff', Siswa: 'Siswa', Publik: 'Publik',
};
/** Peran yang bekerja di portal (bukan siswa). */
export const PORTAL_ROLES: readonly Role[] = ROLES.filter((r) => r !== 'Siswa' && r !== 'Publik');

/** Ujian dipakai Bahasa Inggris, try out dipakai Bimbel dan Coding (dokumen tarif 2026-2027 dari pemilik). Kunci = programs.code. */
export type JenisUjian = 'ujian' | 'tryout';
/** Nama menu sesuai program pengguna: satu jenis memakai namanya sendiri, selain itu keduanya. */
export const namaJenisUjian = (j: readonly JenisUjian[] = []) => (j.length === 1 ? (j[0] === 'tryout' ? 'Try Out' : 'Ujian') : 'Ujian & Try Out');
export const JENIS_UJIAN_PROGRAM: Readonly<Record<string, JenisUjian | undefined>> = { inggris: 'ujian', bimbel: 'tryout', coding: 'tryout' };

export const ACTIONS = ['read', 'create', 'update', 'delete', 'approve'] as const;
export type Action = (typeof ACTIONS)[number];
export type Scope = 'all' | 'program' | 'level' | 'kelas' | 'own';

type Cell = Partial<Record<Role, string>>;
const PENUH = { SA: 'CRUD', Admin: 'CRUD' } as const;

export const MATRIX = {
  // laporan dan bahan keputusan: Principal, SA, dan Admin (keputusan pemilik)
  dashboard_principal: { SA: 'R', Admin: 'R', Principal: 'R' },
  dashboard_keuangan: { SA: 'R', Admin: 'R', Principal: 'R', HRKeuangan: 'R' },
  dashboard_siswa: { SA: 'R', Admin: 'R', Principal: 'R', KoorProgram: 'R@program', KoorLevel: 'R@level', Guru: 'R@kelas' },
  // jumlah siswa yang belum bayar tanpa nominal, siswa sering tidak masuk, dan nilai yang turun
  dashboard_koordinator: { KoorProgram: 'R@program', KoorLevel: 'R@level' },
  siswa: { ...PENUH, Principal: 'R', KoorProgram: 'RU@program', KoorLevel: 'R@level', Guru: 'R@kelas', FrontOffice: 'CRU', Staff: 'CRU', Siswa: 'R@own U@own', Publik: 'C' },
  // memutuskan pendaftaran mengikuti APPROVAL_RULES.registrasi_siswa
  registrasi: { ...PENUH, Principal: 'R', KoorProgram: 'RU@program', FrontOffice: 'CRU', HRKeuangan: 'R', Staff: 'CRU' },
  guru: { ...PENUH, Principal: 'R', KoorProgram: 'CRU@program', KoorLevel: 'R@level', Guru: 'R U@own', FrontOffice: 'R', HRKeuangan: 'R', Staff: 'CRU' },
  level: { ...PENUH, Principal: 'R', KoorProgram: 'CRU@program', KoorLevel: 'R@level', Guru: 'R', FrontOffice: 'R', Staff: 'CRU', Siswa: 'R', Publik: 'R' },
  buku: { ...PENUH, Principal: 'R', KoorProgram: 'CRU@program', KoorLevel: 'R@level', Guru: 'R', FrontOffice: 'R', HRKeuangan: 'R', Staff: 'CRU', Siswa: 'R' },
  // harga jual dan harga beli; yang hanya boleh membaca melihat harga jual saja, kecuali Principal
  harga_buku: { ...PENUH, Principal: 'R', KoorProgram: 'CRU@program', FrontOffice: 'R', HRKeuangan: 'R', Siswa: 'R' },
  // menghitung buku di rak; memutuskan selisihnya mengikuti APPROVAL_RULES.stok_opname
  stok_opname: { ...PENUH, Principal: 'R', KoorProgram: 'CRU@program', Staff: 'CRU' },
  // create = memesan (uangnya disetujui sebagai pengeluaran), update = mencatat buku yang datang. Staff tidak menerima harganya
  pembelian_buku: { ...PENUH, Principal: 'R', KoorProgram: 'CRU@program', HRKeuangan: 'R', Staff: 'RU' },
  jadwal: { ...PENUH, Principal: 'R', KoorProgram: 'CRU@program', KoorLevel: 'R@level', Guru: 'R@own', FrontOffice: 'R', Staff: 'CRU', Siswa: 'R@own' },
  ruang: { ...PENUH, Principal: 'R', KoorProgram: 'R', KoorLevel: 'R', Guru: 'R', FrontOffice: 'R', Staff: 'CRU' },
  // daftar sekolah asal siswa; menggabungkan nama mengubah data semua siswa, jadi hanya peran yang mengurus semua program
  sekolah: { ...PENUH, Principal: 'R', FrontOffice: 'CRU', Staff: 'CRU' },
  // libur & kegiatan akademik, terbuka untuk semua; kelas dan ujian di kalender mengikuti scopesKalender
  kalender: { ...PENUH, Principal: 'R', KoorProgram: 'CRU', KoorLevel: 'R', Guru: 'R', FrontOffice: 'R', HRKeuangan: 'R', Staff: 'CRU', Siswa: 'R', Publik: 'R' },
  absensi: { ...PENUH, Principal: 'R', KoorProgram: 'R@program', KoorLevel: 'R@level', Guru: 'CRU@kelas', FrontOffice: 'R', Staff: 'CRU', Siswa: 'R@own' },
  ujian: { ...PENUH, Principal: 'R', KoorProgram: 'CRU@program', KoorLevel: 'R@level', Guru: 'R', FrontOffice: 'R', Staff: 'R', Siswa: 'R C@own' },
  nilai: { ...PENUH, Principal: 'R', KoorProgram: 'R@program', KoorLevel: 'R@level', Guru: 'CRU@kelas', Siswa: 'R@own' },
  komponen_nilai: { ...PENUH, Principal: 'R', KoorProgram: 'RU@program', KoorLevel: 'R@level', Guru: 'R@kelas' },
  // approve pada raport = menerbitkan raport
  raport: { SA: 'CRUDA', Admin: 'CRUDA', Principal: 'R', KoorProgram: 'CRUA@program', KoorLevel: 'RU@level', Guru: 'RU@kelas', Siswa: 'R@own' },
  tagihan: { ...PENUH, Principal: 'R', KoorProgram: 'CRU@program', FrontOffice: 'CRU', HRKeuangan: 'R', Siswa: 'R@own' },
  // mencatat uang yang diterima dan memeriksa pembayaran kiriman siswa; Koordinator Program sebagai cadangan Front Office
  pembayaran: { ...PENUH, Principal: 'R', KoorProgram: 'CRU@program', FrontOffice: 'CRU', HRKeuangan: 'R', Siswa: 'R@own' },
  // diskon, pembebasan biaya, program gratis, mengubah dan membatalkan tagihan
  keringanan: { ...PENUH, KoorProgram: 'RU@program' },
  // diskon biaya kursus bulanan saat siswa didaftarkan atau pendaftarannya disetujui; Front Office hanya ini (keputusan pemilik)
  diskon_daftar: { ...PENUH, KoorProgram: 'RU@program', FrontOffice: 'RU' },
  // buku gratis (dengan alasan) saat mendaftar, menambah program, atau ganti level; Front Office boleh (keputusan pemilik)
  buku_gratis: { ...PENUH, KoorProgram: 'RU@program', FrontOffice: 'RU' },
  // create = mengusulkan, update = langsung berlaku; menyetujui usulan mengikuti APPROVAL_RULES.tarif
  tarif: { ...PENUH, Principal: 'R', KoorProgram: 'CR@program', FrontOffice: 'R', HRKeuangan: 'R' },
  // mengajukan dan melihat pengeluaran; menyetujui mengikuti APPROVAL_RULES.pengeluaran, total bulanan mengikuti dashboard_keuangan
  pengeluaran: { ...PENUH, Principal: 'R', KoorProgram: 'CR@program', FrontOffice: 'CR@own', HRKeuangan: 'CR', Staff: 'CR@own' },
  // mencatat uang yang keluar; own = hanya dari kas loket
  bayar_pengeluaran: { ...PENUH, FrontOffice: 'CR@own', HRKeuangan: 'CR' },
  // create = menghitung uang loket dan menutup hari. Yang memeriksa selisihnya tidak ikut menghitung
  tutup_buku: { ...PENUH, Principal: 'R', FrontOffice: 'CR@own', HRKeuangan: 'R' },
  // data gaji dan slip semua orang. Admin sengaja tidak punya (keputusan pemilik); slip sendiri terbuka bagi semua peran portal tanpa modul ini
  payroll: { SA: 'CRU', Principal: 'R', HRKeuangan: 'CRU' },
  pesan: { ...PENUH, Principal: 'CR', KoorProgram: 'CR@program', KoorLevel: 'CR@own', Guru: 'CR@own', FrontOffice: 'CR@own', Siswa: 'R@own' },
  blast_tagihan: { ...PENUH, Principal: 'R', KoorProgram: 'CR@program', FrontOffice: 'CR' },
  access: { ...PENUH }, // akun SA, Principal, dan HR & Keuangan hanya dikelola SA, lihat canManageAccount
  audit: { SA: 'R', Admin: 'R', Principal: 'R' },
  // mengunduh banyak baris sekaligus dibatasi lebih ketat daripada melihatnya di layar, supaya data siswa tidak mudah bocor
  unduh_siswa: { SA: 'R', Admin: 'R' },
  unduh_tagihan: { SA: 'R', Admin: 'R', Principal: 'R', KoorProgram: 'R@program', HRKeuangan: 'R' },
  // mengatur alert; menerimanya mengikuti peran di tiap aturan
  alert: { ...PENUH },
} as const satisfies Record<string, Cell>;

/** Peran yang akunnya, termasuk pemberian perannya, hanya dikelola SA (keputusan pemilik). */
export const HANYA_SA: readonly Role[] = ['SA', 'Principal', 'HRKeuangan'];
/** Akun lain dikelola siapa pun yang boleh mengubah modul access. */
export function canManageAccount(actorRoles: readonly Role[], targetRoles: readonly Role[]): boolean {
  if (actorRoles.includes('SA')) return true;
  return can(actorRoles, 'access', 'update') !== null && !targetRoles.some((r) => HANYA_SA.includes(r));
}

/** Peran keuangan yang digabung dengan pekerjaan lain di satu akun mendapat akses keduanya, jadi SA diperingatkan. null = aman. */
export function peringatanGabungPeran(roles: readonly Role[]): string | null {
  const atas = roles.filter((r) => r === 'HRKeuangan' || r === 'Principal'), lain = roles.filter((r) => r === 'Admin' || r === 'FrontOffice' || r === 'Guru');
  if (!atas.length || !lain.length) return null;
  const nama = (x: readonly Role[]) => x.map((r) => ROLE_LABEL[r]).join(' dan ');
  return `Akun ini akan memegang ${nama(atas)} sekaligus ${nama(lain)}. Orangnya bisa membuka gaji semua pegawai. Lebih aman memakai dua akun terpisah.`;
}

export type Module = keyof typeof MATRIX;
export const MODULES = Object.keys(MATRIX) as Module[];

const LETTER: Record<string, Action> = { C: 'create', R: 'read', U: 'update', D: 'delete', A: 'approve' };
const RANK: Record<Scope, number> = { own: 1, kelas: 2, level: 3, program: 4, all: 5 };

export interface Grant { module: Module; action: Action; scope: Scope }

function parse(cell: string): { action: Action; scope: Scope }[] {
  return cell.split(' ').flatMap((token) => {
    const [letters = '', scope = 'all'] = token.split('@');
    return [...letters].map((l) => ({ action: LETTER[l]!, scope: scope as Scope }));
  });
}

export function grantsOf(role: Role): Grant[] {
  return MODULES.flatMap((module) => {
    const cell = (MATRIX[module] as Cell)[role];
    return cell ? parse(cell).map((g) => ({ module, ...g })) : [];
  });
}

/** Semua scope yang diberikan gabungan role. Data yang boleh diakses = gabungan semuanya, mis. Koordinator Level yang juga mengajar di level lain. */
export function scopesOf(roles: readonly Role[], module: Module, action: Action): Scope[] {
  const out = new Set<Scope>();
  // Guru biasa membaca semua katalog (level, buku, guru, ujian). Bagi koordinator yang juga mengajar, itu hanya untuk kelasnya, supaya batas programnya tidak terbuka lewat peran Guru.
  const koordinator = roles.includes('KoorProgram') || roles.includes('KoorLevel');
  for (const role of roles)
    for (const g of grantsOf(role))
      if (g.module === module && g.action === action) out.add(koordinator && role === 'Guru' && g.scope === 'all' ? 'kelas' : g.scope);
  return [...out].sort((a, b) => RANK[b] - RANK[a]);
}

/** Scope terluas yang diberikan gabungan role untuk modul+aksi, atau null jika tidak ada izin. */
export const can = (roles: readonly Role[], module: Module, action: Action): Scope | null => scopesOf(roles, module, action)[0] ?? null;

/**
 * Cakupan kelas dan ujian di kalender. Semua peran staf minimal bisa membaca kalender (keputusan pemilik): peran staf
 * tanpa menu Jadwal atau Ujian (HR & Keuangan) melihat semuanya di kalender, hanya baca. Peran lain mengikuti modulnya.
 */
export function scopesKalender(roles: readonly Role[], module: 'jadwal' | 'ujian'): Scope[] {
  const tanpaMenu = roles.some((r) => r !== 'Siswa' && r !== 'Publik' && can([r], 'kalender', 'read') && !can([r], module, 'read'));
  return tanpaMenu ? ['all'] : scopesOf(roles, module, 'read');
}

/** Aturan approval (bagian 4.4). Selain peran di SELF_APPROVERS, pembuat tidak boleh menyetujui miliknya sendiri. */
export const APPROVAL_RULES = {
  registrasi_siswa: { creators: ['Publik', 'Staff', 'FrontOffice', 'Admin'], approvers: ['FrontOffice', 'KoorProgram', 'Admin', 'SA'] },
  guru: { creators: ['Staff', 'KoorProgram', 'Admin'], approvers: ['KoorProgram', 'Principal', 'Admin', 'SA'] },
  level: { creators: ['Staff', 'KoorProgram', 'Admin'], approvers: ['KoorProgram', 'Principal', 'Admin', 'SA'] },
  buku: { creators: ['Staff', 'KoorProgram', 'Admin'], approvers: ['KoorProgram', 'Principal', 'Admin', 'SA'] },
  // selisih hitungan fisik yang mengubah stok
  stok_opname: { creators: ['Staff', 'KoorProgram', 'Admin'], approvers: ['KoorProgram', 'Principal', 'Admin', 'SA'] },
  jadwal: { creators: ['Staff', 'KoorProgram', 'Admin'], approvers: ['KoorProgram', 'Principal', 'Admin', 'SA'] },
  tarif: { creators: ['KoorProgram', 'Admin'], approvers: ['Principal', 'Admin', 'SA'] },
  pesan: { creators: ['Guru', 'KoorLevel', 'KoorProgram', 'FrontOffice', 'Principal', 'Admin'], approvers: ['KoorProgram', 'Principal', 'Admin', 'SA'] },
  blast_tagihan: { creators: ['FrontOffice', 'KoorProgram', 'Admin'], approvers: ['KoorProgram', 'Admin', 'SA'] },
  ubah_data_siswa: { creators: ['Siswa'], approvers: ['KoorProgram', 'Admin', 'SA'] },
  cuti_siswa: { creators: ['Siswa'], approvers: ['KoorProgram', 'Admin', 'SA'] },
  // Koordinator Program hanya cuti guru di programnya
  cuti_pegawai: { creators: ['Guru', 'KoorLevel', 'KoorProgram', 'FrontOffice', 'HRKeuangan', 'Staff'], approvers: ['KoorProgram', 'HRKeuangan', 'Principal', 'Admin', 'SA'] },
  // pengeluaran biasa; mulai batas `pengeluaran_besar` dan untuk gaji berlaku dua aturan di bawahnya
  pengeluaran: { creators: ['KoorProgram', 'FrontOffice', 'HRKeuangan', 'Staff', 'Admin'], approvers: ['HRKeuangan', 'Principal', 'Admin', 'SA'] },
  pengeluaran_besar: { creators: ['KoorProgram', 'FrontOffice', 'HRKeuangan', 'Staff', 'Admin'], approvers: ['Principal', 'Admin', 'SA'] },
  // gaji disiapkan HR & Keuangan dan disetujui Principal; Admin tidak (keputusan pemilik)
  pengeluaran_gaji: { creators: ['HRKeuangan'], approvers: ['Principal', 'SA'] },
  // slip semua pegawai. Slip Principal dan slip penyetujunya sendiri hanya oleh SA, lihat payroll/service.ts
  payroll: { creators: ['HRKeuangan'], approvers: ['Principal', 'SA'] },
  // membetulkan uang yang sudah tercatat, dan memeriksa selisih tutup buku
  koreksi_kas: { creators: ['FrontOffice', 'KoorProgram', 'HRKeuangan', 'Admin'], approvers: ['HRKeuangan', 'Principal', 'Admin', 'SA'] },
  selisih_kas: { creators: ['FrontOffice', 'Admin'], approvers: ['HRKeuangan', 'Principal', 'Admin', 'SA'] },
} as const satisfies Record<string, { creators: readonly Role[]; approvers: readonly Role[] }>;

export type ApprovalObject = keyof typeof APPROVAL_RULES;

/** Aturan persetujuan untuk satu pengeluaran. `batas` = nominal yang mulai dianggap besar, diatur di Pengaturan. */
export const objekPengeluaran = (kategori: string, jumlah: number, batas: number): ApprovalObject =>
  dariPayroll(kategori) ? 'pengeluaran_gaji' : jumlah >= batas ? 'pengeluaran_besar' : 'pengeluaran';

export function canCreateRequest(roles: readonly Role[], objek: ApprovalObject): boolean {
  const creators: readonly Role[] = APPROVAL_RULES[objek].creators;
  return roles.some((r) => creators.includes(r));
}

/** Peran ini termasuk penyetuju objek itu. Batas program Koordinator Program diperiksa terpisah di API. */
export function isApprover(roles: readonly Role[], objek: ApprovalObject): boolean {
  const approvers: readonly Role[] = APPROVAL_RULES[objek].approvers;
  return roles.some((r) => approvers.includes(r));
}
/** Penyetuju yang hanya berwenang di programnya, tidak punya peran penyetuju lain yang mencakup semua program. */
export const approverPerProgram = (roles: readonly Role[], objek: ApprovalObject): boolean =>
  isApprover(roles, objek) && !isApprover(roles.filter((r) => r !== 'KoorProgram'), objek);

const SELF_APPROVERS: readonly Role[] = ['SA', 'Admin'];
/** Pekerjaan harian yang boleh disetujui Koordinator Program walau buatannya sendiri (keputusan pemilik). Untuk buku hanya perubahan stok, lihat `hanyaStok`. */
const HARIAN: readonly ApprovalObject[] = ['jadwal', 'blast_tagihan', 'buku', 'stok_opname'];
export const canApproveOwn = (roles: readonly Role[], objek?: ApprovalObject, hanyaStok = false): boolean =>
  roles.some((r) => SELF_APPROVERS.includes(r)) || (roles.includes('KoorProgram') && !!objek && HARIAN.includes(objek) && (objek !== 'buku' || hanyaStok));

export function canDecide(
  actor: { id: string; roles: readonly Role[] },
  objek: ApprovalObject,
  creatorId: string,
  hanyaStok = false,
): { allowed: boolean; reason?: 'SELF_APPROVAL' | 'NOT_APPROVER' } {
  if (actor.roles.includes('SA')) return { allowed: true };
  if (actor.id === creatorId && !canApproveOwn(actor.roles, objek, hanyaStok)) return { allowed: false, reason: 'SELF_APPROVAL' };
  return isApprover(actor.roles, objek) ? { allowed: true } : { allowed: false, reason: 'NOT_APPROVER' };
}
