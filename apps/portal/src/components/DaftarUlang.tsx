import { CUTI_MAKS_BULAN } from '@ecc/shared';
import { PilihMetode, rupiah } from '@ecc/ui';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { useForm } from '../form';
import Field from './Field';
import { barisBayar, konfirmasiUang } from './konfirmasiUang';
import Loading from './Loading';
import { TutupX, ui } from './Ui';

/** Mengaktifkan siswa yang nonaktif karena cuti lewat batas: biaya registrasi dibayar lagi, atau dibebaskan dengan alasan. */
export default function DaftarUlang({ id, nama, onClose, onDone }: { id: string; nama: string; onClose: () => void; onDone: () => void }) {
  const fm = useForm();
  const [biaya, setBiaya] = useState<number | null>(null);
  const [metode, setMetode] = useState('');
  const [bebas, setBebas] = useState(false);
  const [alasan, setAlasan] = useState('');
  const gagal = fm.setError;
  useEffect(() => { api<{ biaya_registrasi: number }>('/public/info').then((r) => setBiaya(r.biaya_registrasi)).catch((e) => gagal(e.message)); }, []);
  const simpan = fm.submit(async () => {
    const tagih = bebas ? 0 : biaya ?? 0;
    if (!(await konfirmasiUang({ title: 'Aktifkan lagi siswa ini?', untuk: nama, baris: [['Biaya registrasi', bebas ? 'Dibebaskan' : rupiah(tagih)], ...barisBayar(tagih, metode ? tagih : 0, metode)], catatan: 'Tagihan biaya kursus bulan ini dibuat terpisah dan belum dibayar.', confirmLabel: 'Aktifkan' }))) return;
    await api(`/siswa/${id}/status`, { method: 'POST', body: JSON.stringify({ status: 'active', daftar_ulang: bebas ? { bebas, alasan } : { metode: metode || undefined } }) });
    ui.toast('Siswa aktif kembali.'); onDone();
  });
  return createPortal(
    <div className="modal-scrim">
      <form className="modal stack" style={{ maxHeight: '100%', overflowY: 'auto' }} role="dialog" aria-modal="true" aria-labelledby="du-t" onSubmit={simpan} noValidate>
        <h2 id="du-t">Aktifkan kembali {nama}?</h2>
        {biaya === null ? !fm.error && <Loading /> : (
          <>
            <p className="muted" style={{ margin: 0 }}>Cutinya lebih dari {CUTI_MAKS_BULAN} bulan{biaya > 0 && <>, jadi biaya registrasi <strong>{rupiah(biaya)}</strong> dibayar lagi</>}. Tagihan biaya kursus bulan ini juga dibuat.</p>
            {biaya > 0 && <label className="check"><input type="checkbox" checked={bebas} onChange={(e) => setBebas(e.target.checked)} />Bebaskan biaya registrasi</label>}
            {bebas ? <Field label="Alasan dibebaskan *" name="alasan" error={fm.errors.alasan}><input required maxLength={300} value={alasan} onChange={(e) => setAlasan(e.target.value)} /></Field>
              : biaya > 0 && <PilihMetode label="Uang sudah diterima lewat" value={metode} onChange={setMetode} error={fm.errors.metode} />}
          </>
        )}
        {fm.error && <p className="error" role="alert">{fm.error}</p>}
        <div className="actions end"><button type="button" onClick={onClose}>Batal</button><button className="primary" disabled={fm.busy || biaya === null}>Aktifkan</button></div>
        <TutupX onClick={onClose} />
      </form>
    </div>, document.body);
}
