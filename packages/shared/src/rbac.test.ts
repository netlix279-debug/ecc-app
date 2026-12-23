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
  it('Admin tidak punya hak access management penuh', () => {
    expect(can(['Admin'], 'access', 'create')).toBeNull();
    expect(can(['SA'], 'access', 'create')).toBe('all');
  });
  it('gabungan role: scope terluas menang', () => {
    expect(can(['Guru'], 'absensi', 'create')).toBe('kelas');
    expect(can(['Guru', 'Staff'], 'absensi', 'create')).toBe('all');
  });
});

describe('invarian matriks', () => {
  it('hanya SA yang boleh delete', () => {
    for (const role of ROLES.filter((r) => r !== 'SA'))
      expect(grantsOf(role).filter((g) => g.action === 'delete')).toEqual([]);
  });
  it('Principal read-only, kecuali membuat pesan', () => {
    const writes = grantsOf('Principal').filter((g) => g.action !== 'read');
    expect(writes.every((g) => g.module === 'pesan' && g.action === 'create')).toBe(true);
  });
  it('Siswa dan Publik hanya punya scope luas untuk data katalog (baca) atau registrasi', () => {
    const catalog = new Set(['level', 'buku', 'ujian', 'kalender']);
    for (const role of ['Siswa', 'Publik'] as const)
      for (const g of grantsOf(role).filter((x) => x.scope === 'all')) {
        const ok = (catalog.has(g.module) && g.action === 'read') || (role === 'Publik' && g.module === 'siswa' && g.action === 'create');
        expect(ok, `${role} ${g.module}:${g.action}`).toBe(true);
      }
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

describe('kelola akun', () => {
  it('Admin hanya mengelola akun Guru, Staff, Siswa; SA semua', () => {
    for (const r of ['Guru', 'Staff', 'Siswa'] as const) expect(canManageAccount(['Admin'], [r])).toBe(true);
    for (const r of ['SA', 'Admin', 'Principal'] as const) expect(canManageAccount(['Admin'], [r])).toBe(false);
    expect(canManageAccount(['Admin'], ['Guru', 'SA'])).toBe(false);
    expect(canManageAccount(['SA'], ['SA'])).toBe(true);
    expect(canManageAccount(['Staff'], ['Siswa'])).toBe(false);
  });
});

describe('approval', () => {
  const admin = { id: 'a1', roles: ['Admin'] as const };
  const sa = { id: 's1', roles: ['SA'] as const };
  const staff = { id: 'st1', roles: ['Staff'] as const };

  it('pembuat tidak boleh menyetujui item sendiri, kecuali SA', () => {
    expect(canDecide(admin, 'level', 'a1')).toEqual({ allowed: false, reason: 'SELF_APPROVAL' });
    for (const o of Object.keys(APPROVAL_RULES) as ApprovalObject[]) expect(canDecide(sa, o, 's1')).toEqual({ allowed: true });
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
