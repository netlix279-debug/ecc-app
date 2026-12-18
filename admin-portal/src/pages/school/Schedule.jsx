import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { ClassSelect, DAYS, FormModal, Msg, hhmm, qs, useClassPicker, useOptions } from './shared.jsx';

export default function Schedule() {
  const { can } = useAuth();
  const [opts] = useOptions();
  const [mode, setMode] = useState('class');
  const [classId, setClassId] = useClassPicker(opts.classes);
  const [teacherId, setTeacherId] = useState('');
  const [rows, setRows] = useState([]);
  const [subjects, setSubjects] = useState([]); // mapel di kelas terpilih (untuk form)
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState(null);
  const manage = can('subjects.manage') && mode === 'class';

  const filter = mode === 'class' ? { class_id: classId } : { teacher_id: teacherId };
  const ready = mode === 'class' ? classId : teacherId;
  const load = useCallback(() => {
    if (!ready) return setRows([]);
    api('/school/schedules' + qs(filter)).then((d) => setRows(d.items)).catch((e) => setMsg({ type: 'error', text: e.message }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, classId, teacherId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (classId) api('/school/class-subjects' + qs({ class_id: classId })).then((d) => setSubjects(d.items)).catch(() => setSubjects([]));
  }, [classId]);
  useEffect(() => { if (!teacherId && opts.teachers.length) setTeacherId(String(opts.teachers[0].id)); }, [opts.teachers, teacherId]);

  const remove = async (s) => {
    if (!window.confirm(`Hapus jadwal ${s.subject_name} hari ${DAYS[s.day]} ${hhmm(s.start_time)}?`)) return;
    try { await api(`/school/schedules/${s.id}`, { method: 'DELETE' }); load(); } catch (e) { setMsg({ type: 'error', text: e.message }); }
  };

  return (
    <>
      <div className="toolbar">
        <div><h1>Jadwal Pelajaran</h1><p className="sub">Jadwal mingguan per kelas atau per guru. Bentrok jam otomatis ditolak.</p></div>
        {manage && classId && (
          <button className="btn accent" disabled={!subjects.length} title={subjects.length ? '' : 'Atur mapel kelas ini dulu di menu Mata Pelajaran'}
            onClick={() => setEdit({})}><Plus size={16} />Tambah jadwal</button>
        )}
      </div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={mode === 'class'} className={mode === 'class' ? 'on' : ''} onClick={() => setMode('class')}>Per kelas</button>
        <button role="tab" aria-selected={mode === 'teacher'} className={mode === 'teacher' ? 'on' : ''} onClick={() => setMode('teacher')}>Per guru</button>
      </div>
      <div className="filters">
        {mode === 'class'
          ? <ClassSelect classes={opts.classes} value={classId} onChange={setClassId} />
          : <label>Guru<select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              {opts.teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select></label>}
      </div>
      <Msg m={msg} />
      {manage && classId && !subjects.length && <p className="muted">Kelas ini belum punya mapel. Tambahkan di menu <strong>Mata Pelajaran</strong> dulu.</p>}
      <div className="panel">
        <div className="week">
          {DAYS.slice(1).map((d, i) => {
            const items = rows.filter((r) => r.day === i + 1);
            return (
              <div className="day" key={d}>
                <h3>{d}</h3>
                {!items.length && <p className="muted" style={{ fontSize: 13 }}>Kosong</p>}
                {items.map((s) => (
                  <div className="slot" key={s.id}>
                    <div className="slot-top">
                      <span className="muted">{hhmm(s.start_time)}–{hhmm(s.end_time)}</span>
                      {manage && (
                        <div className="row-actions">
                          <button className="icon-btn" aria-label="Ubah jadwal" onClick={() => setEdit(s)}><Pencil size={14} /></button>
                          <button className="icon-btn danger" aria-label="Hapus jadwal" onClick={() => remove(s)}><Trash2 size={14} /></button>
                        </div>
                      )}
                    </div>
                    <strong>{s.subject_name}</strong>
                    <span>{mode === 'class' ? s.teacher_name || 'Guru belum ditentukan' : `Kelas ${s.class_name}`}</span>
                    {s.room && <span className="muted" style={{ display: 'block' }}>Ruang {s.room}</span>}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
      {edit && (
        <FormModal
          title={edit.id ? 'Ubah jadwal' : 'Tambah jadwal'}
          initial={edit.id ? { ...edit, start_time: hhmm(edit.start_time), end_time: hhmm(edit.end_time) } : {}}
          fields={[
            { key: 'class_subject_id', label: 'Mapel', type: 'select', required: true,
              options: subjects.map((s) => ({ value: s.id, label: `${s.subject_name}${s.teacher_name ? ' — ' + s.teacher_name : ''}` })) },
            { key: 'day', label: 'Hari', type: 'select', required: true, default: 1, options: DAYS.slice(1).map((d, i) => ({ value: i + 1, label: d })) },
            { key: 'start_time', label: 'Jam mulai', type: 'time', required: true, default: '07:00' },
            { key: 'end_time', label: 'Jam selesai', type: 'time', required: true, default: '08:30' },
            { key: 'room', label: 'Ruang' },
          ]}
          onClose={() => setEdit(null)}
          onSubmit={async (body) => {
            await api(`/school/schedules${edit.id ? '/' + edit.id : ''}`, { method: edit.id ? 'PATCH' : 'POST', body });
            setEdit(null);
            load();
          }}
        />
      )}
    </>
  );
}
