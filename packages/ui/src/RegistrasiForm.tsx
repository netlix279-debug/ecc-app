import { useEffect, useMemo, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { type PilihanSekolah, type TipeDaftar, ALAMAT_MIN, ASAL_INFO, DOMAIN_EMAIL_SISWA, PASSWORD_MIN_SISWA, PRIVAT, PRIVAT_MAKS_SISWA, PRIVAT_PERTEMUAN, TUJUAN_KURSUS, WALI_HUBUNGAN, batasLahir, isMinor, levelBimbel } from '@ecc/shared';
import Field from './Field';
import IsianSekolah from './IsianSekolah';
import { collectErrors } from './validate';
import JadwalLevel, { type JadwalPublik } from './JadwalLevel';
import PilihMetode from './PilihMetode';
import RingkasanBiaya, { type BiayaResp, type Pick, type PilihanBuku } from './RingkasanBiaya';

export interface RegInfo {
  programs: { id: number; code?: string; name: string }[];
  levels: { id: string; program_id: number; nama: string; /** Level privat: dibayar per paket pertemuan. */ privat?: boolean; /** Memberi pertemuan gratis di Coding. */ dapat_coding?: boolean }[];
  coding_gratis?: { level: string; pertemuan: number } | null;
  biaya_registrasi?: number;
  info_pembayaran?: string;
}
/** Pilihan di formulir yang dibutuhkan isian staf. */
export interface KonteksStaf {
  nama: string; picks: Pick[]; buku: Record<string, PilihanBuku>; errors: Record<string, string>; busy: boolean;
  onBuku: (id: string, p: PilihanBuku) => void; onTipe: (programId: number, tipe: TipeDaftar) => void;
}
/** Isian keputusan staf, ditempatkan di kelompok yang sesuai. Hanya untuk mode staf. */
export interface IsianStaf {
  /** Di bawah program dan levelnya. */
  jadwal: (p: Pick) => ReactNode;
  /** Mengganti rincian biaya pendaftar. */
  biaya: (k: KonteksStaf) => ReactNode;
  /** Sesudah cara bayar: jumlah diterima dan bukti. */
  bayar: (k: KonteksStaf) => ReactNode;
  /** Kolom ringkasan; pesan kesalahan dan tombol simpan ada di bawahnya. */
  ringkasan: (k: KonteksStaf) => ReactNode;
  onPicks: (p: Pick[]) => void;
}
export interface RegistrasiFormProps {
  /**
   * Isian data pendaftar di portal dan web publik harus selalu sama (keputusan pemilik). Mode hanya membedakan cara pakainya:
   * publik = tiga langkah dan password wajib; staf = satu halaman penuh, password boleh menyusul, dan keputusan staf (`isianStaf`) diisi sekaligus karena tidak ada persetujuan sesudahnya.
   */
  mode: 'publik' | 'staf';
  isianStaf?: IsianStaf;
  info: RegInfo;
  /** Kirim ke API. Boleh melempar Error; bila punya `fields` (nama field -> pesan) ditampilkan di bawah input. */
  onSubmit: (body: Record<string, unknown>, k: KonteksStaf) => Promise<void>;
  onCancel?: () => void;
  /** Memuat rincian biaya per program (registrasi, course fee, buku). Bila ada, ringkasan biaya dan pilihan buku ditampilkan. */
  loadBiaya?: (picks: Pick[]) => Promise<BiayaResp>;
  /** Pilihan hari dan jam per level, ditampilkan setelah level dipilih. */
  jadwal?: JadwalPublik[];
  /** Pilihan kolom Sekolah. */
  sekolah?: PilihanSekolah[];
  /** Program yang sudah dipilih sejak halaman depan. */
  programAwal?: number;
  /** Kunci penyimpanan draf di perangkat (kecuali password). Kosong = tidak disimpan. */
  draf?: string;
}

const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');
const STEPS = ['Data diri', 'Program', 'Akun & pembayaran'];
const stepOf = (name: string) => (/^(program|level)/.test(name) ? 1 : /^(email|password|metode|asal_info|tujuan_kursus)$/.test(name) ? 2 : 0);

type PickForm = { program_id: string; level_id: string; tipe: TipeDaftar };
interface Draf { waktu: number; step: number; f: Record<string, string>; picks: PickForm[]; buku: Record<string, PilihanBuku> }
const UMUR_DRAF = 7 * 864e5;
/** Draf yang masih berlaku. Program dan level yang sudah tidak dibuka dibuang supaya pilihannya diisi ulang. */
function bacaDraf(kunci: string | undefined, info: RegInfo): Draf | null {
  if (!kunci) return null;
  try {
    const d = JSON.parse(localStorage.getItem(kunci) ?? 'null') as Draf | null;
    if (!d || Date.now() - d.waktu > UMUR_DRAF) { localStorage.removeItem(kunci); return null; }
    const picks = d.picks.filter((p) => !p.program_id || info.programs.some((x) => String(x.id) === p.program_id))
      .map((p) => {
        const l = info.levels.find((x) => x.id === p.level_id);
        return !l ? { ...p, level_id: '', tipe: 'bulanan' as const } : (p.tipe === PRIVAT) !== !!l.privat ? { ...p, tipe: tipeAwal(info, l.id) } : p;
      });
    const lengkap = picks.length === d.picks.length && picks.every((p) => p.program_id && p.level_id);
    return { ...d, picks: picks.length ? picks : [KOSONG], step: lengkap ? d.step : Math.min(d.step, 1) };
  } catch { return null; }
}
/** Cara bayar saat level baru dipilih. Level privat selalu per paket pertemuan. */
const tipeAwal = (info: RegInfo, levelId: string): TipeDaftar => (info.levels.find((l) => l.id === levelId)?.privat ? PRIVAT : 'bulanan');
const adalah = (info: RegInfo, programId: string, code: string) => info.programs.find((p) => String(p.id) === programId)?.code === code;
/** Level yang bisa dipilih untuk satu program. Level Bimbel mengikuti kelas di data diri. */
const levelUntuk = (info: RegInfo, programId: string, kelas?: string) => {
  const semua = info.levels.filter((l) => String(l.program_id) === programId);
  return adalah(info, programId, 'bimbel') ? levelBimbel(semua, kelas) : semua;
};
/** Level Bimbel yang tidak cocok lagi dengan kelasnya diganti; bila hanya ada satu, langsung dipilihkan. */
const sesuaiKelas = (info: RegInfo, p: PickForm, kelas?: string): PickForm => {
  if (!adalah(info, p.program_id, 'bimbel')) return p;
  const ada = levelUntuk(info, p.program_id, kelas);
  return ada.some((l) => l.id === p.level_id) ? p : { ...p, level_id: ada.length === 1 ? ada[0]!.id : '', tipe: 'bulanan' };
};
/** Siswa baru Coding hampir selalu mulai dari level pertama, jadi langsung dipilihkan dan bisa diganti. */
const levelAwal = (info: RegInfo, programId: string) => (adalah(info, programId, 'coding') ? info.levels.find((l) => String(l.program_id) === programId)?.id ?? '' : '');
const KOSONG: PickForm = { program_id: '', level_id: '', tipe: 'bulanan' };

/** Input password dengan tombol tampilkan/sembunyikan. id, name, dan aria-* dari Field diteruskan ke <input>, bukan ke pembungkus. */
export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="rf-pw">
      <input {...props} type={show ? 'text' : 'password'} />
      <button type="button" className="rf-eye" onClick={() => setShow(!show)} aria-pressed={show}>{show ? 'Sembunyikan' : 'Tampilkan'}</button>
    </div>
  );
}

export default function RegistrasiForm({ mode, info, onSubmit, onCancel, loadBiaya, jadwal, sekolah = [], programAwal, draf, isianStaf }: RegistrasiFormProps) {
  const staf = mode === 'staf';
  const [awal] = useState(() => bacaDraf(draf, info));
  const [pulih, setPulih] = useState(!!awal);
  const [step, setStep] = useState(awal?.step ?? 0);
  const [f, setF] = useState<Record<string, string>>(awal?.f ?? {});
  const idAwal = programAwal && info.programs.some((p) => p.id === programAwal) ? String(programAwal) : '';
  const pilihAwal = { ...KOSONG, program_id: idAwal, level_id: levelAwal(info, idAwal) };
  const [picks, setPicks] = useState<PickForm[]>(() => (awal && awal.picks.some((p) => p.program_id) ? awal.picks : [pilihAwal]).map((p) => sesuaiKelas(info, p, awal?.f.kelas_sekolah)));
  const [metode, setMetode] = useState('');
  const [promosi, setPromosi] = useState(false);
  const [buku, setBuku] = useState<Record<string, PilihanBuku>>(awal?.buku ?? {});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const stepRefs = useRef<(HTMLDivElement | null)[]>([]);
  const formRef = useRef<HTMLFormElement>(null);

  const minor = useMemo(() => isMinor(f.tgl_lahir ?? ''), [f.tgl_lahir]);
  /** Pendaftar dewasa tidak mengisi data wali, jadi nomornya sendiri yang diminta. */
  const dewasa = !!f.tgl_lahir && !minor;
  const set = (k: string) => (e: { target: { value: string } }) => {
    setF({ ...f, [k]: e.target.value });
    if (errors[k]) setErrors({ ...errors, [k]: '' });
  };
  const selesai = useRef(false);
  useEffect(() => {
    if (!draf || selesai.current) return;
    const { password: _p, ...isi } = f;
    if (!Object.values(isi).some(Boolean) && !picks.some((p) => p.level_id)) return;
    try { localStorage.setItem(draf, JSON.stringify({ waktu: Date.now(), step, f: isi, picks, buku } satisfies Draf)); } catch { /* penyimpanan tidak tersedia */ }
  }, [draf, f, picks, buku, step]);
  const hapusDraf = () => { if (draf) try { localStorage.removeItem(draf); } catch { /* abaikan */ } };
  const ulang = () => { hapusDraf(); setF({}); setPicks([KOSONG]); setBuku({}); setErrors({}); setStep(0); setPulih(false); };
  const biaya = info.biaya_registrasi ?? 0;
  const showBayar = staf || biaya > 0 || !!loadBiaya;
  const taken = new Set(picks.map((p) => p.program_id));
  const coding = info.programs.find((p) => p.code === 'coding');
  const focusFirst = () => queueMicrotask(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  const show = (n: number) => staf || step === n;

  const tanpaLevel = (p: PickForm) => !!p.program_id && !levelUntuk(info, p.program_id, f.kelas_sekolah).length;
  const next = () => {
    const errs = collectErrors(stepRefs.current[step] ?? null);
    if (step === 1) picks.forEach((p, i) => { if (tanpaLevel(p)) errs[`program_${i}`] = 'Pilih program lain, atau perbaiki kelasnya di Data diri'; });
    if (Object.keys(errs).length) { setErrors(errs); focusFirst(); return; }
    setErrors({}); setStep(step + 1);
    queueMicrotask(() => formRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!staf && step < 2) return next();
    const errs = collectErrors(formRef.current);
    if (staf) picks.forEach((p, i) => { if (tanpaLevel(p)) errs[`program_${i}`] = 'Pilih program lain, atau perbaiki kelasnya di Data siswa'; });
    if (Object.keys(errs).length) {
      setErrors(errs);
      if (staf) setError(`Masih ada ${Object.keys(errs).length} isian yang perlu diperbaiki.`);
      setStep(Math.min(...Object.keys(errs).map((k) => stepOf(k))));
      focusFirst(); return;
    }
    setErrors({}); setError(''); setBusy(true);
    selesai.current = true; // jangan menyimpan draf lagi selama dan setelah pengiriman
    try {
      const { password, jenis_kelamin: _jk, ...rest } = f; // draf lama masih bisa memuat jenis kelamin
      if (minor) delete rest.hp; // siswa di bawah 18 tahun dihubungi lewat walinya
      await onSubmit({
        ...rest,
        ...(password ? { password } : {}),
        programs: picks.map((p) => ({ program_id: Number(p.program_id), level_id: p.level_id, tipe: p.tipe })),
        ...(metode ? { metode } : {}),
        buku_beli: Object.keys(buku).filter((id) => buku[id] === 'beli'),
        setuju_promosi: promosi,
      }, konteks);
      hapusDraf();
    } catch (err) {
      selesai.current = false;
      const fields = ((err as { fields?: Record<string, string> }).fields) ?? {};
      if (Object.keys(fields).length) {
        // isian tanpa kotak bernama (jadwal, stok buku) tidak punya tempat pesan sendiri, jadi pesannya tampil di dekat tombol
        const lepas = Object.keys(fields).filter((k) => k !== 'programs' && !formRef.current?.querySelector(`[name="${k}"]`));
        setErrors(fields); setError(lepas.map((k) => fields[k]).join(' '));
        setStep(Math.min(...Object.keys(fields).map((k) => stepOf(k))));
        focusFirst();
      } else setError(err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally { setBusy(false); }
  }

  const gantiKelas = (v: { kelas_sekolah: string; sekolah: string }) => {
    setF({ ...f, ...v });
    if (errors.sekolah || errors.kelas_sekolah) setErrors({ ...errors, sekolah: '', kelas_sekolah: '' });
    if (v.kelas_sekolah !== f.kelas_sekolah) setPicks(picks.map((p) => sesuaiKelas(info, p, v.kelas_sekolah)));
  };
  const gantiPick = (i: number, p: PickForm) => { setPicks(picks.map((x, k) => (k === i ? sesuaiKelas(info, p, f.kelas_sekolah) : x))); setErrors({}); };

  const validPicks: Pick[] = picks.filter((p) => p.program_id && p.level_id).map((p) => ({ program_id: Number(p.program_id), level_id: p.level_id, tipe: p.tipe }));
  const kunciPicks = validPicks.map((p) => `${p.program_id}:${p.level_id}`).join(',');
  const onPicks = isianStaf?.onPicks;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { onPicks?.(validPicks); }, [kunciPicks]);
  const onBuku = (id: string, p: PilihanBuku) => setBuku((x) => ({ ...x, [id]: p }));
  const onTipe = (pid: number, tipe: TipeDaftar) => setPicks((x) => x.map((p) => (Number(p.program_id) === pid ? { ...p, tipe } : p)));
  const konteks: KonteksStaf = { nama: f.nama ?? '', picks: validPicks, buku, errors, busy, onBuku, onTipe };
  const adaPlacement = info.programs.filter((p) => info.levels.some((l) => l.program_id === p.id && /^placement/i.test(l.nama))).map((p) => p.name);
  const prog = (id: string) => info.programs.find((p) => String(p.id) === id)?.name ?? '-';
  const lvl = (id: string) => info.levels.find((l) => l.id === id)?.nama ?? '-';

  /** Staf mengisinya tepat setelah data siswa dan wali; di web tetap di langkah terakhir. */
  const akun = (
    <fieldset><legend>Akun untuk masuk</legend>
      <div className="rf-grid">
        <Field label={staf ? 'Email' : 'Email *'} name="email" hint={staf ? `Boleh dikosongkan: otomatis memakai nomor induk, misalnya ecc${new Date().getFullYear()}0001${DOMAIN_EMAIL_SISWA}. Boleh sama dengan kakak atau adiknya.` : 'Boleh sama dengan kakak atau adik yang sudah terdaftar.'} error={errors.email}><input type="email" inputMode="email" required={!staf} value={f.email ?? ''} onChange={set('email')} autoComplete="email" /></Field>
        <Field label={staf ? 'Password akun siswa' : 'Password *'} name="password" hint={staf ? 'Opsional, minimal 8 karakter. Siswa diminta menggantinya saat pertama masuk. Tanpa password, siswa belum bisa login.' : 'Minimal 8 karakter'} error={errors.password}>
          <PasswordInput required={!staf} data-kind="password" data-min={PASSWORD_MIN_SISWA} value={f.password ?? ''} onChange={set('password')} autoComplete="new-password" />
        </Field>
      </div>
    </fieldset>
  );

  return (
    <form ref={formRef} className={staf ? 'rf rf-penuh' : 'rf'} onSubmit={submit} onChange={staf ? () => setError('') : undefined} noValidate>
      {!staf && <ol className="rf-steps" aria-label={`Langkah ${step + 1} dari 3`}>
        {STEPS.map((s, i) => <li key={s} className={i === step ? 'now' : i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}><span>{i < step ? '✓' : i + 1}</span>{s}</li>)}
      </ol>}

      {pulih && <p className="rf-draf" role="status">Isian Anda sebelumnya dipulihkan. Password perlu diisi lagi. <button type="button" className="link" onClick={ulang}>Hapus dan mulai dari awal</button></p>}

      <div ref={(el) => { stepRefs.current[0] = el; }} hidden={!show(0)} className="rf-sec">
        <fieldset><legend>Data siswa</legend>
          <div className="rf-grid">
            <Field label="Nama lengkap *" name="nama" error={errors.nama}><input required data-kind="nama" maxLength={100} value={f.nama ?? ''} onChange={set('nama')} autoComplete="name" /></Field>
            <Field label="Tanggal lahir *" name="tgl_lahir" error={errors.tgl_lahir}><input type="date" data-kind="lahir" {...batasLahir()} required value={f.tgl_lahir ?? ''} onChange={set('tgl_lahir')} autoComplete="bday" /></Field>
            {dewasa && (
              <Field label="No. HP *" name="hp" hint={staf ? 'Nomor untuk menghubungi siswa.' : 'Admin menghubungi Anda lewat nomor ini.'} error={errors.hp}>
                <input type="tel" inputMode="tel" required value={f.hp ?? ''} onChange={set('hp')} autoComplete="tel" placeholder="08xxxxxxxxxx" />
              </Field>
            )}
            <IsianSekolah wajib kelas={f.kelas_sekolah ?? ''} sekolah={f.sekolah ?? ''} daftar={sekolah} errors={errors} onChange={gantiKelas} />
            <Field label="Alamat *" name="alamat" error={errors.alamat}><input required data-min={ALAMAT_MIN} maxLength={300} value={f.alamat ?? ''} onChange={set('alamat')} autoComplete="street-address" /></Field>
          </div>
        </fieldset>
        {minor && (
          <fieldset><legend>Data wali (wajib untuk siswa di bawah 18 tahun)</legend>
            <div className="rf-grid">
              <Field label="Nama wali *" name="wali_nama" error={errors.wali_nama}><input required data-kind="nama" data-label="Nama wali" maxLength={100} value={f.wali_nama ?? ''} onChange={set('wali_nama')} autoComplete="off" /></Field>
              <Field label="No. HP wali *" name="wali_hp" error={errors.wali_hp}><input type="tel" inputMode="tel" required value={f.wali_hp ?? ''} onChange={set('wali_hp')} placeholder="08xxxxxxxxxx" /></Field>
              <Field label="Hubungan dengan siswa *" name="wali_hubungan" error={errors.wali_hubungan}>
                <select required value={f.wali_hubungan ?? ''} onChange={set('wali_hubungan')}><option value="">Pilih</option>{WALI_HUBUNGAN.map((h) => <option key={h} value={h}>{h}</option>)}</select>
              </Field>
            </div>
          </fieldset>
        )}
        {staf && akun}
      </div>

      <div ref={(el) => { stepRefs.current[1] = el; }} hidden={!show(1)} className="rf-sec">
        <fieldset><legend>{staf ? 'Program dan jadwal' : 'Program yang diambil'}</legend>
          {adaPlacement.length > 0 && <p className="hint">Belum tahu level {adaPlacement.join(' atau ')}{staf ? ' siswa' : ' Anda'}? Pilih <strong>Placement Test</strong>; level ditentukan setelah tes penempatan.</p>}
          {picks.map((p, i) => (
            <div className="rf-grid" key={i}>
              <Field label="Program *" name={`program_${i}`} error={i === 0 ? errors.programs ?? errors[`program_${i}`] : errors[`program_${i}`]}>
                <select required value={p.program_id} onChange={(e) => gantiPick(i, { program_id: e.target.value, level_id: levelAwal(info, e.target.value), tipe: 'bulanan' })}>
                  <option value="">Pilih program</option>
                  {info.programs.map((pr) => <option key={pr.id} value={pr.id} disabled={taken.has(String(pr.id)) && p.program_id !== String(pr.id)}>{pr.name}</option>)}
                </select>
              </Field>
              {(() => {
                const bimbel = adalah(info, p.program_id, 'bimbel'), ada = levelUntuk(info, p.program_id, f.kelas_sekolah);
                if (bimbel && !ada.length) return <p className="rf-level">Belum ada level {prog(p.program_id)} untuk {f.kelas_sekolah || 'kelas ini'}. Pilih program lain, atau {staf ? 'perbaiki kelasnya di Data siswa' : 'kembali ke Data diri'} bila kelasnya salah.</p>;
                if (bimbel && ada.length === 1) return <p className="rf-level">Level <strong>{ada[0]!.nama}</strong>, mengikuti kelas di {staf ? 'Data siswa' : 'Data diri'}.</p>;
                return (
                  <Field label="Level *" name={`level_${i}`} hint={p.tipe === PRIVAT ? `Untuk 1-${PRIVAT_MAKS_SISWA} siswa, dibayar di muka untuk ${PRIVAT_PERTEMUAN} pertemuan. Hari dan jamnya disepakati dengan admin.` : undefined} error={errors[`level_${i}`]}>
                    <select required disabled={!p.program_id} value={p.level_id} onChange={(e) => gantiPick(i, { ...p, level_id: e.target.value, tipe: tipeAwal(info, e.target.value) })}>
                      <option value="">Pilih level</option>
                      {ada.map((l) => <option key={l.id} value={l.id}>{l.nama}</option>)}
                    </select>
                  </Field>
                );
              })()}
              {info.coding_gratis && info.levels.find((l) => l.id === p.level_id)?.dapat_coding && (
                <p className="rf-gratis">Termasuk gratis {info.coding_gratis.pertemuan} pertemuan {info.coding_gratis.level}.
                  {coding && !taken.has(String(coding.id)) && <> <button type="button" className="link" onClick={() => setPicks([...picks, { ...KOSONG, program_id: String(coding.id), level_id: levelAwal(info, String(coding.id)) }])}>Ikut {coding.name}</button></>}</p>
              )}
              {isianStaf && p.program_id && p.level_id && !/^placement/i.test(lvl(p.level_id)) && <div className="rf-jadwal">{isianStaf.jadwal({ program_id: Number(p.program_id), level_id: p.level_id, tipe: p.tipe })}</div>}
              {!staf && jadwal && p.level_id && p.tipe !== PRIVAT && !/^placement/i.test(lvl(p.level_id)) && (() => {
                const j = jadwal.filter((x) => x.level_id === p.level_id);
                return <div className="rf-jadwal"><strong>Pilihan jadwal {lvl(p.level_id)}</strong>{j.length ? <><JadwalLevel jadwal={j} /><small className="hint">Jadwal dipilihkan admin saat pendaftaran disetujui.</small></> : <small className="hint">Jadwal kelas ini belum dibuka. Jadwalnya ditentukan admin nanti.</small>}</div>;
              })()}
              {picks.length > 1 && <button type="button" className="link" onClick={() => setPicks(picks.filter((_, k) => k !== i))}>Hapus program ini</button>}
            </div>
          ))}
          {picks.length < Math.min(3, info.programs.length) && <button type="button" className="link" onClick={() => setPicks([...picks, KOSONG])}>Tambah program lain</button>}
        </fieldset>
      </div>

      <div ref={(el) => { stepRefs.current[2] = el; }} hidden={!show(2)} className="rf-sec">
        {!staf && akun}
        {showBayar && (
          <fieldset><legend>{loadBiaya || staf ? 'Biaya dan pembayaran' : 'Pembayaran registrasi'}</legend>
            {isianStaf ? isianStaf.biaya(konteks) : loadBiaya && <RingkasanBiaya picks={validPicks} loadBiaya={loadBiaya} buku={buku} onBuku={onBuku} onTipe={onTipe} />}
            {!staf && !loadBiaya && <p>Biaya registrasi: <strong>{biaya > 0 ? rp(biaya) : 'Gratis'}</strong>.</p>}
            <PilihMetode value={metode} onChange={(m) => { setMetode(m); setErrors((x) => ({ ...x, metode: '' })); }} label="Cara bayar *" error={errors.metode} />
            {!staf && metode === 'tunai' && <p className="info-tunai">Bayar di kantor ECC dan sebutkan kode pendaftaran Anda. Admin mencatat pembayarannya.</p>}
            {!staf && metode && metode !== 'tunai' && <p className="info-tunai">Nomor rekening atau QRIS dan tempat mengunggah bukti tampil setelah pendaftaran dikirim.</p>}
            {isianStaf?.bayar(konteks)}
          </fieldset>
        )}
        <fieldset><legend>Survey dan info promo</legend>
          <div className="rf-grid">
            <Field label="Tahu ECC dari mana" name="asal_info" error={errors.asal_info}><select value={f.asal_info ?? ''} onChange={set('asal_info')}><option value="">Belum diisi</option>{ASAL_INFO.map((x) => <option key={x} value={x}>{x}</option>)}</select></Field>
            <Field label="Tujuan kursus" name="tujuan_kursus" error={errors.tujuan_kursus}><select value={f.tujuan_kursus ?? ''} onChange={set('tujuan_kursus')}><option value="">Belum diisi</option>{TUJUAN_KURSUS.map((x) => <option key={x} value={x}>{x}</option>)}</select></Field>
          </div>
          <label className="rf-check"><input type="checkbox" name="setuju_promosi" checked={promosi} onChange={(e) => setPromosi(e.target.checked)} />
            <span>{staf ? 'Siswa bersedia menerima info program dan promo ECC. Boleh dikosongkan dan bisa dihentikan kapan saja.' : 'Saya bersedia menerima info program dan promo ECC. Boleh dikosongkan dan bisa dihentikan kapan saja.'}</span></label>
        </fieldset>
      </div>

      {staf && (
        <aside className="rf-samping">
          {isianStaf?.ringkasan(konteks)}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="rf-actions">
            <button type="submit" className="primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan pendaftaran'}</button>
            {onCancel && <button type="button" disabled={busy} onClick={onCancel}>Batal</button>}
          </div>
        </aside>
      )}
      {!staf && error && <p className="error" role="alert">{error}</p>}
      {!staf && <div className="rf-actions">
        {draf && <small className="hint rf-simpan">Isian tersimpan di perangkat ini, kecuali password.</small>}
        {step > 0 && <button type="button" onClick={() => { setErrors({}); setStep(step - 1); }}>Kembali</button>}
        {onCancel && <button type="button" onClick={onCancel}>Batal</button>}
        {step < 2
          ? <button type="submit" className="primary">Lanjut</button>
          : <button type="submit" className="primary" disabled={busy}>{busy ? 'Mengirim…' : 'Kirim pendaftaran'}</button>}
      </div>}
    </form>
  );
}
