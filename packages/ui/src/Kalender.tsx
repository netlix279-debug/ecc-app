import { ChevronLeft, ChevronRight } from 'lucide-react';
import InputTanggal from './InputTanggal';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';

export type TipeKalender = 'libur' | 'kegiatan' | 'kelas' | 'ujian' | 'tryout';
const JENIS: Record<TipeKalender, string> = { libur: 'Libur, tidak ada kelas', kegiatan: 'Kegiatan', kelas: 'Kelas', ujian: 'Ujian', tryout: 'Try out' };
const titik = (jam?: string | null) => (jam ? jam.replace(/:/g, '.') : '');
export interface EntriKalender {
  id: string; tipe: TipeKalender; tanggal: string; selesai: string; judul: string; keterangan: string | null; jam?: string;
  audiens?: 'siswa' | 'staf'; aktif?: boolean;
  /** khusus kelas: nama libur yang meniadakan pertemuan ini */
  libur?: string | null;
  /** khusus kelas: `kunci` sama untuk semua pertemuan satu kelas, misalnya Senin dan Kamis */
  kunci?: string; program?: { kode: string; nama: string }; level?: string; guru?: string; ruang?: string;
  /** khusus kelas: jadwalnya, dan keterangan guru pengganti sesuai siapa yang melihat */
  jadwal_id?: string; catatan?: string | null; pengecualian?: 'diganti' | 'ditiadakan' | null;
  /** khusus kelas privat: tanggal penggantinya bila dijadwal ulang, atau tanggal lama yang digantikan pertemuan ini */
  privat?: boolean; dipindah?: string | null; pengganti_dari?: string | null;
  /** khusus ujian dan try out di akun siswa */
  terdaftar?: boolean | null;
}

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const HARI = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const HARI_DIMUAT = 42; // minggu yang tampil ditambah lima minggu berikutnya, untuk daftar libur dan kegiatan

// tanggal dihitung sebagai UTC supaya tidak bergeser oleh zona waktu perangkat
const geser = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const hariKe = (iso: string) => (new Date(iso).getUTCDay() + 6) % 7; // 0 = Senin
export const hariIniWib = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
export const tanggalPanjang = (iso: string) => `${HARI[hariKe(iso)]}, ${Number(iso.slice(8))} ${BULAN[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const pendek = (iso: string, tahun = false) => `${Number(iso.slice(8))} ${BULAN[Number(iso.slice(5, 7)) - 1]!.slice(0, 3)}${tahun ? ` ${iso.slice(0, 4)}` : ''}`;
const isTanggal = (s?: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const daftarKata = (x: string[]) => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} dan ${x[x.length - 1]}`);
const labelLibur = (judul: string) => (/^libur/i.test(judul) ? judul : `Libur: ${judul}`);
const unik = (x: (string | undefined)[]) => [...new Set(x.filter((v): v is string => !!v))];

const namaLevel = (e: EntriKalender) => `${e.level}${e.privat ? ' (privat)' : ''}`;
/** Keterangan jadwal ulang; pertemuan lama yang ditiadakan sudah dijelaskan oleh `libur`. */
const ketUlang = (e: EntriKalender) => (e.pengganti_dari ? `Pengganti ${HARI[hariKe(e.pengganti_dari)]} ${pendek(e.pengganti_dari)}` : e.dipindah && !e.libur ? `Yang tidak hadir diganti ${HARI[hariKe(e.dipindah)]} ${pendek(e.dipindah)}` : '');

/**
 * Kalender mingguan: kolom = hari, baris = jam kelas, warna = program. Klik satu kelas untuk menyalakan semua pertemuannya.
 * `perKelas` menambah tombol ke tampilan satu baris per kelas; `aksi` menambah tombol pada libur, kegiatan (mis. Ubah), dan pertemuan kelas yang dipilih.
 */
export default function Kalender({ muat, awal, versi = 0, perKelas = false, tanpaKelas = false, bukaKelas = false, aksi, onTanggal }: {
  muat: (dari: string, sampai: string) => Promise<EntriKalender[]>; awal?: string | null; versi?: number; perKelas?: boolean;
  /** peran tanpa akses jadwal: papan kelas tidak ditampilkan, hanya libur dan kegiatan */
  tanpaKelas?: boolean;
  /** di HP, yang hanya menampilkan satu hari, langsung membuka hari terdekat yang ada kelasnya */
  bukaKelas?: boolean;
  aksi?: (e: EntriKalender) => ReactNode; onTanggal?: (iso: string) => void;
}) {
  const hariIni = hariIniWib();
  const [tgl, setTgl] = useState(isTanggal(awal) ? awal : hariIni);
  const [items, setItems] = useState<EntriKalender[] | null>(null);
  const [error, setError] = useState('');
  const [ulang, setUlang] = useState(0);
  const [program, setProgram] = useState('');
  const [guru, setGuru] = useState('');
  const [terpilih, setTerpilih] = useState('');
  const [mode, setMode] = useState<'papan' | 'kelas'>('papan');
  const dibuka = useRef(false);
  const muatRef = useRef(muat); muatRef.current = muat;

  const senin = geser(tgl, -hariKe(tgl));
  const minggu = geser(senin, 6);
  const sampai = geser(senin, HARI_DIMUAT - 1);
  useEffect(() => {
    let hidup = true;
    setError('');
    muatRef.current(senin, sampai).then((x) => {
      if (!hidup) return;
      setItems(x);
      const cari = bukaKelas && !dibuka.current && !isTanggal(awal) && window.matchMedia('(max-width: 800px)').matches;
      dibuka.current = true;
      const dekat = cari ? x.filter((e) => e.tipe === 'kelas' && !e.libur && e.tanggal >= hariIni).map((e) => e.tanggal).sort()[0] : undefined;
      if (dekat) setTgl(dekat);
    }).catch((e) => { if (hidup) { setItems([]); setError(e instanceof Error ? e.message : 'Kalender gagal dimuat.'); } });
    return () => { hidup = false; };
  }, [senin, sampai, versi, ulang]);
  useEffect(() => { onTanggal?.(tgl); }, [tgl]);

  const semua = items ?? [];
  const semuaKelas = useMemo(() => (items ?? []).filter((e) => e.tipe === 'kelas'), [items]);
  const acara = semua.filter((e) => e.tipe !== 'kelas' && e.selesai >= senin && e.tanggal <= sampai).sort((a, b) => a.tanggal.localeCompare(b.tanggal) || (a.jam ?? '').localeCompare(b.jam ?? ''));
  const adaUjian = acara.some((e) => e.tipe === 'ujian' || e.tipe === 'tryout');
  const programs = useMemo(() => [...new Map(semuaKelas.map((e) => [e.program?.kode ?? '', e.program?.nama ?? ''])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [semuaKelas]);
  const gurus = useMemo(() => unik([...semuaKelas.map((e) => e.guru), guru]).sort((a, b) => a.localeCompare(b)), [semuaKelas, guru]);
  // pilihan yang tidak ada lagi di rentang ini diabaikan supaya papan tidak kosong tanpa sebab yang terlihat
  const programAktif = programs.some(([k]) => k === program) ? program : '';

  const kelas = semuaKelas.filter((e) => e.tanggal >= senin && e.tanggal <= minggu && (!programAktif || e.program?.kode === programAktif) && (!guru || e.guru === guru));
  const acaraDi = (d: string) => acara.filter((e) => e.aktif !== false && e.tanggal <= d && e.selesai >= d);
  const hari = Array.from({ length: 7 }, (_, i) => geser(senin, i))
    .filter((d, i) => i < 6 || d === tgl || d === hariIni || semuaKelas.some((e) => e.tanggal === d) || acaraDi(d).length > 0) // Minggu hanya bila ada isinya
    .map((d) => {
      const a = acaraDi(d);
      return { d, nama: HARI[hariKe(d)]!, libur: a.filter((e) => e.tipe === 'libur').map((e) => e.judul).join(', '), kegiatan: a.filter((e) => e.tipe !== 'libur').map((e) => (e.jam ? `${e.judul} ${titik(e.jam.slice(0, 5))}` : e.judul)).join(', '), jumlah: kelas.filter((e) => e.tanggal === d).length };
    });
  const jam = unik(kelas.map((e) => e.jam)).sort();
  const pertemuan = kelas.filter((e) => e.kunci === terpilih);
  const pil = pertemuan[0];
  const dipilih = hari.find((h) => h.d === tgl)!;
  const klik = (e: EntriKalender) => setTerpilih((k) => (k === e.kunci ? '' : e.kunci ?? ''));

  const kartu = (e: EntriKalender, diTabel = false) => (
    <button type="button" key={e.id} className={`kal-kartu p-${e.program?.kode}${e.libur ? ' batal' : ''}`} aria-pressed={!!terpilih && e.kunci === terpilih} onClick={() => klik(e)}
      aria-label={`${namaLevel(e)}, ${e.program?.nama}, ${e.guru}, ${HARI[hariKe(e.tanggal)]} ${pendek(e.tanggal)}, ${e.jam}, ruang ${e.ruang}${e.libur ? `, tidak masuk: ${e.libur}` : ''}${e.catatan ? `, ${e.catatan}` : ''}${ketUlang(e) ? `, ${ketUlang(e)}` : ''}`}>
      {diTabel ? <><span className="kal-hp">{HARI[hariKe(e.tanggal)]} {pendek(e.tanggal)}</span><strong>{e.jam}</strong><span>Ruang {e.ruang}</span></> : <><strong>{namaLevel(e)}</strong><span>{e.guru}, <span className="kal-ruang">{e.ruang}</span></span></>}
      {e.libur ? <span className="kal-cat">{e.dipindah ? 'Dijadwal ulang' : 'Tidak masuk'}</span> : e.pengganti_dari ? <span className="kal-ganti">{ketUlang(e)}</span> : e.pengecualian === 'diganti' && e.catatan && <span className="kal-ganti">{e.catatan}</span>}
    </button>
  );
  const kepala = (kiri: string) => (
    <div className="kal-baris kal-kepala">
      <div className="kal-nama">{kiri}</div>
      {hari.map((h) => (
        <button type="button" key={h.d} className={'kal-hari' + (h.d === tgl ? ' pilih' : '') + (h.d === hariIni ? ' ini' : '') + (h.libur ? ' libur' : '')} aria-pressed={h.d === tgl}
          aria-label={`${h.nama} ${pendek(h.d)}, ${h.libur ? `libur: ${h.libur}` : `${h.jumlah} kelas`}${h.kegiatan ? `, kegiatan: ${h.kegiatan}` : ''}`} onClick={() => setTgl(h.d)}>
          <b className="kal-hp">{h.nama.slice(0, 3)}</b>
          <strong><span className="kal-ket">{h.nama} </span>{Number(h.d.slice(8))}</strong>
          <i className={'kal-hp' + (h.jumlah ? ' ada' : '')} aria-hidden />
          {items !== null && <span className="kal-ket">{h.libur ? labelLibur(h.libur) : `${h.jumlah} kelas`}</span>}
          {h.kegiatan && <em>{h.kegiatan}</em>}
        </button>
      ))}
    </div>
  );
  const kosong = items === null ? 'Memuat jadwal...' : error ? '' : 'Tidak ada kelas pada minggu ini.';

  const papan = (
    <div className="kal-papan">
      {kepala('')}
      {dipilih.libur && <p className="kal-status libur kal-hp">{labelLibur(dipilih.libur)}</p>}
      {dipilih.kegiatan && <p className="kal-status kal-hp">{dipilih.kegiatan}</p>}
      {jam.map((j) => (
        <div key={j} className={'kal-baris kal-isi' + (kelas.some((e) => e.jam === j && e.tanggal === tgl) ? '' : ' sepi')}>
          <div className="kal-jam">{j.split('-')[0]}<small>{j.split('-')[1]}</small></div>
          {hari.map((h) => <div key={h.d} className={'kal-sel' + (h.d === tgl ? ' pilih' : '') + (h.libur ? ' libur' : '')}>{kelas.filter((e) => e.jam === j && e.tanggal === h.d).map((e) => kartu(e))}</div>)}
        </div>
      ))}
      {jam.length === 0 ? kosong && <p className="kal-kosong">{kosong}</p> : dipilih.jumlah === 0 && <p className="kal-kosong kal-hp">Tidak ada kelas pada hari ini.</p>}
    </div>
  );
  const tabel = () => {
    const baris = [...new Map(kelas.map((e) => [e.kunci, e])).values()].sort((a, b) => a.tanggal.localeCompare(b.tanggal) || (a.jam ?? '').localeCompare(b.jam ?? ''));
    return (
      <div className="kal-tabel">
        {kepala('Kelas dan guru')}
        {programs.filter(([k]) => baris.some((b) => b.program?.kode === k)).map(([kode, nama]) => (
          <div key={kode} className={`p-${kode}`}>
            <div className="kal-grup">{nama}</div>
            {baris.filter((b) => b.program?.kode === kode).map((b) => (
              <div key={b.kunci} className="kal-baris kal-isi">
                <div className="kal-nama"><strong>{namaLevel(b)}</strong>{b.guru}</div>
                {hari.map((h) => { const es = kelas.filter((e) => e.kunci === b.kunci && e.tanggal === h.d); return <div key={h.d} className={'kal-sel' + (es.length ? '' : ' kosong') + (h.libur ? ' libur' : '')}>{es.map((e) => kartu(e, true))}</div>; })}
              </div>
            ))}
          </div>
        ))}
        {baris.length === 0 && kosong && <p className="kal-kosong">{kosong}</p>}
      </div>
    );
  };

  return (
    <div className="kal">
      <div className="kal-head">
        <div className="kal-nav">
          <button type="button" className="icon-btn" aria-label="Minggu sebelumnya" onClick={() => setTgl(geser(tgl, -7))}><ChevronLeft size={20} /></button>
          <h2 aria-live="polite">{pendek(senin, senin.slice(0, 4) !== minggu.slice(0, 4))} - {pendek(minggu, true)}</h2>
          <button type="button" className="icon-btn" aria-label="Minggu berikutnya" onClick={() => setTgl(geser(tgl, 7))}><ChevronRight size={20} /></button>
        </div>
        <div className="kal-ke">
          <InputTanggal aria-label="Buka tanggal" value={tgl} onChange={(e) => isTanggal(e.target.value) && e.target.value >= '2000-01-01' && setTgl(e.target.value)} />
          <button type="button" onClick={() => setTgl(hariIni)}>Hari ini</button>
        </div>
      </div>
      {!tanpaKelas && (programs.length > 1 || gurus.length > 1 || perKelas) && (
        <div className="kal-filter">
          {programs.length > 1 && [['', 'Semua'] as const, ...programs].map(([kode, nama]) => <button type="button" key={kode} className={`kal-chip p-${kode}`} aria-pressed={programAktif === kode} onClick={() => setProgram(kode)}>{kode && <i />}{nama}</button>)}
          {gurus.length > 1 && <label>Guru <select value={guru} onChange={(e) => setGuru(e.target.value)}><option value="">Semua guru</option>{gurus.map((g) => <option key={g}>{g}</option>)}</select></label>}
          {perKelas && <div className="kal-mode" role="group" aria-label="Tampilan"><button type="button" aria-pressed={mode === 'papan'} onClick={() => setMode('papan')}>Papan mingguan</button><button type="button" aria-pressed={mode === 'kelas'} onClick={() => setMode('kelas')}>Per kelas</button></div>}
        </div>
      )}
      {error && <p className="error" role="alert">{error} <button type="button" onClick={() => setUlang((u) => u + 1)}>Coba lagi</button></p>}
      {kelas.length > 0 && (
        <div className={`kal-pilih p-${pil?.program?.kode}`} aria-live="polite">
          {pil ? <>
            <strong>{namaLevel(pil)}</strong><span>{pil.program?.nama}</span><span>{pil.guru}</span><b>{daftarKata(unik(pertemuan.map((e) => HARI[hariKe(e.tanggal)])))}, {pil.jam}</b>
            <button type="button" onClick={() => setTerpilih('')}>Tutup</button>
            <ul>{pertemuan.map((e) => <li key={e.id}><span>{HARI[hariKe(e.tanggal)]} {pendek(e.tanggal)}, ruang {e.ruang}</span>{e.libur && <span className="kal-cat">Tidak masuk: {e.libur}</span>}{ketUlang(e) && <span className="kal-ganti">{ketUlang(e)}</span>}{e.catatan && <span className="kal-ganti">{e.catatan}</span>}{aksi?.(e)}</li>)}</ul>
          </>
            : <span className="muted">Klik satu kelas untuk melihat semua pertemuannya dalam minggu ini.</span>}
        </div>
      )}
      {!tanpaKelas && <div className="kal-gulir" style={{ '--n': hari.length } as CSSProperties} aria-busy={items === null}>{mode === 'papan' ? papan : tabel()}</div>}
      {items !== null && !error && (
        <section className="kal-acara">
          <h3>{adaUjian ? 'Libur, kegiatan, dan ujian' : 'Libur dan kegiatan'} sampai {pendek(sampai, true)}</h3>
          {acara.length === 0 && <p className="muted">Belum ada libur atau kegiatan.</p>}
          <ul>
            {acara.map((e) => (
              <li key={e.id} className={`${e.tipe}${e.aktif === false ? ' redup' : ''}`}>
                <button type="button" className="kal-tgl" onClick={() => setTgl(e.tanggal)}>{e.selesai > e.tanggal ? `${pendek(e.tanggal)} - ${pendek(e.selesai, true)}` : pendek(e.tanggal, true)}</button>
                <div><strong>{e.judul}</strong><p>{JENIS[e.tipe]}{e.jam ? `, ${titik(e.jam)}` : ''}{e.aktif === false ? ', disembunyikan' : ''}{e.keterangan ? `. ${e.keterangan}` : ''}{e.terdaftar === true ? '. Anda terdaftar' : e.terdaftar === false ? '. Anda belum mendaftar' : ''}</p></div>
                {aksi?.(e)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
