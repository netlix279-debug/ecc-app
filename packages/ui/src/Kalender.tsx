import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

export type TipeKalender = 'libur' | 'kegiatan' | 'kelas';
export interface EntriKalender {
  id: string; tipe: TipeKalender; tanggal: string; selesai: string; judul: string; keterangan: string | null; jam?: string;
  audiens?: 'publik' | 'siswa' | 'staf'; aktif?: boolean;
  /** khusus kelas: nama libur yang meniadakan pertemuan ini */
  libur?: string | null;
  /** khusus kelas: jadwalnya, dan keterangan guru pengganti sesuai siapa yang melihat */
  jadwal_id?: string; catatan?: string | null; pengecualian?: 'diganti' | 'ditiadakan' | null;
}

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const HARI = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
export const TIPE_KALENDER: Record<TipeKalender, string> = { libur: 'Libur', kegiatan: 'Kegiatan', kelas: 'Kelas' };

// tanggal dihitung sebagai UTC supaya tidak bergeser oleh zona waktu perangkat
const geser = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const hariKe = (iso: string) => (new Date(iso).getUTCDay() + 6) % 7; // 0 = Senin
export const hariIniWib = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
export const tanggalPanjang = (iso: string) => `${HARI[hariKe(iso)]}, ${Number(iso.slice(8))} ${BULAN[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const tanggalPendek = (iso: string) => `${Number(iso.slice(8))} ${BULAN[Number(iso.slice(5, 7)) - 1]!.slice(0, 3)} ${iso.slice(0, 4)}`;
const isTanggal = (s?: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;

/** Kalender bulanan: grid di atas/kiri, rincian tanggal terpilih di sampingnya. `aksi` menambahkan tombol per entri (mis. Ubah). */
export default function Kalender({ muat, tipe, awal, versi = 0, aksi, onTanggal }: {
  muat: (dari: string, sampai: string) => Promise<EntriKalender[]>; tipe: TipeKalender[]; awal?: string | null; versi?: number;
  aksi?: (e: EntriKalender) => ReactNode; onTanggal?: (iso: string) => void;
}) {
  const hariIni = hariIniWib();
  const [pilih, setPilih] = useState(isTanggal(awal) ? awal : hariIni);
  const [bulan, setBulan] = useState(pilih.slice(0, 7));
  const [items, setItems] = useState<EntriKalender[] | null>(null);
  const [error, setError] = useState('');
  const [ulang, setUlang] = useState(0);
  const [sembunyi, setSembunyi] = useState<Set<TipeKalender>>(new Set());
  const muatRef = useRef(muat); muatRef.current = muat;

  const dari = geser(`${bulan}-01`, -hariKe(`${bulan}-01`));
  const [th, bl] = bulan.split('-').map(Number) as [number, number];
  const akhir = new Date(Date.UTC(th, bl, 0)).toISOString().slice(0, 10);
  const sampai = geser(akhir, 6 - hariKe(akhir));
  useEffect(() => {
    let hidup = true;
    setError('');
    muatRef.current(dari, sampai).then((x) => hidup && setItems(x)).catch((e) => { if (hidup) { setItems([]); setError(e instanceof Error ? e.message : 'Kalender gagal dimuat.'); } });
    return () => { hidup = false; };
  }, [dari, sampai, versi, ulang]);
  useEffect(() => { onTanggal?.(pilih); }, [pilih]);

  const hari = useMemo(() => { const out: string[] = []; for (let d = dari; d <= sampai; d = geser(d, 1)) out.push(d); return out; }, [dari, sampai]);
  const per = useMemo(() => {
    const m = new Map<string, EntriKalender[]>(hari.map((d) => [d, []]));
    const urut = Object.keys(TIPE_KALENDER);
    for (const e of [...(items ?? [])].sort((a, b) => urut.indexOf(a.tipe) - urut.indexOf(b.tipe) || (a.jam ?? '').localeCompare(b.jam ?? ''))) {
      if (sembunyi.has(e.tipe)) continue;
      for (let d = e.tanggal < dari ? dari : e.tanggal; d <= e.selesai && d <= sampai; d = geser(d, 1)) m.get(d)?.push(e);
    }
    return m;
  }, [items, hari, sembunyi, dari, sampai]);
  const liburDi = (d: string) => (items ?? []).some((e) => e.tipe === 'libur' && e.aktif !== false && e.tanggal <= d && e.selesai >= d);

  const pindah = (n: number) => { const b = new Date(Date.UTC(th, bl - 1 + n, 1)).toISOString().slice(0, 7); setBulan(b); setPilih(b === hariIni.slice(0, 7) ? hariIni : `${b}-01`); };
  const keTanggal = (d: string) => { setPilih(d); setBulan(d.slice(0, 7)); };
  const dipilih = per.get(pilih) ?? [];
  const libur = liburDi(pilih);
  const masuk = (items ?? []).filter((e) => e.tipe === 'kelas' && e.tanggal === pilih && !e.libur).length;

  return (
    <div className="kal">
      <div className="kal-head">
        <div className="kal-nav">
          <button type="button" className="icon-btn" aria-label="Bulan sebelumnya" onClick={() => pindah(-1)}><ChevronLeft size={20} /></button>
          <h2 aria-live="polite">{BULAN[bl - 1]} {th}</h2>
          <button type="button" className="icon-btn" aria-label="Bulan berikutnya" onClick={() => pindah(1)}><ChevronRight size={20} /></button>
        </div>
        <button type="button" onClick={() => keTanggal(hariIni)}>Hari ini</button>
      </div>
      <div className="kal-filter" role="group" aria-label="Tampilkan">
        {tipe.map((t) => <button type="button" key={t} aria-pressed={!sembunyi.has(t)} className={`kal-chip ${t}`} onClick={() => setSembunyi((s) => { const n = new Set(s); if (!n.delete(t)) n.add(t); return n; })}><i />{TIPE_KALENDER[t]}</button>)}
      </div>
      {error && <p className="error" role="alert">{error} <button type="button" onClick={() => setUlang((u) => u + 1)}>Coba lagi</button></p>}
      <div className="kal-isi">
        <div className="kal-grid" aria-busy={items === null}>
          {HARI.map((h) => <div key={h} className="kal-hari" aria-hidden><span>{h.slice(0, 3)}</span></div>)}
          {hari.map((d) => {
            const es = per.get(d) ?? [];
            return (
              <button type="button" key={d} className={'kal-sel' + (d.slice(0, 7) !== bulan ? ' luar' : '') + (d === hariIni ? ' ini' : '') + (liburDi(d) ? ' libur' : '')}
                aria-pressed={d === pilih} aria-label={`${tanggalPanjang(d)}${liburDi(d) ? ', libur' : ''}, ${es.length ? `${es.length} acara` : 'tidak ada acara'}`} onClick={() => keTanggal(d)}>
                <b>{Number(d.slice(8))}</b>
                {es.slice(0, es.length > 3 ? 2 : 3).map((e) => <span key={e.id} className={`kal-ev ${e.tipe}${e.aktif === false || e.libur ? ' redup' : ''}${e.libur ? ' batal' : ''}${e.pengecualian === 'diganti' && !e.libur ? ' ganti' : ''}`} title={e.catatan ?? undefined}>{e.jam ? `${e.jam.slice(0, 5)} ` : ''}{e.judul}</span>)}
                {es.length > 3 && <span className="kal-lagi">+{es.length - 2} lagi</span>}
                {es.length > 0 && <span className="kal-titik" aria-hidden>{[...new Set(es.map((e) => e.tipe))].map((t) => <i key={t} className={t} />)}</span>}
              </button>
            );
          })}
        </div>
        <section className="kal-rinci" aria-live="polite" aria-label="Rincian tanggal">
          <h3>{tanggalPanjang(pilih)}</h3>
          {items !== null && (libur ? <p className="kal-status off">Libur{tipe.includes('kelas') ? ', tidak ada kelas' : ''}</p> : tipe.includes('kelas') && masuk > 0 && <p className="kal-status on">Masuk, {masuk} kelas</p>)}
          {items !== null && dipilih.length === 0 && <p className="muted">Tidak ada acara.</p>}
          <ul>
            {dipilih.map((e) => (
              <li key={e.id} className={`${e.tipe}${e.aktif === false ? ' redup' : ''}${e.libur ? ' batal' : ''}`}>
                <small>{TIPE_KALENDER[e.tipe]}{e.jam ? ` · ${e.jam}` : ''}{e.aktif === false ? ' · disembunyikan' : ''}</small>
                <strong>{e.judul}</strong>
                {e.selesai > e.tanggal && <span>{tanggalPendek(e.tanggal)} s.d. {tanggalPendek(e.selesai)}</span>}
                {e.keterangan && <span>{e.keterangan}</span>}
                {e.libur && <span className="kal-cat">Tidak masuk: {e.libur}</span>}
                {e.catatan && <span className="kal-ganti">{e.catatan}</span>}
                {aksi?.(e)}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
