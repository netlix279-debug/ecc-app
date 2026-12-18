import { Router } from 'express';
import { pool } from './db.js';
import { authenticate, authorize } from './auth.js';

export const school = Router();
school.use(authenticate);

const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
class Invalid extends Error {}
const fail = (msg) => { throw new Invalid(msg); };

/* ---------- Validasi field ---------- */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const PARSE = {
  text: (v) => (v == null || String(v).trim() === '' ? null : String(v).trim()),
  int: (v, f) => {
    if (v == null || v === '') return null;
    const n = Number(v);
    if (!Number.isInteger(n) || (f.min != null && n < f.min) || (f.max != null && n > f.max)) fail(`${f.label} tidak valid.`);
    return n;
  },
  bool: (v) => (v == null ? null : v === true || v === 'true' || v === 1),
  date: (v, f) => { if (v == null || v === '') return null; if (!DATE.test(v)) fail(`${f.label} harus berformat YYYY-MM-DD.`); return v; },
  time: (v, f) => { if (v == null || v === '') return null; if (!TIME.test(v)) fail(`${f.label} harus berformat JJ:MM.`); return v; },
  enum: (v, f) => { if (v == null || v === '') return null; if (!f.values.includes(v)) fail(`${f.label} tidak valid.`); return v; },
  email: (v, f) => { const s = PARSE.text(v); if (s && !/^\S+@\S+\.\S+$/.test(s)) fail(`${f.label} tidak valid.`); return s; },
};

function readBody(body, fields, partial) {
  const out = {};
  for (const [key, f] of Object.entries(fields)) {
    if (partial && body[key] === undefined) continue;
    const v = PARSE[f.type](body[key], f);
    if (f.required && v == null) fail(`${f.label} wajib diisi.`);
    out[key] = v;
  }
  return out;
}

/**
 * CRUD generik untuk satu tabel.
 *  - list: SQL SELECT tanpa WHERE/ORDER; `filters` = { param: [sql dengan '$', transform] }
 *  - check(data, id): validasi tambahan sebelum simpan; after(client, row): efek samping dalam transaksi
 */
function crud(path, { table, fields, perms: [read, manage], list, order, filters = {}, check, after }) {
  school.get(path, authorize(read), wrap(async (req, res) => {
    const where = [];
    const params = [];
    for (const [key, [sql, fn = (x) => x]] of Object.entries(filters)) {
      if (req.query[key] === undefined || req.query[key] === '') continue;
      params.push(fn(req.query[key]));
      where.push(sql.replace(/\$(?!\d)/g, '$' + params.length));
    }
    const { rows } = await pool.query(`${list} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order}`, params);
    res.json({ items: rows });
  }));

  const save = async (req, res, id) => {
    const data = readBody(req.body, fields, id != null);
    if (check) await check(data, id);
    const keys = Object.keys(data);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      let row;
      if (id == null) {
        ({ rows: [row] } = await client.query(
          `INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`,
          keys.map((k) => data[k])));
      } else {
        if (!keys.length) fail('Tidak ada data yang diubah.');
        ({ rows: [row] } = await client.query(
          `UPDATE ${table} SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1 RETURNING *`,
          [id, ...keys.map((k) => data[k])]));
        if (!row) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Data tidak ditemukan.' }); }
      }
      if (after) await after(client, row);
      await client.query('COMMIT');
      res.status(id == null ? 201 : 200).json({ item: row });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  };

  school.post(path, authorize(manage), wrap((req, res) => save(req, res, null)));
  school.patch(`${path}/:id`, authorize(manage), wrap((req, res) => save(req, res, +req.params.id)));
  school.delete(`${path}/:id`, authorize(manage), wrap(async (req, res) => {
    const { rowCount } = await pool.query(`DELETE FROM ${table} WHERE id=$1`, [+req.params.id]);
    rowCount ? res.status(204).end() : res.status(404).json({ message: 'Data tidak ditemukan.' });
  }));
}

const like = (v) => `%${v}%`;
const GENDER = { type: 'enum', values: ['L', 'P'], label: 'Jenis kelamin' };

/* ---------- Profil sekolah & ringkasan ---------- */
const PROFILE = {
  name: { type: 'text', required: true, label: 'Nama sekolah' },
  npsn: { type: 'text', label: 'NPSN' },
  address: { type: 'text', label: 'Alamat' },
  phone: { type: 'text', label: 'Telepon' },
  email: { type: 'email', label: 'Email' },
  headmaster: { type: 'text', label: 'Kepala sekolah' },
};
school.get('/profile', authorize('school.read'), wrap(async (req, res) => {
  const { rows: [p] } = await pool.query('SELECT * FROM school_profile WHERE id=1');
  res.json({ profile: p });
}));
school.put('/profile', authorize('school.manage'), wrap(async (req, res) => {
  const d = readBody(req.body, PROFILE, false);
  const { rows: [p] } = await pool.query(
    `UPDATE school_profile SET name=$1, npsn=$2, address=$3, phone=$4, email=$5, headmaster=$6, updated_at=now()
      WHERE id=1 RETURNING *`, [d.name, d.npsn, d.address, d.phone, d.email, d.headmaster]);
  res.json({ profile: p });
}));

school.get('/summary', authorize('school.read'), wrap(async (req, res) => {
  const { rows: [s] } = await pool.query(`
    SELECT (SELECT name FROM school_profile WHERE id=1) AS school_name,
           (SELECT name || ' · ' || semester FROM academic_years WHERE is_active LIMIT 1) AS active_year,
           (SELECT count(*)::int FROM students WHERE is_active) AS students,
           (SELECT count(*)::int FROM teachers WHERE is_active) AS teachers,
           (SELECT count(*)::int FROM classes c JOIN academic_years y ON y.id=c.academic_year_id WHERE y.is_active) AS classes,
           (SELECT count(*)::int FROM subjects) AS subjects`);
  const { rows: today } = await pool.query(
    `SELECT status, count(*)::int AS n FROM attendance WHERE date = (now() AT TIME ZONE 'Asia/Jakarta')::date GROUP BY status`);
  res.json({ ...s, attendanceToday: Object.fromEntries(today.map((r) => [r.status, r.n])) });
}));

// Pilihan dropdown untuk semua halaman sekolah
school.get('/options', authorize('school.read'), wrap(async (req, res) => {
  const [years, classes, teachers, subjects] = await Promise.all([
    pool.query('SELECT id, name, semester, is_active FROM academic_years ORDER BY name DESC, semester'),
    pool.query(`SELECT c.id, c.name, c.grade_level, y.name AS year, y.is_active AS active_year
                  FROM classes c JOIN academic_years y ON y.id=c.academic_year_id ORDER BY y.is_active DESC, y.name DESC, c.grade_level, c.name`),
    pool.query('SELECT id, name FROM teachers WHERE is_active ORDER BY name'),
    pool.query('SELECT id, code, name FROM subjects ORDER BY name'),
  ]);
  res.json({ years: years.rows, classes: classes.rows, teachers: teachers.rows, subjects: subjects.rows });
}));

/* ---------- Tahun ajaran, kelas, guru, siswa, mapel, pengampu ---------- */
crud('/years', {
  table: 'academic_years', perms: ['school.read', 'school.manage'],
  fields: {
    name: { type: 'text', required: true, label: 'Tahun ajaran' },
    semester: { type: 'enum', values: ['Ganjil', 'Genap'], required: true, label: 'Semester' },
    is_active: { type: 'bool', label: 'Aktif' },
  },
  check: (d) => { if (d.name && !/^\d{4}\/\d{4}$/.test(d.name)) fail('Tahun ajaran berformat 2026/2027.'); if (d.is_active === null) d.is_active = false; },
  list: `SELECT y.*, (SELECT count(*)::int FROM classes c WHERE c.academic_year_id=y.id) AS class_count FROM academic_years y`,
  order: 'y.name DESC, y.semester',
  // Hanya satu tahun ajaran yang aktif
  after: (client, row) => row.is_active && client.query('UPDATE academic_years SET is_active=false WHERE id<>$1', [row.id]),
});

crud('/classes', {
  table: 'classes', perms: ['school.read', 'school.manage'],
  fields: {
    name: { type: 'text', required: true, label: 'Nama kelas' },
    grade_level: { type: 'int', required: true, min: 1, max: 12, label: 'Tingkat' },
    academic_year_id: { type: 'int', required: true, label: 'Tahun ajaran' },
    homeroom_teacher_id: { type: 'int', label: 'Wali kelas' },
  },
  list: `SELECT c.*, y.name AS year, y.semester, t.name AS homeroom_teacher,
                (SELECT count(*)::int FROM students s WHERE s.class_id=c.id AND s.is_active) AS student_count
           FROM classes c JOIN academic_years y ON y.id=c.academic_year_id LEFT JOIN teachers t ON t.id=c.homeroom_teacher_id`,
  order: 'y.name DESC, c.grade_level, c.name',
  filters: { academic_year_id: ['c.academic_year_id = $', Number] },
});

crud('/teachers', {
  table: 'teachers', perms: ['teachers.read', 'teachers.manage'],
  fields: {
    nip: { type: 'text', label: 'NIP' },
    name: { type: 'text', required: true, label: 'Nama' },
    gender: GENDER,
    phone: { type: 'text', label: 'Telepon' },
    email: { type: 'email', label: 'Email' },
    is_active: { type: 'bool', label: 'Aktif' },
  },
  check: (d, id) => { if (id == null && d.is_active === null) d.is_active = true; },
  list: `SELECT t.*, (SELECT string_agg(c.name, ', ' ORDER BY c.name) FROM classes c WHERE c.homeroom_teacher_id=t.id) AS homeroom_of FROM teachers t`,
  order: 't.name',
  filters: { q: ['(t.name ILIKE $ OR t.nip ILIKE $)', like] },
});

crud('/students', {
  table: 'students', perms: ['students.read', 'students.manage'],
  fields: {
    nis: { type: 'text', required: true, label: 'NIS' },
    nisn: { type: 'text', label: 'NISN' },
    name: { type: 'text', required: true, label: 'Nama' },
    gender: GENDER,
    birth_date: { type: 'date', label: 'Tanggal lahir' },
    class_id: { type: 'int', label: 'Kelas' },
    parent_name: { type: 'text', label: 'Nama orang tua/wali' },
    parent_phone: { type: 'text', label: 'Telepon orang tua/wali' },
    address: { type: 'text', label: 'Alamat' },
    is_active: { type: 'bool', label: 'Aktif' },
  },
  check: (d, id) => { if (id == null && d.is_active === null) d.is_active = true; },
  list: `SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id`,
  order: 'c.grade_level NULLS LAST, c.name, s.name',
  filters: {
    class_id: ['s.class_id = $', Number],
    q: ['(s.name ILIKE $ OR s.nis ILIKE $ OR s.nisn ILIKE $)', like],
  },
});

crud('/subjects', {
  table: 'subjects', perms: ['subjects.read', 'subjects.manage'],
  fields: {
    code: { type: 'text', required: true, label: 'Kode' },
    name: { type: 'text', required: true, label: 'Nama mapel' },
  },
  list: `SELECT m.*, (SELECT count(*)::int FROM class_subjects cs WHERE cs.subject_id=m.id) AS class_count FROM subjects m`,
  order: 'm.name',
});

crud('/class-subjects', {
  table: 'class_subjects', perms: ['subjects.read', 'subjects.manage'],
  fields: {
    class_id: { type: 'int', required: true, label: 'Kelas' },
    subject_id: { type: 'int', required: true, label: 'Mapel' },
    teacher_id: { type: 'int', label: 'Guru pengampu' },
  },
  list: `SELECT cs.*, c.name AS class_name, m.name AS subject_name, m.code AS subject_code, t.name AS teacher_name
           FROM class_subjects cs JOIN classes c ON c.id=cs.class_id JOIN subjects m ON m.id=cs.subject_id
           LEFT JOIN teachers t ON t.id=cs.teacher_id`,
  order: 'c.grade_level, c.name, m.name',
  filters: { class_id: ['cs.class_id = $', Number], teacher_id: ['cs.teacher_id = $', Number] },
});

/* ---------- Jadwal ---------- */
crud('/schedules', {
  table: 'schedules', perms: ['subjects.read', 'subjects.manage'],
  fields: {
    class_subject_id: { type: 'int', required: true, label: 'Mapel kelas' },
    day: { type: 'int', required: true, min: 1, max: 6, label: 'Hari' },
    start_time: { type: 'time', required: true, label: 'Jam mulai' },
    end_time: { type: 'time', required: true, label: 'Jam selesai' },
    room: { type: 'text', label: 'Ruang' },
  },
  // Cegah bentrok: kelas yang sama, atau guru yang sama, di jam yang tumpang tindih
  check: async (d, id) => {
    let cur = d;
    if (id != null) {
      const { rows: [old] } = await pool.query('SELECT * FROM schedules WHERE id=$1', [id]);
      if (!old) return;
      cur = { ...old, ...d };
    }
    if (cur.end_time <= cur.start_time) fail('Jam selesai harus setelah jam mulai.');
    const { rows: [clash] } = await pool.query(
      `SELECT m.name AS subject, c.name AS class_name, (cs.class_id = me.class_id) AS same_class
         FROM schedules s
         JOIN class_subjects cs ON cs.id=s.class_subject_id
         JOIN subjects m ON m.id=cs.subject_id JOIN classes c ON c.id=cs.class_id
         JOIN class_subjects me ON me.id=$1
        WHERE s.day=$2 AND s.start_time < $4::time AND s.end_time > $3::time AND s.id <> COALESCE($5, 0)
          AND (cs.class_id = me.class_id OR (me.teacher_id IS NOT NULL AND cs.teacher_id = me.teacher_id))
        LIMIT 1`,
      [cur.class_subject_id, cur.day, cur.start_time, cur.end_time, id]);
    if (clash) fail(clash.same_class
      ? `Bentrok dengan ${clash.subject} di kelas yang sama.`
      : `Guru pengampu sudah mengajar ${clash.subject} di kelas ${clash.class_name} pada jam itu.`);
  },
  list: `SELECT s.*, cs.class_id, c.name AS class_name, m.name AS subject_name, t.name AS teacher_name
           FROM schedules s JOIN class_subjects cs ON cs.id=s.class_subject_id
           JOIN classes c ON c.id=cs.class_id JOIN subjects m ON m.id=cs.subject_id
           LEFT JOIN teachers t ON t.id=cs.teacher_id`,
  order: 's.day, s.start_time',
  filters: { class_id: ['cs.class_id = $', Number], teacher_id: ['cs.teacher_id = $', Number] },
});

/* ---------- Absensi ---------- */
const needClassDate = (q) => {
  const classId = Number(q.class_id);
  if (!Number.isInteger(classId) || !DATE.test(q.date || '')) fail('Pilih kelas dan tanggal.');
  return [classId, q.date];
};

school.get('/attendance', authorize('attendance.read'), wrap(async (req, res) => {
  const [classId, date] = needClassDate(req.query);
  const { rows } = await pool.query(
    `SELECT s.id AS student_id, s.nis, s.name, a.status, a.note
       FROM students s LEFT JOIN attendance a ON a.student_id=s.id AND a.date=$2
      WHERE s.class_id=$1 AND s.is_active ORDER BY s.name`, [classId, date]);
  res.json({ items: rows });
}));

school.put('/attendance', authorize('attendance.manage'), wrap(async (req, res) => {
  const [classId, date] = needClassDate(req.body);
  const records = Array.isArray(req.body.records) ? req.body.records : fail('records harus berupa array.');
  const { rows } = await pool.query('SELECT id FROM students WHERE class_id=$1', [classId]);
  const inClass = new Set(rows.map((r) => r.id));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const r of records) {
      const sid = Number(r.student_id);
      if (!inClass.has(sid)) fail('Ada siswa yang bukan anggota kelas ini.');
      if (!r.status) { await client.query('DELETE FROM attendance WHERE student_id=$1 AND date=$2', [sid, date]); continue; }
      if (!['H', 'S', 'I', 'A'].includes(r.status)) fail('Status absensi harus H, S, I, atau A.');
      await client.query(
        `INSERT INTO attendance(student_id,date,status,note,recorded_by) VALUES($1,$2,$3,$4,$5)
         ON CONFLICT (student_id,date) DO UPDATE SET status=$3, note=$4, recorded_by=$5`,
        [sid, date, r.status, PARSE.text(r.note), req.user.id]);
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  res.status(204).end();
}));

school.get('/attendance/recap', authorize('attendance.read'), wrap(async (req, res) => {
  const classId = Number(req.query.class_id);
  const { from, to } = req.query;
  if (!Number.isInteger(classId) || !DATE.test(from || '') || !DATE.test(to || '')) fail('Pilih kelas dan rentang tanggal.');
  const { rows } = await pool.query(
    `SELECT s.id AS student_id, s.nis, s.name,
            count(*) FILTER (WHERE a.status='H')::int AS h, count(*) FILTER (WHERE a.status='S')::int AS s,
            count(*) FILTER (WHERE a.status='I')::int AS i, count(*) FILTER (WHERE a.status='A')::int AS a
       FROM students s LEFT JOIN attendance a ON a.student_id=s.id AND a.date BETWEEN $2 AND $3
      WHERE s.class_id=$1 AND s.is_active GROUP BY s.id ORDER BY s.name`, [classId, from, to]);
  res.json({ items: rows });
}));

/* ---------- Nilai ---------- */
const KINDS = ['tugas', 'uts', 'uas'];
school.get('/grades', authorize('grades.read'), wrap(async (req, res) => {
  const csId = Number(req.query.class_subject_id);
  if (!Number.isInteger(csId)) fail('Pilih mapel kelas.');
  const { rows } = await pool.query(
    `SELECT s.id AS student_id, s.nis, s.name,
            max(g.score) FILTER (WHERE g.kind='tugas') AS tugas,
            max(g.score) FILTER (WHERE g.kind='uts') AS uts,
            max(g.score) FILTER (WHERE g.kind='uas') AS uas
       FROM class_subjects cs JOIN students s ON s.class_id=cs.class_id AND s.is_active
       LEFT JOIN grades g ON g.student_id=s.id AND g.class_subject_id=cs.id
      WHERE cs.id=$1 GROUP BY s.id ORDER BY s.name`, [csId]);
  res.json({ items: rows });
}));

school.put('/grades', authorize('grades.manage'), wrap(async (req, res) => {
  const csId = Number(req.body.class_subject_id);
  const records = Array.isArray(req.body.records) ? req.body.records : fail('records harus berupa array.');
  const { rows } = await pool.query(
    'SELECT s.id FROM class_subjects cs JOIN students s ON s.class_id=cs.class_id WHERE cs.id=$1', [csId]);
  const inClass = new Set(rows.map((r) => r.id));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const r of records) {
      const sid = Number(r.student_id);
      if (!inClass.has(sid)) fail('Ada siswa yang bukan anggota kelas ini.');
      for (const kind of KINDS) {
        if (r[kind] === undefined) continue;
        if (r[kind] === null || r[kind] === '') {
          await client.query('DELETE FROM grades WHERE student_id=$1 AND class_subject_id=$2 AND kind=$3', [sid, csId, kind]);
          continue;
        }
        const score = Number(r[kind]);
        if (!(score >= 0 && score <= 100)) fail('Nilai harus angka 0–100.');
        await client.query(
          `INSERT INTO grades(student_id,class_subject_id,kind,score) VALUES($1,$2,$3,$4)
           ON CONFLICT (student_id,class_subject_id,kind) DO UPDATE SET score=$4`, [sid, csId, kind, score]);
      }
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  res.status(204).end();
}));

// Error validasi -> 400 (dipasang terakhir agar menangkap error dari semua route di atas)
school.use((err, req, res, next) => (err instanceof Invalid ? res.status(400).json({ message: err.message }) : next(err)));
