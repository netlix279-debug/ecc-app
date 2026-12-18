import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { ClassSelect, Msg, qs, useClassPicker, useOptions } from './shared.jsx';

const KINDS = [['tugas', 'Tugas'], ['uts', 'UTS'], ['uas', 'UAS']];
// Bobot nilai akhir — ubah di sini bila kebijakan sekolah berbeda
const WEIGHT = { tugas: 0.3, uts: 0.3, uas: 0.4 };
const finalScore = (r) => (KINDS.every(([k]) => r[k] !== '' && r[k] != null)
  ? KINDS.reduce((s, [k]) => s + Number(r[k]) * WEIGHT[k], 0) : null);
const predicate = (n) => (n >= 90 ? 'A' : n >= 80 ? 'B' : n >= 70 ? 'C' : 'D');

export default function Grades() {
  const { can } = useAuth();
  const manage = can('grades.manage');
  const [opts] = useOptions();
  const [classId, setClassId] = useClassPicker(opts.classes);
  const [subjects, setSubjects] = useState([]);
  const [csId, setCsId] = useState('');
  const [rows, setRows] = useState(null);
  const [msg, setMsg] = useState(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!classId) return;
    api('/school/class-subjects' + qs({ class_id: classId })).then((d) => {
      setSubjects(d.items);
      setCsId(d.items[0] ? String(d.items[0].id) : '');
    }).catch((e) => setMsg({ type: 'error', text: e.message }));
  }, [classId]);

  useEffect(() => {
    setRows(null); setMsg(null); setDirty(false);
    if (!csId) return;
    api('/school/grades' + qs({ class_subject_id: csId })).then((d) => setRows(d.items)).catch((e) => setMsg({ type: 'error', text: e.message }));
  }, [csId]);

  const set = (id, k, v) => { setRows((rs) => rs.map((r) => (r.student_id === id ? { ...r, [k]: v } : r))); setDirty(true); };
  const save = async () => {
    try {
      await api('/school/grades', {
        method: 'PUT',
        body: { class_subject_id: +csId, records: rows.map((r) => ({ student_id: r.student_id, tugas: r.tugas ?? null, uts: r.uts ?? null, uas: r.uas ?? null })) },
      });
      setMsg({ type: 'ok', text: 'Nilai disimpan.' }); setDirty(false);
    } catch (e) { setMsg({ type: 'error', text: e.message }); }
  };

  return (
    <>
      <h1>Nilai</h1>
      <p className="sub">Input nilai tugas, UTS, dan UAS per mapel. Nilai akhir = Tugas 30% + UTS 30% + UAS 40%.</p>
      <div className="filters">
        <ClassSelect classes={opts.classes} value={classId} onChange={setClassId} />
        <label>Mapel
          <select value={csId} onChange={(e) => setCsId(e.target.value)}>
            {!subjects.length && <option value="">Belum ada mapel di kelas ini</option>}
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.subject_name}{s.teacher_name ? ` — ${s.teacher_name}` : ''}</option>)}
          </select>
        </label>
      </div>
      <Msg m={msg} />
      <div className="panel">
        {!csId ? <div className="empty">Pilih kelas yang sudah punya mapel (atur di menu Mata Pelajaran).</div>
          : !rows ? <p className="muted">Memuat…</p>
          : !rows.length ? <div className="empty">Belum ada siswa aktif di kelas ini.</div> : (
            <table>
              <thead><tr><th>NIS</th><th>Nama</th>{KINDS.map(([k, l]) => <th key={k} className="num">{l}</th>)}<th className="num">Nilai akhir</th><th>Predikat</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const f = finalScore(r);
                  return (
                    <tr key={r.student_id}>
                      <td>{r.nis}</td><td><strong>{r.name}</strong></td>
                      {KINDS.map(([k, l]) => (
                        <td key={k} className="num">
                          <input className="score" type="number" min={0} max={100} step="0.01" value={r[k] ?? ''} disabled={!manage}
                            aria-label={`${l} ${r.name}`} onChange={(e) => set(r.student_id, k, e.target.value === '' ? null : e.target.value)} />
                        </td>
                      ))}
                      <td className="num"><strong>{f == null ? '–' : f.toFixed(1)}</strong></td>
                      <td>{f == null ? '–' : <span className={'badge ' + (f >= 70 ? '' : 'off')}>{predicate(f)}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
      </div>
      {manage && rows?.length > 0 && <div style={{ marginTop: 14 }}><button className="btn primary" disabled={!dirty} onClick={save}>Simpan nilai</button></div>}
    </>
  );
}
