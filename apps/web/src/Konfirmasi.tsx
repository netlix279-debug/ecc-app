import { useEffect, useRef, useState } from 'react';
import { RingkasUang, type RingkasUangProps } from '@ecc/ui';

interface Isi extends RingkasUangProps { title: string; confirmLabel: string }

/** Popup ringkasan sebelum siswa mengirim kabar bayar. Mengembalikan [tanya, popup]; popupnya ditaruh di dalam halaman. */
export function useKonfirmasi() {
  const [o, setO] = useState<{ isi: Isi; jawab: (ya: boolean) => void } | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (o) ref.current?.showModal(); }, [o]);
  const tanya = (isi: Isi) => new Promise<boolean>((jawab) => setO({ isi, jawab }));
  const tutup = (ya: boolean) => { o?.jawab(ya); setO(null); };
  const popup = o && (
    <dialog ref={ref} className="konfirmasi" aria-labelledby="kf-t" onCancel={(e) => { e.preventDefault(); tutup(false); }}>
      <h2 id="kf-t">{o.isi.title}</h2>
      <RingkasUang {...o.isi} />
      <div className="row-actions"><button type="button" onClick={() => tutup(false)}>Batal</button><button type="button" className="primary" autoFocus onClick={() => tutup(true)}>{o.isi.confirmLabel}</button></div>
    </dialog>
  );
  return [tanya, popup] as const;
}
