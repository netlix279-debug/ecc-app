import type { Role } from '@ecc/shared';
import { useCallback, useEffect, useState } from 'react';
import { BellOff, KeyRound } from 'lucide-react';
import { api } from '../api';
import type { User } from '../auth';
import Aksi from './Aksi';
import { ui } from './Ui';

interface Target { id: string; name: string; email: string }
interface Link extends Target { url: string; expiresAt: string }
interface ResetRequest extends Target { roles: Role[]; requested_at: string }

const waktu = (iso: string) => new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

/** Sama dengan aturan server: SA semua akun lain, Admin hanya Guru, Staff, dan Siswa. Akun sendiri lewat Profil. */
export const bolehReset = (user: User, r: { id: string; status: string; roles: Role[] }) =>
  r.id !== user.id && r.status === 'active' && (user.roles.includes('SA') || r.roles.every((x) => ['Guru', 'Staff', 'Siswa'].includes(x)));

export function useResetLink() {
  const [link, setLink] = useState<Link | null>(null);
  const [version, setVersion] = useState(0);
  const create = useCallback(async (t: Target) => {
    try {
      const d = await api<{ token: string; expiresAt: string }>(`/access/users/${t.id}/reset-link`, { method: 'POST' });
      // token di fragment (#) agar tidak ikut terkirim ke server atau tercatat di log akses
      setLink({ ...t, url: `${window.location.origin}/atur-password#${d.token}`, expiresAt: d.expiresAt });
      setVersion((v) => v + 1);
    } catch (e) { ui.toast((e as Error).message, 'error'); }
  }, []);
  return { link, version, create, close: () => setLink(null) };
}

export function LinkDialog({ link, onClose }: { link: Link; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(link.url); ui.toast('Tautan disalin.'); }
    catch { ui.toast('Tidak bisa menyalin otomatis. Pilih teks tautan lalu salin manual.', 'error'); }
  };
  const pesan = `Halo ${link.name}, buka tautan ini untuk membuat password baru akun ECC Anda. Berlaku sampai ${waktu(link.expiresAt)} dan hanya bisa dipakai sekali: ${link.url}`;
  return (
    <div className="modal-scrim">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="reset-t">
        <h2 id="reset-t">Tautan reset untuk {link.name}</h2>
        <p className="muted">Kirim hanya kepada pemilik akun {link.email}. Berlaku sampai {waktu(link.expiresAt)}, sekali pakai. Tautan tidak ditampilkan lagi setelah ditutup.</p>
        <div className="field"><label htmlFor="reset-url">Tautan</label><input id="reset-url" readOnly autoFocus value={link.url} onFocus={(e) => e.target.select()} /></div>
        <div className="actions end">
          <button onClick={onClose}>Tutup</button>
          <button onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(pesan)}`, '_blank', 'noopener')}>Kirim lewat WhatsApp</button>
          <button className="primary" onClick={copy}>Salin tautan</button>
        </div>
      </div>
    </div>
  );
}

export const AksiReset = ({ r, onCreate }: { r: Target; onCreate: (t: Target) => void }) => (
  <Aksi ikon={KeyRound} label="Reset password" tanya={{ judul: `Reset password ${r.name}?`, isi: `Tautan untuk membuat password baru dibuat untuk ${r.email}. Tautan sebelumnya tidak berlaku lagi.`, tombol: 'Buat tautan reset' }} onClick={() => onCreate(r)} />
);

/** Permintaan dari halaman "Lupa password". Tidak tampil bila kosong. */
export function ResetRequests({ onCreate, version }: { onCreate: (t: Target) => void; version: number }) {
  const [items, setItems] = useState<ResetRequest[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => api<{ items: ResetRequest[] }>('/access/reset-requests')
    .then((d) => { setItems(d.items); setError(''); }).catch((e) => setError((e as Error).message)), []);
  useEffect(() => { load(); }, [load, version]);
  const dismiss = async (r: ResetRequest) => {
    try { await api(`/access/reset-requests/${r.id}`, { method: 'DELETE' }); await load(); } catch (e) { setError((e as Error).message); }
  };
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!items.length) return null;
  return (
    <div className="panel scroll">
      <h2>Permintaan reset password</h2>
      <p className="muted">Pastikan permintaan ini memang dari pemilik akun, lalu buat tautan dan kirimkan kepadanya.</p>
      <table>
        <thead><tr><th>Nama</th><th>Email</th><th>Role</th><th>Diminta</th><th className="kol-aksi">Aksi</th></tr></thead>
        <tbody>{items.map((r) => (
          <tr key={r.id}>
            <td>{r.name}</td><td>{r.email}</td><td>{r.roles.join(', ')}</td><td>{waktu(r.requested_at)}</td>
            <td><div className="actions"><AksiReset r={r} onCreate={onCreate} /><Aksi ikon={BellOff} label="Abaikan" bahaya tanya={{ judul: `Abaikan permintaan ${r.name}?`, isi: 'Permintaan hilang dari daftar. Password akun ini tidak berubah.' }} onClick={() => dismiss(r)} /></div></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
