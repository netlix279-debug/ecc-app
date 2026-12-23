import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import { ui } from './components/Ui';

let belumSimpan = '';
/** Bertanya bila ada isian yang belum disimpan. true = boleh lanjut. Dipakai untuk pindah pilihan di dalam satu halaman. */
export const bolehTinggal = async () => !belumSimpan || ui.confirm({ title: 'Tinggalkan tanpa menyimpan?', message: `${belumSimpan} belum disimpan dan akan hilang.`, confirmLabel: 'Tinggalkan', danger: true });

/** Menahan pindah halaman, tombol kembali, dan menutup tab selama ada isian yang belum disimpan. `isi` kosong = tidak ada. */
export function useJagaIsian(isi: string) {
  const b = useBlocker(!!isi);
  useEffect(() => {
    belumSimpan = isi;
    if (!isi) return;
    const tahan = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', tahan);
    return () => { belumSimpan = ''; window.removeEventListener('beforeunload', tahan); };
  }, [isi]);
  useEffect(() => { if (b.state === 'blocked') bolehTinggal().then((ya) => (ya ? b.proceed() : b.reset())); }, [b.state]);
}
