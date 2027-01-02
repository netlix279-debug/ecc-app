import { hargaCourseFee, InputRupiah, rupiah as rp, totalBiaya, type BarisUang, type BiayaResp, type BiayaPick, type PilihanBuku } from '@ecc/ui';
import { PRIVAT, tandaPrivat, TIPE_LABEL } from '@ecc/shared';
import Field from './Field';
import PilihJadwal, { type OpsiJadwal } from './PilihJadwal';

/*
 * Isian yang diputuskan staf saat siswa diterima: jadwal, bulan pertama, diskon, buku gratis, dan uang yang diterima.
 * Dipakai persetujuan pendaftaran dari web (ApprovePanel) dan halaman pendaftaran di portal (DaftarBaru), supaya aturannya sama.
 */
export type ItemDaftar = BiayaResp['items'][number] & { jadwal: OpsiJadwal[] };
export interface DataDaftar extends BiayaResp { items: ItemDaftar[] }
export interface Keputusan {
  /** YYYY-MM; kosong = ikut server. */
  periode: string;
  diskon: Record<number, { nominal: string; alasan: string }>;
  alasanBuku: string;
  jadwal: Record<number, string[]>;
  nanti: Record<number, boolean>;
  /** null = belum diisi, 'total' = selalu sama dengan totalnya. */
  dibayar: string | null;
}
export const KEPUTUSAN_KOSONG: Keputusan = { periode: '', diskon: {}, alasanBuku: '', jadwal: {}, nanti: {}, dibayar: null };
type Ubah = (k: Partial<Keputusan>) => void;

const tipeDari = (i: ItemDaftar, picks: BiayaPick[]) => picks.find((p) => p.program_id === i.program_id)?.tipe ?? 'bulanan';
const bisaDiskon = (i: ItemDaftar, picks: BiayaPick[]) => !i.placement && !i.pertemuan_gratis && tipeDari(i, picks) === 'bulanan';

/** Total dan hal yang wajib diisi menurut pilihan saat ini. `registrasi` = biaya registrasi setelah pembebasan. */
export function hitung(d: DataDaftar, picks: BiayaPick[], buku: Record<string, PilihanBuku>, k: Keputusan, registrasi: number) {
  const potongan = d.items.reduce((s, i) => s + (bisaDiskon(i, picks) ? Math.min(hargaCourseFee(i) ?? 0, Number(k.diskon[i.program_id]?.nominal) || 0) : 0), 0);
  return { total: totalBiaya(d, picks, buku, registrasi) - potongan, potongan, adaGratis: d.items.some((i) => i.buku.some((b) => buku[b.id] === 'gratis')) };
}
/** Rincian tagihan untuk popup konfirmasi: registrasi, biaya kursus, diskon, dan buku. `registrasi` null = tidak ditagih di sini. */
export function barisTagihan(d: DataDaftar, picks: BiayaPick[], buku: Record<string, PilihanBuku>, k: Keputusan, registrasi: number | null): BarisUang[] {
  return [
    registrasi !== null && ['Biaya registrasi', registrasi ? rp(registrasi) : 'Gratis'],
    ...d.items.flatMap((i): BarisUang[] => {
      const tipe = tipeDari(i, picks), harga = hargaCourseFee(i, tipe), diskon = bisaDiskon(i, picks) ? Math.min(harga ?? 0, Number(k.diskon[i.program_id]?.nominal) || 0) : 0;
      return [
        i.placement ? [`${i.program}, Placement Test`, 'Ditagih setelah tes'] : i.pertemuan_gratis ? [`${i.program} - ${i.level}`, `Gratis ${i.pertemuan_gratis} pertemuan`] : [`${i.program} - ${i.level}, ${TIPE_LABEL[tipe]}`, harga === null ? 'Tarif belum diatur' : rp(harga)],
        diskon > 0 && [`Diskon ${i.program}`, `-${rp(diskon)}`],
        ...i.buku.filter((b) => buku[b.id] === 'beli' || buku[b.id] === 'gratis').map((b): BarisUang => [`Buku ${b.judul}`, buku[b.id] === 'gratis' ? 'Gratis' : rp(b.harga)]),
      ];
    }),
  ];
}
const jadwalDipilih = (i: ItemDaftar, k: Keputusan) => (k.nanti[i.program_id] ? [] : (k.jadwal[i.program_id] ?? []).filter((id) => i.jadwal.some((j) => j.id === id)));

/** Program yang jadwalnya ada tetapi belum dipilih dan belum ditandai "Tentukan nanti". */
export const jadwalKurang = (d: DataDaftar, k: Keputusan) => {
  const i = d.items.find((x) => x.jadwal.length > 0 && !k.nanti[x.program_id] && !jadwalDipilih(x, k).length);
  return i ? `Pilih jadwal ${i.program} ${i.level}, atau centang "Tentukan nanti".` : '';
};

/** Isi permintaan ke API, sama untuk menyetujui dan mendaftarkan langsung. */
export function isiKeputusan(d: DataDaftar, picks: BiayaPick[], buku: Record<string, PilihanBuku>, k: Keputusan, dibayar: number) {
  const { adaGratis } = hitung(d, picks, buku, k, 0);
  return {
    ...(k.periode ? { periode: k.periode } : {}),
    jadwal: d.items.map((i) => ({ program_id: i.program_id, jadwal_ids: jadwalDipilih(i, k) })),
    buku: Object.entries(buku).filter(([id]) => d.items.some((i) => i.buku.some((b) => b.id === id))).map(([buku_id, pilihan]) => ({ buku_id, pilihan })),
    buku_alasan: adaGratis ? k.alasanBuku.trim() : undefined,
    dibayar,
    diskon: d.items.filter((i) => bisaDiskon(i, picks) && Number(k.diskon[i.program_id]?.nominal) > 0).map((i) => ({ program_id: i.program_id, nominal: Number(k.diskon[i.program_id]!.nominal), alasan: k.diskon[i.program_id]!.alasan })),
  };
}

export function JadwalProgram({ i, privat, k, ubah }: { i: ItemDaftar; privat: boolean; k: Keputusan; ubah: Ubah }) {
  const id = i.program_id;
  return (
    <>
      <strong>{i.program} - {i.level}{tandaPrivat(privat, i.level) && ' (kelas privat)'}</strong>
      {i.jadwal.length === 0 ? <p className="muted">{privat ? 'Belum ada jadwal untuk level ini. Buat jadwalnya di menu Jadwal sesuai kesepakatan, lalu pilih di data siswa.' : 'Belum ada jadwal aktif untuk level ini. Jadwal bisa dipilih nanti di data siswa.'}</p> : (
        <>
          {!k.nanti[id] && <PilihJadwal opsi={i.jadwal} dipilih={k.jadwal[id] ?? []} onChange={(ids) => ubah({ jadwal: { ...k.jadwal, [id]: ids } })} />}
          <label className="check"><input type="checkbox" checked={!!k.nanti[id]} onChange={(e) => ubah({ nanti: { ...k.nanti, [id]: e.target.checked } })} />Tentukan nanti</label>
        </>
      )}
    </>
  );
}

/** Alasan buku gratis, bulan biaya kursus pertama, dan diskon per program. */
export function PutusanBiaya({ d, picks, buku, k, ubah, canDiskon, errors = {} }: {
  d: DataDaftar; picks: BiayaPick[]; buku: Record<string, PilihanBuku>; k: Keputusan; ubah: Ubah; canDiskon: boolean; errors?: Record<string, string>;
}) {
  const diskon = (id: number, x: Partial<{ nominal: string; alasan: string }>) => ubah({ diskon: { ...k.diskon, [id]: { ...(k.diskon[id] ?? { nominal: '', alasan: '' }), ...x } } });
  return (
    <>
      {hitung(d, picks, buku, k, 0).adaGratis && (
        <Field label="Alasan buku digratiskan" name="buku_alasan" hint="Hanya terlihat oleh staf, tidak oleh siswa." error={errors.buku_alasan}><input maxLength={200} required value={k.alasanBuku} onChange={(e) => ubah({ alasanBuku: e.target.value })} /></Field>
      )}
      {d.items.some((i) => !i.placement && tipeDari(i, picks) !== PRIVAT) && <Field label="Bulan biaya kursus pertama" name="periode" hint="Otomatis: lewat tanggal 25 berarti bulan depan. Ubah bila perlu." error={errors.periode}>
        <input type="month" required value={k.periode || d.periode.slice(0, 7)} onChange={(e) => ubah({ periode: e.target.value })} />
      </Field>}
      {canDiskon && d.items.some((i) => tipeDari(i, picks) !== 'bulanan') && <p className="muted">Harga paket dan kelas privat tidak mendapat diskon manual.</p>}
      {canDiskon && d.items.filter((i) => bisaDiskon(i, picks)).map((i) => (
        <div key={i.program_id} className="grid2">
          <Field label={`Diskon biaya kursus ${i.program} (Rp per bulan)`} name={`diskon${i.program_id}`} hint="Berlaku untuk semua tagihan bulanan berikutnya, tidak untuk paket" error={errors[`diskon${i.program_id}`]}>
            <InputRupiah max={hargaCourseFee(i) ?? undefined} value={k.diskon[i.program_id]?.nominal ?? ''} onChange={(nominal) => diskon(i.program_id, { nominal })} />
          </Field>
          <Field label="Alasan diskon" name={`alasan${i.program_id}`} hint="Hanya terlihat oleh staf, tidak oleh siswa." error={errors[`alasan${i.program_id}`]}>
            <input maxLength={200} required={Number(k.diskon[i.program_id]?.nominal) > 0} value={k.diskon[i.program_id]?.alasan ?? ''} onChange={(e) => diskon(i.program_id, { alasan: e.target.value })} />
          </Field>
        </div>
      ))}
    </>
  );
}
