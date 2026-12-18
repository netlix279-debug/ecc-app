import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';

export const DAYS = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
export const GENDERS = [{ value: 'L', label: 'Laki-laki' }, { value: 'P', label: 'Perempuan' }];
export const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); // WIB
export const hhmm = (t) => (t ? t.slice(0, 5) : '');
export const qs = (o) => {
  const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null));
  return p.toString() ? '?' + p : '';
};

/** Data dropdown bersama: tahun ajaran, kelas, guru, mapel */
export function useOptions() {
  const [opts, setOpts] = useState({ years: [], classes: [], teachers: [], subjects: [] });
  const reload = useCallback(() => api('/school/options').then(setOpts).catch(() => {}), []);
  useEffect(() => { reload(); }, [reload]);
  return [opts, reload];
}
export const classLabel = (c) => `${c.name} · ${c.year}${c.active_year ? '' : ' (lama)'}`;

/** Kelas default: kelas pertama di tahun ajaran aktif */
export function useClassPicker(classes) {
  const [classId, setClassId] = useState('');
  useEffect(() => { if (!classId && classes.length) setClassId(String(classes[0].id)); }, [classes, classId]);
  return [classId, setClassId];
}

export function ClassSelect({ classes, value, onChange, allowAll, label = 'Kelas' }) {
  return (
    <label>{label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {allowAll && <option value="">Semua kelas</option>}
        {!allowAll && !classes.length && <option value="">Belum ada kelas</option>}
        {classes.map((c) => <option key={c.id} value={c.id}>{classLabel(c)}</option>)}
      </select>
    </label>
  );
}

export function Msg({ m }) {
  if (!m?.text) return null;
  return <p className={m.type === 'ok' ? 'ok' : 'error'} role={m.type === 'ok' ? 'status' : 'alert'}>{m.text}</p>;
}

/** Form modal berbasis konfigurasi field */
export function FormModal({ title, fields, initial, onClose, onSubmit, wide }) {
  const [f, setF] = useState(() => Object.fromEntries(fields.map((x) => [x.key, initial?.[x.key] ?? x.default ?? (x.type === 'checkbox' ? false : '')])));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    const body = Object.fromEntries(fields.map((x) => {
      const v = f[x.key];
      if (x.type === 'checkbox') return [x.key, !!v];
      if (x.type === 'number' || x.numeric) return [x.key, v === '' ? null : Number(v)];
      return [x.key, v === '' ? null : v];
    }));
    try { await onSubmit(body); } catch (x) { setErr(x.message); setBusy(false); }
  };

  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className={'modal' + (wide ? ' wide' : '')} onSubmit={submit}>
        <h2>{title}</h2>
        <div className={wide ? 'grid2' : ''}>
          {fields.map((x) => {
            const set = (e) => setF({ ...f, [x.key]: x.type === 'checkbox' ? e.target.checked : e.target.value });
            if (x.type === 'checkbox')
              return <label key={x.key} className="check full"><input type="checkbox" checked={!!f[x.key]} onChange={set} />{x.label}</label>;
            return (
              <label key={x.key} className={x.full ? 'full' : ''}>{x.label}{x.required && ' *'}
                {x.type === 'select' ? (
                  <select value={f[x.key] ?? ''} onChange={set} required={x.required}>
                    {!x.required && <option value="">— {x.placeholder || 'Tidak ada'} —</option>}
                    {x.required && f[x.key] === '' && <option value="" disabled>Pilih…</option>}
                    {x.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                ) : x.type === 'textarea' ? (
                  <textarea rows={3} value={f[x.key] ?? ''} onChange={set} required={x.required} />
                ) : (
                  <input type={x.type || 'text'} value={f[x.key] ?? ''} onChange={set} required={x.required}
                    min={x.min} max={x.max} step={x.step} placeholder={x.placeholder} />
                )}
              </label>
            );
          })}
        </div>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="row-actions">
          <button type="button" className="btn" onClick={onClose}>Batal</button>
          <button className="btn primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</button>
        </div>
      </form>
    </div>
  );
}

/**
 * Halaman tabel + tambah/ubah/hapus untuk satu endpoint /school/*.
 * columns: [{ key, label, render?(row), num? }]; fields: konfigurasi FormModal; query: filter tambahan.
 */
export function CrudTable({ endpoint, title, itemName, columns, fields, managePerm, query = {}, onChange, wide, empty, header }) {
  const { can } = useAuth();
  const [rows, setRows] = useState(null);
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState(null);
  const key = JSON.stringify(query);

  const load = useCallback(
    () => api(`/school/${endpoint}${qs(query)}`).then((d) => setRows(d.items)).catch((e) => setMsg({ type: 'error', text: e.message })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [endpoint, key]);
  useEffect(() => { load(); }, [load]);

  const manage = can(managePerm);
  const done = () => { setEdit(null); load(); onChange?.(); };
  const remove = async (r) => {
    if (!window.confirm(`Hapus ${itemName} "${r.name || r.subject_name || r.id}"?`)) return;
    try { await api(`/school/${endpoint}/${r.id}`, { method: 'DELETE' }); done(); setMsg(null); }
    catch (e) { setMsg({ type: 'error', text: e.message }); }
  };

  return (
    <div className="panel">
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <div>{title && <h2 style={{ margin: 0 }}>{title}</h2>}{header}</div>
        {manage && <button className="btn accent" onClick={() => setEdit({})}><Plus size={16} />Tambah {itemName}</button>}
      </div>
      <Msg m={msg} />
      {rows === null ? <p className="muted">Memuat…</p> : !rows.length ? <div className="empty">{empty || `Belum ada data ${itemName}.`}</div> : (
        <table>
          <thead><tr>{columns.map((c) => <th key={c.key} className={c.num ? 'num' : ''}>{c.label}</th>)}{manage && <th />}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                {columns.map((c) => <td key={c.key} className={c.num ? 'num' : ''}>{c.render ? c.render(r) : r[c.key] ?? '–'}</td>)}
                {manage && (
                  <td>
                    <div className="row-actions">
                      <button className="icon-btn" aria-label={`Ubah ${itemName}`} onClick={() => setEdit(r)}><Pencil size={16} /></button>
                      <button className="icon-btn danger" aria-label={`Hapus ${itemName}`} onClick={() => remove(r)}><Trash2 size={16} /></button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {edit && (
        <FormModal
          wide={wide}
          title={(edit.id ? 'Ubah ' : 'Tambah ') + itemName}
          fields={fields}
          initial={edit.id ? edit : query}
          onClose={() => setEdit(null)}
          onSubmit={async (body) => {
            await api(`/school/${endpoint}${edit.id ? '/' + edit.id : ''}`, { method: edit.id ? 'PATCH' : 'POST', body });
            done();
          }}
        />
      )}
    </div>
  );
}
