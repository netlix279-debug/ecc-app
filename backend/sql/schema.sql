CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS permissions (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  description TEXT,
  module TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id INT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role_id INT NOT NULL REFERENCES roles(id),
  is_active BOOLEAN NOT NULL DEFAULT true,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

/* ===================== Manajemen Sekolah ===================== */
CREATE TABLE IF NOT EXISTS school_profile (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name TEXT NOT NULL DEFAULT 'Nama Sekolah',
  npsn TEXT, address TEXT, phone TEXT, email TEXT, headmaster TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO school_profile(id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS academic_years (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,                     -- contoh: 2026/2027
  semester TEXT NOT NULL DEFAULT 'Ganjil' CHECK (semester IN ('Ganjil','Genap')),
  is_active BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (name, semester)
);

CREATE TABLE IF NOT EXISTS teachers (
  id SERIAL PRIMARY KEY,
  nip TEXT UNIQUE,
  name TEXT NOT NULL,
  gender TEXT CHECK (gender IN ('L','P')),
  phone TEXT, email TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS classes (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,                     -- contoh: 7A
  grade_level INT NOT NULL CHECK (grade_level BETWEEN 1 AND 12),
  academic_year_id INT NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  homeroom_teacher_id INT REFERENCES teachers(id) ON DELETE SET NULL,
  UNIQUE (academic_year_id, name)
);

CREATE TABLE IF NOT EXISTS students (
  id SERIAL PRIMARY KEY,
  nis TEXT UNIQUE NOT NULL,
  nisn TEXT UNIQUE,
  name TEXT NOT NULL,
  gender TEXT CHECK (gender IN ('L','P')),
  birth_date DATE,
  parent_name TEXT, parent_phone TEXT, address TEXT,
  class_id INT REFERENCES classes(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subjects (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL
);

-- Pengampu: mapel X di kelas Y diajar guru Z
CREATE TABLE IF NOT EXISTS class_subjects (
  id SERIAL PRIMARY KEY,
  class_id INT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  teacher_id INT REFERENCES teachers(id) ON DELETE SET NULL,
  UNIQUE (class_id, subject_id)
);

CREATE TABLE IF NOT EXISTS schedules (
  id SERIAL PRIMARY KEY,
  class_subject_id INT NOT NULL REFERENCES class_subjects(id) ON DELETE CASCADE,
  day INT NOT NULL CHECK (day BETWEEN 1 AND 6),   -- 1=Senin ... 6=Sabtu
  start_time TIME NOT NULL,
  end_time TIME NOT NULL CHECK (end_time > start_time),
  room TEXT
);

CREATE TABLE IF NOT EXISTS attendance (
  student_id INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  status CHAR(1) NOT NULL CHECK (status IN ('H','S','I','A')),  -- Hadir/Sakit/Izin/Alpa
  note TEXT,
  recorded_by INT REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (student_id, date)
);

CREATE TABLE IF NOT EXISTS grades (
  student_id INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  class_subject_id INT NOT NULL REFERENCES class_subjects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('tugas','uts','uas')),
  score NUMERIC(5,2) NOT NULL CHECK (score BETWEEN 0 AND 100),
  PRIMARY KEY (student_id, class_subject_id, kind)
);

CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT);
