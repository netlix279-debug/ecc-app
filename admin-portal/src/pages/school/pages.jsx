import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { ClassSelect, CrudTable, GENDERS, Msg, useClassPicker, useOptions } from './shared.jsx';

const active = (r) => <span className={'badge' + (r.is_active ? '' : ' off')}>{r.is_active ? 'Aktif' : 'Nonaktif'}</span>;
const gender = (r) => (r.gender === 'L' ? 'L' : r.gender === 'P' ? 'P' : '–');

/* ---------- Profil sekolah ---------- */
const PROFILE_FIELDS = [
  ['name', 'Nama sekolah'], ['npsn', 'NPSN'], ['headmaster', 'Kepala sekolah'],
  ['phone', 'Telepon'], ['email', 'Email'], ['address', 'Alamat'],
];
export function SchoolProfile() {
  const { can } = useAuth();
  const [p, setP] = useState(null);
  const [msg, setMsg] = useState(null);
  useEffect(() => { api('/school/profile').then((d) => setP(d.profile)).catch((e) => setMsg({ type: 'error', text: e.message })); }, []);
  const readOnly = !can('school.manage');

  const save = async (e) => {
    e.preventDefault();
    try { const d = await api('/school/profile', { method: 'PUT', body: p }); setP(d.profile); setMsg({ type: 'ok', text: 'Profil sekolah disimpan.' }); }
    catch (x) { setMsg({ type: 'error', text: x.message }); }
  };

  return (
    <>
      <h1>Profil Sekolah</h1>
      <p className="sub">Identitas sekolah yang tampil di portal dan laporan.</p>
      {!p ? (msg ? <Msg m={msg} /> : <p className="muted">Memuat…</p>) : (
        <form className="panel" style={{ maxWidth: 720 }} onSubmit={save}>
          <div className="grid2">
            {PROFILE_FIELDS.map(([k, label]) => (
              <label key={k} className={k === 'address' ? 'full' : ''}>{label}
                {k === 'address'
                  ? <textarea rows={3} value={p[k] || ''} disabled={readOnly} onChange={(e) => setP({ ...p, [k]: e.target.value })} />
                  : <input type={k === 'email' ? 'email' : 'text'} value={p[k] || ''} disabled={readOnly} required={k === 'name'} onChange={(e) => setP({ ...p, [k]: e.target.value })} />}
              </label>
            ))}
          </div>
          <Msg m={msg} />
          {!readOnly && <button className="btn primary">Simpan profil</button>}
        </form>
      )}
    </>
  );
}

/* ---------- Tahun ajaran & kelas ---------- */
export function Classes() {
  const [opts, reload] = useOptions();
  const yearOpts = opts.years.map((y) => ({ value: y.id, label: `${y.name} · ${y.semester}${y.is_active ? ' (aktif)' : ''}` }));
  const teacherOpts = opts.teachers.map((t) => ({ value: t.id, label: t.name }));
  return (
    <>
      <h1>Tahun Ajaran &amp; Kelas</h1>
      <p className="sub">Atur tahun ajaran aktif, lalu buat kelas/rombel dan wali kelasnya.</p>
      <CrudTable
        endpoint="years" title="Tahun ajaran" itemName="tahun ajaran" managePerm="school.manage" onChange={reload}
        columns={[
          { key: 'name', label: 'Tahun ajaran' }, { key: 'semester', label: 'Semester' },
          { key: 'class_count', label: 'Kelas', num: true },
          { key: 'is_active', label: 'Status', render: (r) => r.is_active ? <span className="badge sun">Aktif</span> : <span className="muted">–</span> },
        ]}
        fields={[
          { key: 'name', label: 'Tahun ajaran', required: true, placeholder: '2026/2027' },
          { key: 'semester', label: 'Semester', type: 'select', required: true, default: 'Ganjil', options: [{ value: 'Ganjil', label: 'Ganjil' }, { value: 'Genap', label: 'Genap' }] },
          { key: 'is_active', label: 'Jadikan tahun ajaran aktif', type: 'checkbox' },
        ]}
      />
      <CrudTable
        endpoint="classes" title="Kelas" itemName="kelas" managePerm="school.manage" onChange={reload}
        empty="Belum ada kelas. Buat tahun ajaran dulu, lalu tambah kelas."
        columns={[
          { key: 'name', label: 'Kelas', render: (r) => <strong>{r.name}</strong> },
          { key: 'grade_level', label: 'Tingkat', num: true },
          { key: 'year', label: 'Tahun ajaran', render: (r) => `${r.year} · ${r.semester}` },
          { key: 'homeroom_teacher', label: 'Wali kelas' },
          { key: 'student_count', label: 'Siswa', num: true },
        ]}
        fields={[
          { key: 'name', label: 'Nama kelas', required: true, placeholder: '7A' },
          { key: 'grade_level', label: 'Tingkat (1–12)', type: 'number', min: 1, max: 12, required: true },
          { key: 'academic_year_id', label: 'Tahun ajaran', type: 'select', required: true, options: yearOpts, default: opts.years.find((y) => y.is_active)?.id ?? '' },
          { key: 'homeroom_teacher_id', label: 'Wali kelas', type: 'select', options: teacherOpts },
        ]}
      />
    </>
  );
}

/* ---------- Siswa ---------- */
export function Students() {
  const [opts] = useOptions();
  const [classId, setClassId] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => { const t = setTimeout(() => setSearch(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const classOpts = opts.classes.map((c) => ({ value: c.id, label: `${c.name} · ${c.year}` }));
  return (
    <>
      <h1>Siswa</h1>
      <p className="sub">Data induk siswa dan penempatan kelas.</p>
      <div className="filters">
        <ClassSelect classes={opts.classes} value={classId} onChange={setClassId} allowAll />
        <label>Cari<span style={{ position: 'relative' }}>
          <Search size={16} style={{ position: 'absolute', left: 10, top: 12, color: 'var(--muted)' }} />
          <input style={{ paddingLeft: 32, width: '100%' }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nama / NIS / NISN" />
        </span></label>
      </div>
      <CrudTable
        endpoint="students" itemName="siswa" managePerm="students.manage" wide
        query={{ class_id: classId, q: search }}
        columns={[
          { key: 'nis', label: 'NIS' }, { key: 'name', label: 'Nama', render: (r) => <strong>{r.name}</strong> },
          { key: 'gender', label: 'L/P', render: gender }, { key: 'class_name', label: 'Kelas' },
          { key: 'parent_name', label: 'Orang tua/wali' }, { key: 'parent_phone', label: 'Telepon' },
          { key: 'is_active', label: 'Status', render: active },
        ]}
        fields={[
          { key: 'nis', label: 'NIS', required: true }, { key: 'nisn', label: 'NISN' },
          { key: 'name', label: 'Nama lengkap', required: true, full: true },
          { key: 'gender', label: 'Jenis kelamin', type: 'select', options: GENDERS },
          { key: 'birth_date', label: 'Tanggal lahir', type: 'date' },
          { key: 'class_id', label: 'Kelas', type: 'select', options: classOpts, placeholder: 'Belum ada kelas' },
          { key: 'parent_name', label: 'Nama orang tua/wali' },
          { key: 'parent_phone', label: 'Telepon orang tua/wali' },
          { key: 'address', label: 'Alamat', type: 'textarea', full: true },
          { key: 'is_active', label: 'Siswa aktif', type: 'checkbox', default: true },
        ]}
      />
    </>
  );
}

/* ---------- Guru ---------- */
export function Teachers() {
  return (
    <>
      <h1>Guru</h1>
      <p className="sub">Data guru dan tenaga pengajar.</p>
      <CrudTable
        endpoint="teachers" itemName="guru" managePerm="teachers.manage" wide
        columns={[
          { key: 'nip', label: 'NIP' }, { key: 'name', label: 'Nama', render: (r) => <strong>{r.name}</strong> },
          { key: 'gender', label: 'L/P', render: gender }, { key: 'phone', label: 'Telepon' }, { key: 'email', label: 'Email' },
          { key: 'homeroom_of', label: 'Wali kelas' }, { key: 'is_active', label: 'Status', render: active },
        ]}
        fields={[
          { key: 'nip', label: 'NIP' }, { key: 'name', label: 'Nama lengkap', required: true },
          { key: 'gender', label: 'Jenis kelamin', type: 'select', options: GENDERS },
          { key: 'phone', label: 'Telepon' }, { key: 'email', label: 'Email', type: 'email', full: true },
          { key: 'is_active', label: 'Guru aktif', type: 'checkbox', default: true },
        ]}
      />
    </>
  );
}

/* ---------- Mata pelajaran & pengampu ---------- */
export function Subjects() {
  const [opts, reload] = useOptions();
  const [classId, setClassId] = useClassPicker(opts.classes);
  return (
    <>
      <h1>Mata Pelajaran</h1>
      <p className="sub">Daftar mapel, lalu tentukan mapel apa saja di tiap kelas beserta guru pengampunya.</p>
      <CrudTable
        endpoint="subjects" title="Daftar mapel" itemName="mapel" managePerm="subjects.manage" onChange={reload}
        columns={[{ key: 'code', label: 'Kode', render: (r) => <span className="badge sky">{r.code}</span> }, { key: 'name', label: 'Nama mapel' }, { key: 'class_count', label: 'Dipakai di kelas', num: true }]}
        fields={[{ key: 'code', label: 'Kode', required: true, placeholder: 'MTK' }, { key: 'name', label: 'Nama mapel', required: true }]}
      />
      <CrudTable
        endpoint="class-subjects" title="Mapel per kelas & guru pengampu" itemName="pengampu" managePerm="subjects.manage"
        query={{ class_id: classId }}
        header={<div className="filters" style={{ margin: '10px 0 0' }}><ClassSelect classes={opts.classes} value={classId} onChange={setClassId} /></div>}
        empty="Belum ada mapel untuk kelas ini."
        columns={[{ key: 'subject_name', label: 'Mapel' }, { key: 'teacher_name', label: 'Guru pengampu' }]}
        fields={[
          { key: 'class_id', label: 'Kelas', type: 'select', required: true, options: opts.classes.map((c) => ({ value: c.id, label: `${c.name} · ${c.year}` })) },
          { key: 'subject_id', label: 'Mapel', type: 'select', required: true, options: opts.subjects.map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` })) },
          { key: 'teacher_id', label: 'Guru pengampu', type: 'select', options: opts.teachers.map((t) => ({ value: t.id, label: t.name })) },
        ]}
      />
    </>
  );
}
