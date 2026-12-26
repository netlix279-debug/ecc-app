import { describe, expect, it } from 'vitest';
import { APPROVAL_RULES, MODULES, ROLES, canCreateRequest, canDecide, canManageAccount, can, grantsOf, type ApprovalObject } from './rbac';

describe('matriks izin per sel', () => {
  it('Guru hanya melihat siswa kelasnya', () => {
    expect(can(['Guru'], 'siswa', 'read')).toBe('kelas');
    expect(can(['Guru'], 'siswa', 'update')).toBeNull();
  });
  it('Siswa hanya mengakses data sendiri', () => {
    expect(can(['Siswa'], 'nilai', 'read')).toBe('own');
    expect(can(['Siswa'], 'nilai', 'create')).toBeNull();
    expect(can(['Siswa'], 'siswa', 'update')).toBe('own');
  });
  it('Staff tidak boleh melihat dashboard keuangan', () => {
    expect(can(['Staff'], 'dashboard_keuangan', 'read')).toBeNull();
    expect(can(['Principal'], 'dashboard_keuangan', 'read')).toBe('all');
  });
  it('Publik hanya registrasi dan melihat level', () => {
    expect(can(['Publik'], 'siswa', 'create')).toBe('all');
    expect(can(['Publik'], 'level', 'read')).toBe('all');
    expect(can(['Publik'], 'siswa', 'read')).toBeNull();
  });
  it('Akun pengguna hanya untuk SA dan Admin; akun SA, Principal, dan HR & Keuangan hanya dikelola SA', () => {
    for (const r of ['Admin', 'Guru', 'Staff', 'FrontOffice', 'KoorProgram', 'Siswa'] as const) expect(canManageAccount(['Admin'], [r])).toBe(true);
    for (const r of ['SA', 'Principal', 'HRKeuangan'] as const) { expect(canManageAccount(['Admin'], [r])).toBe(false); expect(canManageAccount(['SA'], [r])).toBe(true); }
    expect(canManageAccount(['Admin'], ['Guru', 'SA'])).toBe(false);
    expect(canManageAccount(['SA'], ['SA'])).toBe(true);
    expect(canManageAccount(['Staff'], ['Siswa'])).toBe(false);
    for (const r of ROLES.filter((x) => x !== 'SA' && x !== 'Admin')) for (const a of ['read', 'create', 'update', 'delete'] as const) expect(can([r], 'access', a)).toBeNull();
    expect(can(['SA'], 'access', 'create')).toBe('all');
  });
  it('gabungan role: scope terluas menang', () => {
    expect(can(['Guru'], 'absensi', 'create')).toBe('kelas');
    expect(can(['Guru', 'Staff'], 'absensi', 'create')).toBe('all');
  });
});

describe('invarian matriks', () => {
  it('Admin punya izin yang sama dengan SA', () => {
    expect(grantsOf('Admin')).toEqual(grantsOf('SA').filter((g) => g.module !== 'payroll')); // gaji perorangan bukan untuk Admin
    expect(ROLES.filter((r) => can([r], 'payroll', 'read'))).toEqual(['SA', 'Principal', 'HRKeuangan']);
  });
  it('hanya SA dan Admin yang boleh delete', () => {
    for (const role of ROLES.filter((r) => r !== 'SA' && r !== 'Admin'))
      expect(grantsOf(role).filter((g) => g.action === 'delete')).toEqual([]);
  });
  it('Principal read-only, kecuali membuat pesan', () => {
    const writes = grantsOf('Principal').filter((g) => g.action !== 'read');
    expect(writes.every((g) => g.module === 'pesan' && g.action === 'create')).toBe(true);
  });
  it('Siswa dan Publik hanya punya scope luas untuk data katalog (baca) atau registrasi', () => {
    const catalog = new Set(['level', 'buku', 'harga_buku', 'ujian', 'kalender']);
    for (const role of ['Siswa', 'Publik'] as const)
      for (const g of grantsOf(role).filter((x) => x.scope === 'all')) {
        const ok = (catalog.has(g.module) && g.action === 'read') || (role === 'Publik' && g.module === 'siswa' && g.action === 'create');
        expect(ok, `${role} ${g.module}:${g.action}`).toBe(true);
      }
  });
  it('dashboard Principal hanya untuk Principal, Admin, dan SA; HR & Keuangan hanya membaca, kecuali pengeluaran', () => {
    expect(ROLES.filter((r) => can([r], 'dashboard_principal', 'read'))).toEqual(['SA', 'Admin', 'Principal']);
    expect(ROLES.filter((r) => can([r], 'dashboard_keuangan', 'read'))).toEqual(['SA', 'Admin', 'Principal', 'HRKeuangan']);
    expect(grantsOf('HRKeuangan').filter((g) => g.action !== 'read').map((g) => `${g.module}:${g.action}`)).toEqual(['pengeluaran:create', 'bayar_pengeluaran:create', 'payroll:create', 'payroll:update']);
  });
  it('unduh daftar siswa hanya SA dan Admin; unduh tagihan tidak untuk Front Office dan Staff', () => {
    expect(ROLES.filter((r) => can([r], 'unduh_siswa', 'read'))).toEqual(['SA', 'Admin']);
    expect(ROLES.filter((r) => can([r], 'unduh_tagihan', 'read')).sort()).toEqual(['Admin', 'HRKeuangan', 'KoorProgram', 'Principal', 'SA']);
  });
  it('koordinator tidak pernah mendapat data semua program, kecuali ruang dan kalender', () => {
    for (const r of ['KoorProgram', 'KoorLevel'] as const) expect(new Set(grantsOf(r).filter((g) => g.scope === 'all').map((g) => g.module))).toEqual(new Set(['ruang', 'kalender']));
  });
  it('Koordinator Program menyetujui buatannya sendiri hanya untuk jadwal, stok buku, dan pengingat tagihan', () => {
    const a = { id: '1', roles: ['KoorProgram'] as const };
    expect(canDecide(a, 'jadwal', '1').allowed).toBe(true); expect(canDecide(a, 'blast_tagihan', '1').allowed).toBe(true); expect(canDecide(a, 'buku', '1', true).allowed).toBe(true); expect(canDecide(a, 'stok_opname', '1').allowed).toBe(true);
    for (const o of ['buku', 'level', 'guru', 'pesan', 'registrasi_siswa'] as const) expect(canDecide(a, o, '1').allowed).toBe(false);
    expect(canDecide(a, 'tarif', '2').allowed).toBe(false);
  });
  it('Guru tidak pernah menulis dengan scope all', () => {
    expect(grantsOf('Guru').filter((g) => g.action !== 'read' && g.scope === 'all')).toEqual([]);
  });
  it('aksi approve hanya ada pada raport (terbit)', () => {
    for (const role of ROLES) for (const g of grantsOf(role).filter((x) => x.action === 'approve')) expect(g.module).toBe('raport');
  });
  it('setiap modul punya minimal satu role dengan akses baca', () => {
    for (const m of MODULES) expect(ROLES.some((r) => can([r], m, 'read'))).toBe(true);
  });
});

describe('approval', () => {
  const admin = { id: 'a1', roles: ['Admin'] as const };
  const sa = { id: 's1', roles: ['SA'] as const };
  const staff = { id: 'st1', roles: ['Staff'] as const };

  it('SA dan Admin boleh menyetujui item sendiri; peran lain tidak', () => {
    for (const o of Object.keys(APPROVAL_RULES) as ApprovalObject[]) {
      expect(canDecide(sa, o, 's1')).toEqual({ allowed: true });
      // gaji tidak diputuskan Admin, walau peran lain bisa ia gantikan (keputusan pemilik)
      expect(canDecide(admin, o, 'a1')).toEqual(o === 'pengeluaran_gaji' || o === 'payroll' ? { allowed: false, reason: 'NOT_APPROVER' } : { allowed: true });
      expect(canDecide(staff, o, 'st1')).toEqual({ allowed: false, reason: 'SELF_APPROVAL' });
    }
  });
  it('Admin lain dan SA boleh menyetujui level buatan Admin', () => {
    expect(canDecide({ id: 'a2', roles: ['Admin'] }, 'level', 'a1').allowed).toBe(true);
    expect(canDecide(sa, 'level', 'a1').allowed).toBe(true);
  });
  it('Staff tidak boleh menyetujui apa pun', () => {
    for (const o of Object.keys(APPROVAL_RULES) as ApprovalObject[]) expect(canDecide(staff, o, 'x').reason).toBe('NOT_APPROVER');
  });
  it('registrasi siswa dibuat Publik atau Staff, bukan Guru', () => {
    expect(canCreateRequest(['Publik'], 'registrasi_siswa')).toBe(true);
    expect(canCreateRequest(['Guru'], 'registrasi_siswa')).toBe(false);
  });
  it('perubahan data kritikal hanya diajukan Siswa', () => {
    expect(canCreateRequest(['Siswa'], 'ubah_data_siswa')).toBe(true);
    expect(canCreateRequest(['Admin'], 'ubah_data_siswa')).toBe(false);
  });
});
