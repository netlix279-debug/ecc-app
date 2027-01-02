import type { ReactNode } from 'react';

/** `tebal` = baris hasil, misalnya total atau sisa. Baris yang kosong dilewati. */
export type BarisUang = readonly [label: ReactNode, nilai: ReactNode, tebal?: boolean] | false | null | undefined | '' | 0;
export interface RingkasUangProps { /** nama siswa, orang, atau tagihannya */ untuk?: ReactNode; baris: BarisUang[]; catatan?: ReactNode }

/** Isi popup konfirmasi sebelum tagihan dibuat atau uang dicatat: untuk siapa, rinciannya, lalu akibatnya. */
export default function RingkasUang({ untuk, baris, catatan }: RingkasUangProps) {
  return (
    <div className="ringkas-uang">
      {untuk && <p><strong>{untuk}</strong></p>}
      <dl>{baris.map((b, i) => b && <div key={i} className={b[2] ? 'tebal' : undefined}><dt>{b[0]}</dt><dd>{b[1]}</dd></div>)}</dl>
      {catatan && <p>{catatan}</p>}
    </div>
  );
}
