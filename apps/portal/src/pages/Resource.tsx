import { PASSWORD_MIN_PORTAL } from '@ecc/shared';
import { KeyRound, Pencil, Power, PowerOff, Send } from 'lucide-react';
import Aksi from '../components/Aksi';
import { Drawer, ui } from '../components/Ui';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { HARI, RESOURCES, STATUS_DATA, type Field, type Resource } from '../resources';
import { InputTanggal, InputRupiah, rupiah, tgl } from '@ecc/ui';
import { BarisKosong } from '../components/Kosong';
import FormField from '../components/Field';
import { useForm } from '../form';
import { dariUrl, Pager, SearchBox, usePaged } from '../paging';
import { useLookups, type Lookups } from './Lookups';

type Row = Record<string, any> & { id: string; status: string; has_pending: boolean };


function display(f: Field, row: Row, lk: Lookups): string {
  const v = row[f.key];
  if (v === null || v === undefined || v === '') return f.harga && v === null ? 'Belum diisi' : '-';
  if (f.rentang) { const isi = (x: string) => (f.type === 'date' ? tgl(x) : x); return `${isi(v)} - ${isi(row[f.rentang.sampai])}`; }
  if (f.type === 'programs') return lk.programs.filter((o) => (v as number[]).includes(Number(o.value))).map((o) => o.label).join(', ') || '-';
  if (f.type === 'money') return rupiah(v);
  if (f.type === 'date') return tgl(v);
  if (f.type === 'bool') return v ? 'Ya' : 'Tidak';
  if (f.type === 'select' && f.source) return String(lk[f.source].find((o) => o.value === v)?.label ?? row[f.key.replace(/_id$/, '_nama')] ?? '-');
  return String(v);
}

function Input({ f, value, onChange, lk, form, ...attrs }: { f: Field; value: any; onChange: (v: any) => void; lk: Lookups; form: Record<string, any>; id?: string; name?: string }) {
  if (f.type === 'select' && f.source) {
    let opts = lk[f.source];
    // level hanya yang termasuk program terpilih
    if (f.source === 'levels' && form.program_id) opts = opts.filter((o) => o.group === Number(form.program_id));
    return (
      <select {...attrs} value={value ?? ''} required={f.required} onChange={(e) => {
        const raw = e.target.value;
        onChange(raw === '' ? null : f.source === 'programs' || f.source === 'hari' ? Number(raw) : raw);
      }}>
        <option value="">— pilih —</option>
        {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  }
  if (f.type === 'programs') {
    const ada: number[] = value ?? [];
    return <div id={attrs.id} role="group" aria-label={f.label} className="pilihan">{lk.programs.map((o) => { const id = Number(o.value); return <label key={id} className="check"><input type="checkbox" checked={ada.includes(id)} onChange={() => onChange(ada.includes(id) ? ada.filter((x) => x !== id) : [...ada, id].sort((a, b) => a - b))} />{o.label}</label>; })}</div>;
  }
  if (f.type === 'bool') return <label className="check"><input {...attrs} type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />Ya</label>;
  if (f.type === 'money') return <InputRupiah {...attrs} required={f.required} value={value} onChange={(x) => onChange(x === '' ? null : Number(x))} />;
  if (f.type === 'date') return <InputTanggal {...attrs} required={f.required} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' && !f.required ? null : e.target.value)} />;
  const numeric = f.type === 'number';
  return (
    <input
      {...attrs}
      type={numeric ? 'number' : f.type} min={numeric ? 0 : undefined} step={f.key === 'stok' || f.key === 'urutan' ? 1 : undefined} data-kind={f.type === 'password' ? 'password' : f.kind} data-min={f.type === 'password' ? PASSWORD_MIN_PORTAL : undefined} minLength={!numeric && f.required && f.type === 'text' ? 2 : undefined} autoComplete={f.type === 'password' ? 'new-password' : undefined} maxLength={!numeric && f.type === 'text' ? 200 : undefined} value={value ?? ''} required={f.required}
      onChange={(e) => onChange(numeric ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value === '' && !f.required ? null : e.target.value)}
    />
  );
}

export default function ResourcePage({ resource }: { resource: Resource['key'] }) {
  const res = RESOURCES[resource];
  const { allowed } = useAuth();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [form, setForm] = useState<Record<string, any>>({});
  const [tick, setTick] = useState(0);
  const fm = useForm();
  const lk = useLookups(tick);
  const isian = res.fields.filter((f) => !f.harga || allowed('harga_buku', 'update'));
  const list = usePaged<Row, { canWrite: boolean }>(`/master/${res.key}`, undefined, dariUrl('q'));
  /** Isian yang tampil di formulir. Kolom yang tidak dikirim API untuk peran ini (mis. alamat guru) tidak ditawarkan saat mengubah, supaya tidak tertimpa kosong. */
  const isianUntuk = (row: Row | 'new') => (row === 'new' ? isian : isian.filter((f) => !f.createOnly && f.key in row && !(f.key === 'stok' && row.status === 'approved'))
    // harga buku yang memang belum diisi tidak menghalangi perubahan lain, misalnya penerbit
    .map((f) => (f.harga && row.status === 'approved' && row[f.key] === null ? { ...f, required: false, hint: 'Belum diisi. Buku belum bisa ditagihkan sampai harga jualnya diisi.' } : f)));
  const rows = list.items;
  const canWrite = list.data?.canWrite ?? false;
  const load = list.reload;

  useEffect(() => { setEditing(null); setError(''); setNotice(''); }, [res.key]);

  // kolom tabel: sembunyikan yang tidak dikirim API untuk peran ini (mis. harga beli)
  const cols = useMemo(
    () => res.fields.filter((f) => !f.hideInTable && (rows.length === 0 || rows.some((r) => f.key in r))),
    [res.fields, rows],
  );

  async function run(fn: () => Promise<string | void>) {
    setError(''); setNotice('');
    try {
      const msg = await fn();
      if (msg) setNotice(msg);
      setEditing(null);
      setTick((t) => t + 1);
      load();
    } catch (e) { setError((e as Error).message); }
  }

  /** Koordinator yang memegang satu program tidak perlu memilihnya lagi. */
  const awal = (): Record<string, any> => {
    if (lk.programs.length !== 1) return {};
    const satu = Number(lk.programs[0]!.value), isi: Record<string, any> = {};
    for (const f of isian) { if (f.key === 'program_id') isi[f.key] = satu; else if (f.type === 'programs') isi[f.key] = [satu]; }
    return isi;
  };
  const open = (row: Row | 'new') => {
    setEditing(row);
    setForm(row === 'new' ? awal() : Object.fromEntries(isianUntuk(row).map((f) => [f.key, row[f.key] ?? null])));
    setError(''); setNotice('');
  };

  // dari Akun pengguna: nama dan email yang sudah diketik di sana
  const { state } = useLocation(), navigate = useNavigate();
  const guruBaru = res.key === 'guru' ? (state as { guruBaru?: { nama: string; email: string } } | null)?.guruBaru : undefined;
  useEffect(() => {
    if (!guruBaru || !canWrite) return;
    open('new'); setForm((s) => ({ ...s, ...guruBaru }));
    navigate('.', { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guruBaru, canWrite]);

  const save = async (submit: boolean) => {
    fm.clear();
    await runForm(async () => {
      if (editing === 'new') {
        await api(`/master/${res.key}${submit ? '?submit=1' : ''}`, { method: 'POST', body: JSON.stringify(form) });
        return submit ? 'Data dibuat dan diajukan untuk disetujui.' : 'Draft tersimpan.';
      }
      const row = editing as Row;
      const patch = Object.fromEntries(Object.entries(form).filter(([k, v]) => JSON.stringify(v ?? null) !== JSON.stringify(row[k] ?? null)));
      if (!Object.keys(patch).length) return 'Tidak ada perubahan.';
      const r = await api<{ result: string }>(`/master/${res.key}/${row.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      if (submit && (row.status === 'draft' || row.status === 'rejected')) await api(`/master/${res.key}/${row.id}/submit`, { method: 'POST' });
      return r.result === 'change_requested' ? 'Perubahan diajukan. Data lama tetap berlaku sampai disetujui.' : submit ? 'Perubahan disimpan dan diajukan.' : 'Perubahan disimpan.';
    });
  };

  async function runForm(fn: () => Promise<string | void>) {
    setError(''); setNotice('');
    try {
      const msg = await fn();
      if (msg) setNotice(msg);
      setEditing(null);
      setTick((t) => t + 1);
      load();
    } catch (e) { fm.fail(e); }
  }

  const act = (row: Row, path: string, ok: string) => run(async () => { await api(`/master/${res.key}/${row.id}/${path}`, { method: 'POST' }); return ok; });
  const makeAccount = async (row: Row) => {
    const password = await ui.ask({ title: 'Buat akun guru', message: `Akun untuk ${row.email}. Guru diminta mengganti password ini saat pertama masuk.`, label: `Password awal (min. ${PASSWORD_MIN_PORTAL} karakter)`, required: true, minLength: PASSWORD_MIN_PORTAL, secret: true, confirmLabel: 'Buat akun' });
    if (password) run(async () => { await api(`/master/guru/${row.id}/account`, { method: 'POST', body: JSON.stringify({ password }) }); return 'Akun guru dibuat.'; });
  };

  const jenis = res.title.toLowerCase();
  /** Sebutan satu baris di popup, supaya terlihat data mana yang diklik. */
  const sebut = (r: Row) => {
    const v = (k: string) => { const f = res.fields.find((x) => x.key === k); return f ? display(f, r, lk) : ''; };
    if (res.key === 'jadwal') return `${v('program_id')} ${v('level_id')}, ${HARI[r.hari]} ${r.jam_mulai}-${r.jam_selesai}, ${v('guru_id')}`;
    return res.key === 'level' ? `${v('program_id')} ${r.nama}` : r.judul ?? r.nama;
  };

  return (
    <section className="stack">
      {(error || list.error) && <p className="error" role="alert">{error || list.error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      <div className="toolbar">
        <SearchBox value={list.q} onChange={list.setQ} placeholder={`Cari ${res.title.toLowerCase()}…`} />
        {canWrite && !editing && <button className="primary" onClick={() => open('new')}>Tambah {res.title.toLowerCase()}</button>}
      </div>

      {editing && (
        <Drawer isian onClose={() => setEditing(null)}><form className="panel" noValidate onSubmit={fm.submit(() => save(true))}>
          <h2>{editing === 'new' ? `Tambah ${res.title.toLowerCase()}` : `Ubah ${res.title.toLowerCase()}`}</h2>
          {editing !== 'new' && editing.status === 'approved' && <p className="muted">Perubahan perlu disetujui dulu. Data lama tetap berlaku sampai saat itu.{res.guruAccount && editing.user_id ? ' Nama dan email akunnya ikut berubah, jadi guru masuk dengan email yang baru.' : ''}</p>}
          {res.key === 'buku' && editing !== 'new' && editing.status === 'approved' && <p className="muted">Stok sekarang {editing.stok}. Stok diubah lewat tab Stock opname atau Pembelian.</p>}
          {res.key === 'buku' && isian.length < res.fields.length && <p className="muted">Harganya diisi Koordinator Program atau Admin saat menyetujui.</p>}
          {isianUntuk(editing).map((f) => (
            <FormField key={f.key} hint={f.hint} label={f.label + (f.required ? ' *' : '')} name={f.key} error={fm.errors[f.key]}>
              <Input f={f} lk={lk} form={form} value={form[f.key]} onChange={(v) => setForm((s) => ({ ...s, [f.key]: v, ...(f.key === 'program_id' ? { level_id: null } : {}) }))} />
            </FormField>
          ))}
          {fm.error && <p className="error" role="alert">{fm.error}</p>}
          <div className="actions">
            <button className="primary" disabled={fm.busy}>{editing !== 'new' && editing.status === 'approved' ? 'Ajukan perubahan' : 'Simpan & ajukan'}</button>
            {(editing === 'new' || editing.status === 'draft' || editing.status === 'rejected') && (
              <button type="button" disabled={fm.busy} onClick={() => save(false)}>Simpan draft</button>
            )}
            <button type="button" onClick={() => setEditing(null)}>Batal</button>
          </div>
        </form></Drawer>
      )}

      <div className="panel scroll"><table data-kartu={res.kartu}>
        <thead><tr>{cols.map((f) => <th key={f.key}>{f.rentang?.label ?? f.label}</th>)}<th>Status</th>{canWrite && <th className="kol-aksi">Aksi</th>}</tr></thead>
        <tbody>
          {list.data && rows.length === 0 && (list.q
            ? <BarisKosong kolom={cols.length + 2} judul="Tidak ada yang cocok" tombol="Hapus pencarian" onClick={() => list.setQ('')}>Periksa ejaannya atau coba kata yang lebih pendek.</BarisKosong>
            : <BarisKosong kolom={cols.length + 2} judul={`Belum ada ${jenis}`} {...(canWrite && !editing ? { tombol: `Tambah ${jenis}`, onClick: () => open('new') } : {})}>{canWrite ? res.kosong : 'Data yang boleh Anda lihat muncul di sini.'}</BarisKosong>)}
          {rows.map((r) => (
            <tr key={r.id} className={r.status === 'inactive' ? 'dim' : ''}>
              {cols.map((f) => <td key={f.key} className={f.type === 'money' || f.type === 'time' || f.key === 'ruang_id' ? 'nw' : undefined}>{f.key === 'hari' ? HARI[r.hari] : display(f, r, lk)}</td>)}
              <td>
                <span className={`status ${r.status}`}>{STATUS_DATA[r.status]}</span>
                {r.has_pending && r.status === 'approved' && <span className="status pending">Perubahan menunggu</span>}
                {canWrite && res.guruAccount && r.user_id && <span className="badge">Punya akun</span>}
              </td>
              {canWrite && (
                <td><div className="actions">
                  {r.status !== 'pending' && r.status !== 'inactive' && !r.has_pending && <Aksi ikon={Pencil} label="Ubah" tanya={{ judul: `Ubah ${jenis}?`, isi: <><p><strong>{sebut(r)}</strong></p>{r.status === 'approved' && <p>Perubahan perlu disetujui. Data lama tetap dipakai sampai saat itu.</p>}</>, tombol: 'Ya, ubah' }} onClick={() => open(r)} />}
                  {(r.status === 'draft' || r.status === 'rejected') && <Aksi ikon={Send} label="Ajukan" tanya={{ judul: `Ajukan ${jenis} untuk disetujui?`, isi: <strong>{sebut(r)}</strong>, tombol: 'Ya, ajukan' }} onClick={() => act(r, 'submit', 'Diajukan untuk disetujui.')} />}
                  {r.status === 'approved' && !r.has_pending && <Aksi ikon={PowerOff} label="Nonaktifkan" bahaya tanya={{ judul: `Nonaktifkan ${jenis}?`, isi: <><p><strong>{sebut(r)}</strong></p><p>Berlaku setelah disetujui.{res.guruAccount ? ' Setelah disetujui, akun guru ini juga tidak bisa masuk.' : ''}</p></>, tombol: 'Ajukan penonaktifan' }} onClick={() => act(r, 'deactivate', 'Penonaktifan diajukan.')} />}
                  {r.status === 'inactive' && !r.has_pending && <Aksi ikon={Power} label="Aktifkan" tanya={{ judul: `Aktifkan kembali ${jenis}?`, isi: <><p><strong>{sebut(r)}</strong></p><p>Berlaku setelah disetujui.</p></>, tombol: 'Ajukan pengaktifan' }} onClick={() => act(r, 'activate', 'Pengaktifan diajukan.')} />}
                  {res.guruAccount && r.status === 'approved' && !r.user_id && allowed('access', 'create') && <Aksi ikon={KeyRound} label="Buat akun" onClick={() => makeAccount(r)} />}
                </div></td>
              )}
            </tr>
          ))}
        </tbody>
      </table><Pager data={list.data} onPage={list.setPage} /></div>
    </section>
  );
}
