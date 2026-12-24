/**
 * Matriks izin (docs: Audit & Rencana Revamp, bagian 4.3 dan 4.4).
 * Sel = token dipisah spasi. Token = huruf aksi + opsional "@scope".
 * C create, R read, U update, D delete (soft), A approve. Scope: all (default), kelas, own.
 * Contoh: 'R U@own' = baca semua, ubah milik sendiri.
 */
export const ROLES = ['SA', 'Admin', 'Guru', 'Staff', 'Principal', 'Siswa', 'Publik'] as const;
export type Role = (typeof ROLES)[number];

export const ACTIONS = ['read', 'create', 'update', 'delete', 'approve'] as const;
export type Action = (typeof ACTIONS)[number];
export type Scope = 'all' | 'kelas' | 'own';

type Cell = Partial<Record<Role, string>>;

export const MATRIX = {
  dashboard_keuangan: { SA: 'R', Admin: 'R', Principal: 'R' },
  dashboard_siswa: { SA: 'R', Admin: 'R', Guru: 'R@kelas', Staff: 'R', Principal: 'R' },
  siswa: { SA: 'CRUD', Admin: 'CRUD', Guru: 'R@kelas', Staff: 'CRU', Principal: 'R', Siswa: 'R@own U@own', Publik: 'C' },
  guru: { SA: 'CRUD', Admin: 'CRUD', Guru: 'R U@own', Staff: 'R', Principal: 'R' },
  level: { SA: 'CRUD', Admin: 'CRUD', Guru: 'R', Staff: 'R', Principal: 'R', Siswa: 'R', Publik: 'R' },
  buku: { SA: 'CRUD', Admin: 'CRUD', Guru: 'R', Staff: 'CRU', Principal: 'R', Siswa: 'R' },
  jadwal: { SA: 'CRUD', Admin: 'CRUD', Guru: 'R@own', Staff: 'CRU', Principal: 'R', Siswa: 'R@own' },
  // libur & kegiatan akademik; pertemuan kelas di kalender mengikuti hak modul jadwal
  kalender: { SA: 'CRUD', Admin: 'CRUD', Guru: 'R', Staff: 'CRU', Principal: 'R', Siswa: 'R', Publik: 'R' },
  absensi: { SA: 'CRUD', Admin: 'CRUD', Guru: 'CRU@kelas', Staff: 'CRU', Principal: 'R', Siswa: 'R@own' },
  ujian: { SA: 'CRUD', Admin: 'CRUD', Guru: 'R', Staff: 'CRU', Principal: 'R', Siswa: 'R C@own' },
  nilai: { SA: 'CRUD', Admin: 'CRUD', Guru: 'CRU@kelas', Staff: 'CRU', Principal: 'R', Siswa: 'R@own' },
  // approve pada raport = menerbitkan raport
  raport: { SA: 'CRUDA', Admin: 'CRUDA', Guru: 'R U@kelas', Staff: 'R', Principal: 'R', Siswa: 'R@own' },
  tagihan: { SA: 'CRUD', Admin: 'CRUD', Staff: 'CRU', Principal: 'R', Siswa: 'R@own' },
  pesan: { SA: 'CRUD', Admin: 'CRUD', Guru: 'CR@own', Staff: 'CR@own', Principal: 'CR@own', Siswa: 'R@own' },
  blast_tagihan: { SA: 'CRUD', Admin: 'CRUD', Staff: 'CR', Principal: 'R' },
  access: { SA: 'CRUD', Admin: 'CRUD' }, // akun SA hanya dikelola SA, lihat canManageAccount
  audit: { SA: 'R', Admin: 'R' },
} as const satisfies Record<string, Cell>;

/** Akun SA, termasuk pemberian peran SA, hanya dikelola SA. Akun lain dikelola siapa pun yang boleh mengubah modul access. */
export function canManageAccount(actorRoles: readonly Role[], targetRoles: readonly Role[]): boolean {
  if (actorRoles.includes('SA')) return true;
  return can(actorRoles, 'access', 'update') !== null && !targetRoles.includes('SA');
}

export type Module = keyof typeof MATRIX;
export const MODULES = Object.keys(MATRIX) as Module[];

const LETTER: Record<string, Action> = { C: 'create', R: 'read', U: 'update', D: 'delete', A: 'approve' };
const RANK: Record<Scope, number> = { own: 1, kelas: 2, all: 3 };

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

/** Scope terluas yang diberikan gabungan role untuk modul+aksi, atau null jika tidak ada izin. */
export function can(roles: readonly Role[], module: Module, action: Action): Scope | null {
  let best: Scope | null = null;
  for (const role of roles)
    for (const g of grantsOf(role))
      if (g.module === module && g.action === action && (!best || RANK[g.scope] > RANK[best])) best = g.scope;
  return best;
}

/** Aturan approval (bagian 4.4). Selain peran di SELF_APPROVERS, pembuat tidak boleh menyetujui miliknya sendiri. */
export const APPROVAL_RULES = {
  registrasi_siswa: { creators: ['Publik', 'Staff', 'Admin'], approvers: ['Admin', 'SA'] },
  guru: { creators: ['Admin', 'Staff'], approvers: ['Admin', 'SA'] },
  level: { creators: ['Admin', 'Staff'], approvers: ['Admin', 'SA'] },
  buku: { creators: ['Staff', 'Admin'], approvers: ['Admin', 'SA'] },
  jadwal: { creators: ['Staff', 'Admin'], approvers: ['Admin', 'SA'] },
  pesan: { creators: ['Guru', 'Staff', 'Principal', 'Admin'], approvers: ['Admin', 'SA'] },
  blast_tagihan: { creators: ['Staff', 'Admin'], approvers: ['Admin', 'SA'] },
  ubah_data_siswa: { creators: ['Siswa'], approvers: ['Admin', 'SA'] },
  cuti_siswa: { creators: ['Siswa'], approvers: ['Admin', 'SA'] },
  cuti_pegawai: { creators: ['Guru', 'Staff'], approvers: ['Admin', 'SA'] },
} as const satisfies Record<string, { creators: readonly Role[]; approvers: readonly Role[] }>;

export type ApprovalObject = keyof typeof APPROVAL_RULES;

export function canCreateRequest(roles: readonly Role[], objek: ApprovalObject): boolean {
  const creators: readonly Role[] = APPROVAL_RULES[objek].creators;
  return roles.some((r) => creators.includes(r));
}

const SELF_APPROVERS: readonly Role[] = ['SA', 'Admin'];
export const canApproveOwn = (roles: readonly Role[]): boolean => roles.some((r) => SELF_APPROVERS.includes(r));

export function canDecide(
  actor: { id: string; roles: readonly Role[] },
  objek: ApprovalObject,
  creatorId: string,
): { allowed: boolean; reason?: 'SELF_APPROVAL' | 'NOT_APPROVER' } {
  if (actor.roles.includes('SA')) return { allowed: true };
  if (actor.id === creatorId && !canApproveOwn(actor.roles)) return { allowed: false, reason: 'SELF_APPROVAL' };
  const approvers: readonly Role[] = APPROVAL_RULES[objek].approvers;
  return actor.roles.some((r) => approvers.includes(r)) ? { allowed: true } : { allowed: false, reason: 'NOT_APPROVER' };
}
