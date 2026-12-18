import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { ClassSelect, Msg, qs, today, useClassPicker, useOptions } from './shared.jsx';

const STATUS = [['H', 'Hadir'], ['S', 'Sakit'], ['I', 'Izin'], ['A', 'Alpa']];
const monthStart = (d) => d.slice(0, 8) + '01';

function Daily({ classId, manage }) {
  const [date, setDate] = useState(today());
  const [rows, setRows] = useState(null);
  const [msg, setMsg] = useState(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!classId) return;
    setRows(null); setMsg(null); setDirty(false);
    api('/school/attendance' + qs({ class_id: classId, date })).then((d) => setRows(d.items)).catch((e) => setMsg({ type: 'error', text: e.message }));
  }, [classId, date]);

  const set = (id, patch) => { setRows((rs) => rs.map((r) => (r.student_id === id ? { ...r, ...patch } : r))); setDirty(true); };
  const allPresent = () => { setRows((rs) => rs.map((r) => ({ ...r, status: r.status || 'H' }))); setDirty(true); };
  const save = async () => {
    try {
      await api('/school/attendance', { method: 'PUT', body: { class_id: +classId, date, records: rows.map(({ student_id, status, note }) => ({ student_id, status, note })) } });
      setMsg({ type: 'ok', text: 'Absensi disimpan.' }); setDirty(false);
    } catch (e) { setMsg({ type: 'error', text: e.message }); }
  };
  const count = (s) => rows?.filter((r) => r.status === s).length ?? 0;

  return (
    <>
      <div className="filters">
        <label>Tanggal<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        {manage && rows?.length > 0 && <button className="btn" onClick={allPresent}>Tandai sisanya hadir</button>}
      </div>
      <div className="legend">{STATUS.map(([k, l]) => <span key={k}><strong>{k}</strong> {l}: {count(k)}</span>)}<span>Belum diisi: {rows?.filter((r) => !r.status).length ?? 0}</span></div>
      <Msg m={msg} />
      <div className="panel">
        {!rows ? <p className="muted">Memuat…</p> : !rows.length ? <div className="empty">Belum ada siswa aktif di kelas ini.</div> : (
          <table>
            <thead><tr><th>NIS</th><th>Nama</th><th>Status</th><th>Keterangan</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.student_id}>
                  <td>{r.nis}</td><td><strong>{r.name}</strong></td>
                  <td>
                    <div className="att" role="radiogroup" aria-label={`Status ${r.name}`}>
                      {STATUS.map(([k, l]) => (
                        <label key={k} title={l}>
                          <input type="radio" name={`s${r.student_id}`} checked={r.status === k} disabled={!manage} onChange={() => set(r.student_id, { status: k })} />
                          <span className={k}>{k}</span>
                        </label>
                      ))}
                    </div>
                  </td>
                  <td><input value={r.note || ''} disabled={!manage} placeholder="Opsional" onChange={(e) => set(r.student_id, { note: e.target.value })} aria-label={`Keterangan ${r.name}`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {manage && rows?.length > 0 && (
        <div style={{ marginTop: 14 }}><button className="btn primary" disabled={!dirty} onClick={save}>Simpan absensi</button></div>
      )}
    </>
  );
}

function Recap({ classId }) {
  const [from, setFrom] = useState(monthStart(today()));
  const [to, setTo] = useState(today());
  const [rows, setRows] = useState(null);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    if (!classId) return;
    api('/school/attendance/recap' + qs({ class_id: classId, from, to })).then((d) => { setRows(d.items); setMsg(null); }).catch((e) => setMsg({ type: 'error', text: e.message }));
  }, [classId, from, to]);
  return (
    <>
      <div className="filters">
        <label>Dari<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Sampai<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <Msg m={msg} />
      <div className="panel">
        {!rows ? <p className="muted">Memuat…</p> : !rows.length ? <div className="empty">Belum ada siswa aktif di kelas ini.</div> : (
          <table>
            <thead><tr><th>NIS</th><th>Nama</th><th className="num">Hadir</th><th className="num">Sakit</th><th className="num">Izin</th><th className="num">Alpa</th><th className="num">% Hadir</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const total = r.h + r.s + r.i + r.a;
                return (
                  <tr key={r.student_id}>
                    <td>{r.nis}</td><td><strong>{r.name}</strong></td>
                    <td className="num">{r.h}</td><td className="num">{r.s}</td><td className="num">{r.i}</td>
                    <td className="num">{r.a ? <span className="badge off">{r.a}</span> : 0}</td>
                    <td className="num">{total ? Math.round((r.h / total) * 100) + '%' : '–'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

export default function Attendance() {
  const { can } = useAuth();
  const [opts] = useOptions();
  const [classId, setClassId] = useClassPicker(opts.classes);
  const [tab, setTab] = useState('daily');
  return (
    <>
      <h1>Absensi</h1>
      <p className="sub">Catat kehadiran harian siswa dan lihat rekapnya.</p>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'daily'} className={tab === 'daily' ? 'on' : ''} onClick={() => setTab('daily')}>Harian</button>
        <button role="tab" aria-selected={tab === 'recap'} className={tab === 'recap' ? 'on' : ''} onClick={() => setTab('recap')}>Rekap</button>
      </div>
      <div className="filters"><ClassSelect classes={opts.classes} value={classId} onChange={setClassId} /></div>
      {!opts.classes.length ? <div className="panel empty">Belum ada kelas.</div>
        : tab === 'daily' ? <Daily classId={classId} manage={can('attendance.manage')} /> : <Recap classId={classId} />}
    </>
  );
}
