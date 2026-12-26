import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type KeyboardEvent, type SelectHTMLAttributes } from 'react';
import { KELAS_SEKOLAH, TIDAK_SEKOLAH, cariSekolah, jenjangKelas, kelasKini, kunciSekolah, type PilihanSekolah } from '@ecc/shared';
import Field from './Field';

/** Pilihan kelas. Tulisan lama yang tidak ada di pilihan tetap tampil supaya tidak hilang saat data lain diubah. */
function PilihKelas({ value, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { value: string }) {
  const kelompok = KELAS_SEKOLAH.filter((k) => k.kelas.length > 1), satuan = KELAS_SEKOLAH.filter((k) => k.kelas.length === 1).flatMap((k) => k.kelas);
  return (
    <select {...props} value={value}>
      <option value="">{props.required ? 'Pilih kelas' : 'Belum diisi'}</option>
      {value && !jenjangKelas(value) && <option value={value}>{value}</option>}
      <option value="TK">TK</option>
      {kelompok.map((k) => <optgroup key={k.label} label={k.label}>{k.kelas.map((x) => <option key={x} value={x}>{x}</option>)}</optgroup>)}
      {satuan.filter((x) => x !== 'TK').map((x) => <option key={x} value={x}>{x}</option>)}
    </select>
  );
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>;
/** Kolom yang bisa dicari. Yang tidak ada di daftar tetap bisa dikirim lewat pilihan "Sekolah lain". id, name, dan aria-* dari Field diteruskan ke <input>. */
function PilihSekolah({ value, daftar, onPilih, ...props }: InputProps & { value: string; daftar: PilihanSekolah[]; onPilih: (nama: string) => void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [buka, setBuka] = useState(false);
  /** sedang mengetik: daftar disaring menurut isinya. Selain itu semua pilihan tampil. */
  const [ketik, setKetik] = useState(false);
  /** diketik tetapi belum dipilih dari daftar atau ditetapkan sebagai sekolah lain */
  const [belum, setBelum] = useState(false);
  const [aktif, setAktif] = useState(-1);
  const teks = value.trim();
  const cocok = ketik && teks ? cariSekolah(daftar, teks) : daftar;
  const resmi = daftar.find((s) => kunciSekolah(s.nama) === kunciSekolah(teks));
  const lain = ketik && !!teks && !resmi;
  const pilihan = [...cocok.map((s) => s.nama), ...(lain ? [teks] : [])];
  const tampil = buka && (pilihan.length > 0 || daftar.length > 0);
  useEffect(() => { if (tampil && aktif >= 0) document.getElementById(`${id}-${aktif}`)?.scrollIntoView({ block: 'nearest' }); }, [aktif, id, tampil]);

  const pilih = (nama: string) => {
    onPilih(nama); setBuka(false); setKetik(false); setBelum(false); setAktif(-1);
    // Field memeriksa ulang isiannya lewat event input, jadi pesan kesalahan sebelumnya ikut hilang
    setTimeout(() => input.current?.dispatchEvent(new Event('input', { bubbles: true })));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && tampil) { e.nativeEvent.stopImmediatePropagation(); setBuka(false); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); setBuka(true);
      if (pilihan.length) setAktif((i) => (e.key === 'ArrowDown' ? (i + 1) % pilihan.length : (i <= 0 ? pilihan.length : i) - 1));
    }
    if (e.key === 'Enter' && tampil) { e.preventDefault(); if (pilihan[aktif]) pilih(pilihan[aktif]!); }
  };
  const baris = (i: number, nama: string, isi: string, ket?: string) => (
    <div key={`${i}-${nama}`} id={`${id}-${i}`} role="option" aria-selected={i === aktif} className={'cari-item' + (i === aktif ? ' aktif' : '')}
      onMouseEnter={() => setAktif(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pilih(nama)}><span>{isi}</span>{ket && <small>{ket}</small>}</div>
  );
  return (
    <div className="rf-sekolah">
      <input {...props} ref={input} value={value} maxLength={120} autoComplete="off" data-kind="sekolah" data-belum={belum && !resmi && cocok.length > 0 ? '1' : undefined} data-diubah={belum ? '1' : undefined}
        role="combobox" aria-expanded={tampil} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={tampil && aktif >= 0 ? `${id}-${aktif}` : undefined}
        placeholder={daftar.length ? 'Ketik nama atau nomor sekolah' : 'Nama lengkap sekolah'}
        onChange={(e) => { onPilih(e.target.value); setKetik(true); setBelum(!!e.target.value.trim()); setBuka(true); setAktif(e.target.value.trim() ? 0 : -1); }}
        onFocus={() => setBuka(true)} onClick={() => setBuka(true)} onKeyDown={onKey}
        onBlur={() => { setBuka(false); if (belum && resmi) { onPilih(resmi.nama); setBelum(false); } }} />
      {tampil && (
        <div className="rf-sekolah-pop" tabIndex={-1} onMouseDown={(e) => e.preventDefault()}>
          <div id={`${id}-list`} role="listbox" aria-label="Pilihan sekolah">
            {cocok.map((s, i) => baris(i, s.nama, s.nama))}
            {lain && baris(cocok.length, teks, `Sekolah lain: “${teks}”`, 'Pakai nama yang Anda ketik. Tulis lengkap.')}
          </div>
          {!lain && !resmi && <p className="cari-info">Tidak ada di daftar? Ketik nama lengkapnya.</p>}
        </div>
      )}
    </div>
  );
}

/**
 * Kelas di sekolah dan nama sekolah, dipakai semua formulir data siswa. Kelas dipilih dulu dan menyaring sekolahnya.
 * `wajib` dipakai di pendaftaran; mengubah data siswa lama tetap boleh tanpa keduanya. `daftar` boleh kosong (gagal dimuat): nama sekolah lalu diketik biasa.
 */
export default function IsianSekolah({ kelas: kelasAsal, sekolah, daftar, onChange, errors, wajib }: {
  wajib?: boolean;
  kelas: string; sekolah: string; daftar: PilihanSekolah[]; onChange: (v: { kelas_sekolah: string; sekolah: string }) => void; errors: Record<string, string | undefined>;
}) {
  const kelas = kelasKini(kelasAsal);
  const jenjang = jenjangKelas(kelas);
  const pilihan = jenjang ? daftar.filter((s) => jenjang.includes(s.jenjang)) : daftar;
  const gantiKelas = (k: string) => {
    const j = jenjangKelas(k), lama = daftar.find((s) => s.nama === sekolah);
    // sekolah yang tidak sesuai kelas barunya dikosongkan, misalnya SD setelah kelasnya diganti ke Kelas 8
    onChange({ kelas_sekolah: k, sekolah: k === TIDAK_SEKOLAH || (lama && j && !j.includes(lama.jenjang)) ? '' : sekolah });
  };
  return (
    <>
      <Field label={`Kelas di sekolah${wajib ? ' *' : ''}`} name="kelas_sekolah" error={errors.kelas_sekolah}><PilihKelas required={wajib} value={kelas} onChange={(e) => gantiKelas(e.target.value)} /></Field>
      {kelas !== TIDAK_SEKOLAH && (
        <Field label={`${kelas === 'Kuliah' ? 'Kampus' : 'Sekolah'}${wajib ? ' *' : ''}`} name="sekolah" hint={kelas === 'TK' && !wajib ? 'Boleh dikosongkan.' : undefined} error={errors.sekolah}>
          <PilihSekolah required={wajib} value={sekolah} daftar={pilihan} onPilih={(nama) => onChange({ kelas_sekolah: kelas, sekolah: nama })} />
        </Field>
      )}
    </>
  );
}
