import { describe, expect, it } from 'vitest';
import { aksiRiwayat, kalimatRiwayat } from './riwayat';

describe('kalimat riwayat perubahan', () => {
  it('menyebut pelaku, perbuatan, dan nama datanya', () => {
    expect(kalimatRiwayat({ action: 'login', entity: 'user', actor_name: 'Principal Contoh', objek: 'Principal Contoh' })).toBe('Principal Contoh masuk ke akunnya');
    expect(kalimatRiwayat({ action: 'siswa_update', entity: 'siswa', actor_name: 'Admin', objek: 'Budi' })).toBe('Admin mengubah data siswa Budi');
    expect(kalimatRiwayat({ action: 'guru_change_request', entity: 'guru', actor_name: 'Staff', objek: 'Bu Ani' })).toBe('Staff mengajukan perubahan guru Bu Ani');
    expect(kalimatRiwayat({ action: 'approval_rejected', entity: 'buku', actor_name: 'Admin', objek: 'Paket 1' })).toBe('Admin menolak pengajuan buku Paket 1');
  });
  it('tetap terbaca tanpa pelaku, tanpa nama data, atau untuk aksi yang belum dikenal', () => {
    expect(kalimatRiwayat({ action: 'registrasi_submit', entity: 'registrasi', objek: 'Citra' })).toBe('Pendaftar mengirim pendaftaran Citra');
    expect(kalimatRiwayat({ action: 'cuti_siswa_lanjut', entity: 'siswa', objek: null })).toBe('Sistem mengakhiri cuti siswa');
    expect(kalimatRiwayat({ action: 'aset_pindah', entity: 'aset', actor_name: 'Admin', objek: null })).toBe('Admin mencatat aset pindah');
  });
  it('dicari dengan kata yang terbaca', () => {
    expect(aksiRiwayat('menyetujui')).toEqual(expect.arrayContaining(['registrasi_approve', 'approval_approved', 'pesan_setujui']));
    expect(aksiRiwayat('mengubah guru')).toEqual(['guru_update']);
    expect(aksiRiwayat(' ')).toEqual([]);
  });
});
