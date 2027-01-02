import { pilihanBuku, type PilihanBuku } from '@ecc/ui';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import Field from './Field';
import { konfirmasiUang } from './konfirmasiUang';
import Loading from './Loading';
import { TutupX, ui } from './Ui';

interface Buku { id: string; judul: string; harga: number; stok: number; ditagih: boolean }
export interface TujuanLevel { enrollmentId: string; levelId: string; levelNama: string }
const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');

/** Konfirmasi ganti level atau penetapan level Placement Test, sekaligus memilih buku level baru: beli, tidak beli, atau gratis (bila berhak). */
export default function GantiLevel({ enrollmentId, levelId, levelNama, onClose, onDone }: TujuanLevel & { onClose: () => void; onDone: () => void }) {
  const bolehGratis = useAuth().allowed('buku_gratis', 'update');
  const [items, setItems] = useState<Buku[] | null>(null);
  const [privat, setPrivat] = useState<{ harga: number | null } | null>(null);
  const [buku, setBuku] = useState<Record<string, PilihanBuku>>({});
  const [alasan, setAlasan] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ items: Buku[]; privat: boolean; harga_privat: number | null }>(`/keuangan/enrollment/${enrollmentId}/buku?level_id=${levelId}`).then((r) => { setItems(r.items); setPrivat(r.privat ? { harga: r.harga_privat } : null); }).catch((e) => setError(e.message)); }, [enrollmentId, levelId]);
  const adaGratis = Object.values(buku).includes('gratis');

  const simpan = async () => {
    if (adaGratis && !alasan.trim()) return setError('Isi alasan buku digratiskan.');
    setError('');
    const dipilih = (items ?? []).filter((b) => buku[b.id] === 'beli' || buku[b.id] === 'gratis');
    if (!(await konfirmasiUang({
      title: `Ubah level ke ${levelNama}?`,
      baris: [
        privat ? ['Paket 8 pertemuan, bila paket lama sudah habis', privat.harga === null ? 'Tarif belum diatur' : rp(privat.harga)] : ['Biaya kursus berikutnya', 'Tarif level baru'],
        ...dipilih.map((b) => [`Buku ${b.judul}`, buku[b.id] === 'gratis' ? 'Gratis' : rp(b.harga)] as const),
        ['Tagihan buku', rp(dipilih.reduce((n, b) => n + (buku[b.id] === 'beli' ? b.harga : 0), 0)), true],
      ],
      catatan: 'Belum ada uang yang dicatat. Pembayarannya dicatat di menu Tagihan.', confirmLabel: 'Ubah level',
    }))) return;
    setBusy(true);
    try {
      const r = await api<{ tagihan_baru: number; peringatan: string[] }>(`/keuangan/enrollment/${enrollmentId}/level`, {
        method: 'POST',
        body: JSON.stringify({ level_id: levelId, buku: Object.entries(buku).map(([buku_id, pilihan]) => ({ buku_id, pilihan })), buku_alasan: adaGratis ? alasan.trim() : undefined }),
      });
      ui.toast(`Level diubah. ${r.tagihan_baru} tagihan baru dibuat.${r.peringatan.length ? ' ' + r.peringatan.join(' ') : ''}`);
      onDone();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  return createPortal(
    <div className="modal-scrim">
      <div className="modal stack" style={{ maxHeight: '100%', overflowY: 'auto' }} role="dialog" aria-modal="true" aria-labelledby="gl-t">
        <h2 id="gl-t">Ubah level ke {levelNama}?</h2>
        <p className="muted">{privat ? `Level ini dibayar per 8 pertemuan${privat.harga === null ? '' : `, ${rp(privat.harga)}`}. Paket pertamanya langsung ditagihkan, kecuali siswa masih punya sisa paket. Tagihan yang sudah ada tidak berubah.` : 'Biaya kursus berikutnya memakai tarif level baru. Bila siswa belum pernah ditagih biaya kursus, tagihan pertamanya dibuat sekarang.'} Jadwal level lama dilepas.</p>
        {!items ? !error && <Loading /> : items.length > 0 && (
          <div className="stack" role="group" aria-label="Buku level baru">
            <strong>Buku level ini</strong>
            {items.map((b) => (
              <label key={b.id} className="rf-buku">
                <span>{b.judul} <small className="muted">{rp(b.harga)}, {b.stok > 0 ? `stok ${b.stok}` : 'stok habis'}</small></span>
                {b.ditagih ? <small className="muted">Sudah ditagihkan</small> : (
                  <select value={pilihanBuku(b, buku)} disabled={b.stok < 1} onChange={(e) => setBuku({ ...buku, [b.id]: e.target.value as PilihanBuku })}>
                    <option value="tidak">Tidak beli</option><option value="beli">Beli</option>{bolehGratis && <option value="gratis">Gratis</option>}
                  </select>
                )}
              </label>
            ))}
          </div>
        )}
        {adaGratis && <Field label="Alasan buku digratiskan" name="buku_alasan" hint="Hanya terlihat oleh staf, tidak oleh siswa."><input maxLength={200} required value={alasan} onChange={(e) => setAlasan(e.target.value)} /></Field>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions end">
          <button onClick={onClose} disabled={busy}>Batal</button>
          <button className="primary" onClick={simpan} disabled={busy || !items}>{busy ? 'Menyimpan…' : 'Ubah level'}</button>
        </div>
        <TutupX onClick={onClose} disabled={busy} />
      </div>
    </div>, document.body);
}
