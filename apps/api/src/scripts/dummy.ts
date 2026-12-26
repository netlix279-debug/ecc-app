import { buildSnapshot } from '../modules/raport/routes';
import { createCourseFee, createUjianTagihan, nextNomor } from '../modules/keuangan/service';
import { ASAL_INFO, TUJUAN_KURSUS, type Role } from '@ecc/shared';
import type { Db } from '../core/db';
import { hashPassword } from '../core/security';

/**
 * Data dummy untuk mencoba aplikasi. Semua baris dummy bisa dikenali:
 * email @dummy.ecc.id, ruang berawalan "D-", dan data master ber-created_by NULL.
 * Script ini TIDAK PERNAH mengubah atau menghapus akun ber-role Admin atau SA. Akun contoh Admin hanya dibuat untuk percobaan lokal, dengan `denganAdmin`.
 */
export const DUMMY_DOMAIN = '@dummy.ecc.id';

const NAMA = ['Andi', 'Budi', 'Citra', 'Dewi', 'Eka', 'Fajar', 'Gita', 'Hadi', 'Indah', 'Joko', 'Kiki', 'Lina', 'Mira', 'Nando', 'Oka', 'Putri', 'Raka', 'Sari', 'Tono', 'Umi'];
const BELAKANG = ['Pratama', 'Wijaya', 'Santoso', 'Lestari', 'Hidayat', 'Kusuma', 'Saputra', 'Permata', 'Nugroho', 'Rahayu'];
const GURU = ['Ibu Ratna', 'Pak Bambang', 'Ibu Siti', 'Pak Hendra', 'Ibu Maya', 'Pak Dedi', 'Ibu Wulan', 'Pak Rudi', 'Ibu Nia', 'Pak Agus', 'Ibu Tika', 'Pak Yoga'];
const BUKU: [string, string, number, number, string][] = [
  ['English Grammar in Use 1', 'Erlangga', 95000, 70000, 'inggris'], ['English Grammar in Use 2', 'Erlangga', 98000, 72000, 'inggris'],
  ['Let\'s Speak English A1', 'Gramedia', 85000, 60000, 'inggris'], ['Reading Skills Intermediate', 'Pearson', 120000, 90000, 'inggris'],
  ['TOEFL Preparation', 'Pearson', 175000, 130000, 'inggris'], ['Calistung Seru', 'Tiga Serangkai', 45000, 30000, 'bimbel'],
  ['Matematika SD Kelas 4', 'Erlangga', 65000, 45000, 'bimbel'], ['IPA SD Kelas 5', 'Erlangga', 68000, 48000, 'bimbel'],
  ['Matematika SMP Kelas 2', 'Yudhistira', 78000, 55000, 'bimbel'], ['Fisika SMA Kelas 1', 'Yudhistira', 92000, 65000, 'bimbel'],
  ['Kimia SMA Kelas 2', 'Erlangga', 94000, 66000, 'bimbel'], ['Belajar Scratch', 'Elex Media', 89000, 62000, 'coding'],
  ['Python untuk Pemula', 'Informatika', 110000, 80000, 'coding'], ['Web dengan HTML dan CSS', 'Informatika', 105000, 75000, 'coding'],
];
const SLOT: [string, string][] = [['08:00', '09:30'], ['10:00', '11:30'], ['13:00', '14:30'], ['15:00', '16:30']];
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

/** Pseudo-acak deterministik supaya hasil tiap kali sama. */
function rng(seed = 7) { let s = seed; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; }

/** Akun contoh, satu untuk tiap cara kerja. Guru dan siswa dibuat bersama datanya di seedDummy. */
const AKUN: { email: string; nama: string; peran: Role; program?: string[]; level?: [program: string, jumlah: number] }[] = [
  { email: 'koor.inggris', nama: 'Koordinator Bahasa Inggris Contoh', peran: 'KoorProgram', program: ['inggris'] },
  { email: 'koor.bimbel', nama: 'Koordinator Bimbel dan Coding Contoh', peran: 'KoorProgram', program: ['bimbel', 'coding'] },
  { email: 'level.inggris', nama: 'Koordinator Level Inggris Contoh', peran: 'KoorLevel', level: ['inggris', 2] },
  { email: 'level.bimbel', nama: 'Koordinator Level Bimbel Contoh', peran: 'KoorLevel', level: ['bimbel', 3] },
  { email: 'front', nama: 'Front Office Contoh', peran: 'FrontOffice' },
  { email: 'keuangan', nama: 'HR dan Keuangan Contoh', peran: 'HRKeuangan' },
  { email: 'staff', nama: 'Staff Contoh', peran: 'Staff' },
  { email: 'principal', nama: 'Principal Contoh', peran: 'Principal' },
  { email: 'admin', nama: 'Admin Contoh', peran: 'Admin' },
];

/** Akun contoh per peran. Yang emailnya sudah ada tidak diubah, jadi aman dijalankan berulang. Mengembalikan akun yang baru dibuat. */
export async function seedAkunPeran(db: Db, opts: { password: string; denganAdmin?: boolean }) {
  const hash = await hashPassword(opts.password);
  const baru: { email: string; peran: Role }[] = [];
  await db.transaction(async (tx) => {
    for (const a of AKUN) {
      if (a.peran === 'Admin' && !opts.denganAdmin) continue;
      const email = a.email + DUMMY_DOMAIN;
      const [u] = await tx.query<{ id: string }>('INSERT INTO users (name, email, password_hash) SELECT $1, $2, $3 WHERE NOT EXISTS (SELECT 1 FROM users WHERE lower(email) = $2) RETURNING id', [a.nama, email, hash]);
      if (!u) continue;
      await tx.query('INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = $2', [u.id, a.peran]);
      if (a.program) await tx.query('INSERT INTO user_program (user_id, program_id) SELECT $1, id FROM programs WHERE code = ANY($2::text[])', [u.id, a.program]);
      if (a.level) await tx.query(`INSERT INTO user_level (user_id, level_id) SELECT $1, l.id FROM levels l JOIN programs p ON p.id = l.program_id
        WHERE p.code = $2 AND l.status = 'approved' AND l.nama <> 'Placement Test' ORDER BY l.urutan LIMIT $3`, [u.id, a.level[0], a.level[1]]);
      baru.push({ email, peran: a.peran });
    }
  });
  return baru;
}

/** Menyesuaikan data dummy lama dengan aturan sekarang: buku punya level, guru punya program, dan jenis ujian mengikuti programnya. Data yang dibuat pengguna tidak disentuh. */
export async function rapikanDummy(db: Db) {
  const n = async (sql: string) => (await db.query(sql)).length;
  return {
    buku: await n(`UPDATE buku b SET level_id = (SELECT l.id FROM levels l WHERE l.program_id = b.program_id AND l.status = 'approved' AND l.nama <> 'Placement Test' ORDER BY l.urutan LIMIT 1)
      WHERE b.created_by IS NULL AND b.level_id IS NULL AND b.program_id IS NOT NULL RETURNING b.id`),
    guru: await n(`UPDATE guru g SET program_ids = x.ids FROM (SELECT guru_id, array_agg(DISTINCT program_id ORDER BY program_id) AS ids FROM jadwal GROUP BY guru_id) x
      WHERE x.guru_id = g.id AND g.email LIKE '%${DUMMY_DOMAIN}' AND g.program_ids = '{}' RETURNING g.id`),
    ujian: await n(`UPDATE ujian u SET jenis = CASE p.code WHEN 'inggris' THEN 'ujian' ELSE 'tryout' END FROM programs p
      WHERE p.id = u.program_id AND u.created_by IS NULL AND ((p.code = 'inggris' AND u.jenis = 'tryout') OR (p.code = 'bimbel' AND u.jenis = 'ujian')) RETURNING u.id`)
      + await n(`UPDATE ujian u SET aktif = false FROM programs p WHERE p.id = u.program_id AND p.code = 'coding' AND u.created_by IS NULL AND u.aktif RETURNING u.id`),
  };
}

/**
 * Isian yang baru ada sejak migrasi 025 untuk siswa dummy: data pendaftaran tambahan, izin promosi, dan nilai tahun lalu
 * yang sedikit lebih tinggi supaya perbandingannya terlihat. Hanya mengisi yang masih kosong, jadi aman dijalankan berulang.
 */
export async function lengkapiDummy(db: Db) {
  const siswa = await db.query<{ id: string }>(`SELECT id FROM siswa WHERE email LIKE '%${DUMMY_DOMAIN}' AND kecamatan IS NULL AND asal_info IS NULL ORDER BY email`);
  for (const [i, s] of siswa.entries())
    await db.query('UPDATE siswa SET kelas_sekolah = $2, kecamatan = $3, asal_info = $4, tujuan_kursus = $5, setuju_promosi = $6, setuju_promosi_at = CASE WHEN $6 THEN now() END WHERE id = $1',
      [s.id, `Kelas ${1 + (i % 12)}`, ['Tebet', 'Cilandak', 'Kebayoran Baru', 'Pancoran'][i % 4], ASAL_INFO[i % ASAL_INFO.length], TUJUAN_KURSUS[i % TUJUAN_KURSUS.length], i % 3 === 0]);
  const nilai = await db.query(`INSERT INTO nilai_bulanan (siswa_id, komponen_id, bulan, nilai)
    SELECT n.siswa_id, n.komponen_id, (date_trunc('month', now() AT TIME ZONE 'Asia/Jakarta') - g.mundur)::date, CASE WHEN g.dulu THEN least(100, n.nilai + 6) ELSE n.nilai END
      FROM nilai n JOIN siswa s ON s.id = n.siswa_id AND s.email LIKE '%${DUMMY_DOMAIN}' CROSS JOIN (VALUES (interval '0 months', false), (interval '1 year', true)) AS g(mundur, dulu)
    ON CONFLICT DO NOTHING RETURNING siswa_id`);
  return { siswa: siswa.length, nilai: nilai.length };
}

export async function resetDummy(db: Db) {
  await db.transaction(async (tx) => {
    const adminLike = `EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.code IN ('SA','Admin'))`;
    await tx.query(`DELETE FROM siswa WHERE email LIKE '%${DUMMY_DOMAIN}'`);
    await tx.query(`DELETE FROM registrasi WHERE email LIKE '%${DUMMY_DOMAIN}'`);
    // payroll yang hanya berisi akun dummy ikut dibuang; yang memuat pegawai sungguhan dibiarkan
    const pegawaiDummy = `SELECT pg.id FROM payroll_pegawai pg JOIN users u ON u.id = pg.user_id WHERE u.email LIKE '%${DUMMY_DOMAIN}'`;
    await tx.query(`DELETE FROM payroll p WHERE NOT EXISTS (SELECT 1 FROM payroll_slip s WHERE s.payroll_id = p.id AND s.pegawai_id NOT IN (${pegawaiDummy}))`);
    await tx.query(`DELETE FROM payroll_pinjaman WHERE pegawai_id IN (${pegawaiDummy})`);
    await tx.query(`DELETE FROM payroll_pegawai WHERE id IN (${pegawaiDummy})`);
    await tx.query(`DELETE FROM ujian WHERE created_by IS NULL`);
    // jadwal dummy yang dipakai ujian buatan pengguna dilepas dulu, karena akan dihapus di bawah
    await tx.query(`DELETE FROM ujian_jadwal WHERE jadwal_id IN (SELECT id FROM jadwal WHERE created_by IS NULL)`);
    await tx.query(`DELETE FROM tarif WHERE created_by IS NULL`);
    await tx.query(`DELETE FROM pesan WHERE created_by IS NULL`);
    await tx.query(`DELETE FROM jadwal WHERE created_by IS NULL`);
    await tx.query(`DELETE FROM buku WHERE created_by IS NULL`);
    await tx.query(`DELETE FROM guru WHERE created_by IS NULL AND email LIKE '%${DUMMY_DOMAIN}'`);
    await tx.query(`DELETE FROM ruang WHERE kode LIKE 'D-%'`);
    await tx.query(`DELETE FROM tarif_usulan WHERE requested_by IN (SELECT id FROM users WHERE email LIKE '%${DUMMY_DOMAIN}')`);
    await tx.query(`DELETE FROM users u WHERE u.email LIKE '%${DUMMY_DOMAIN}' AND NOT ${adminLike}`);
  });
}

/** `masterOnly`: hanya guru (beserta akun login), ruang, buku, jadwal, dan tarif; tanpa siswa dan transaksi. */
export async function seedDummy(db: Db, opts: { password: string; masterOnly?: boolean }) {
  const [already] = await db.query(`SELECT 1 FROM siswa WHERE email LIKE '%${DUMMY_DOMAIN}' UNION ALL SELECT 1 FROM guru WHERE email LIKE '%${DUMMY_DOMAIN}' LIMIT 1`);
  if (already) return { skipped: true as const };
  const rnd = rng();
  const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
  const hash = await hashPassword(opts.password);
  const counts: Record<string, number> = {};
  const bump = (k: string, n = 1) => { counts[k] = (counts[k] ?? 0) + n; };

  await db.transaction(async (tx) => {
    const programs = await tx.query<{ id: number; code: string }>('SELECT id, code FROM programs');
    const pid = Object.fromEntries(programs.map((p) => [p.code, p.id])) as Record<string, number>;
    const levels = await tx.query<{ id: string; program_id: number; nama: string }>(`SELECT id, program_id, nama FROM levels WHERE status = 'approved' ORDER BY program_id, urutan`);
    const levelsOf = (prog: string) => levels.filter((l) => l.program_id === pid[prog]);

    // --- guru beserta akun login ---
    const guruIds: string[] = [];
    for (const [i, nama] of GURU.entries()) {
      const email = `guru${i + 1}${DUMMY_DOMAIN}`;
      const [u] = await tx.query<{ id: string }>('INSERT INTO users (name, email, password_hash) VALUES ($1,$2,$3) RETURNING id', [nama, email, hash]);
      await tx.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = 'Guru'`, [u!.id]);
      const [g] = await tx.query<{ id: string }>(
        `INSERT INTO guru (nama, email, hp, alamat, user_id, status) VALUES ($1,$2,$3,$4,$5,'approved') RETURNING id`,
        [nama, email, `0812000${String(1000 + i)}`, `Jl. Pendidikan No. ${i + 1}, Jakarta`, u!.id]);
      guruIds.push(g!.id);
    }
    bump('guru', guruIds.length);
    bump('akun guru', guruIds.length);

    // --- ruang ---
    const ruangIds: string[] = [];
    for (let i = 1; i <= 10; i++) {
      const [r] = await tx.query<{ id: string }>(`INSERT INTO ruang (kode, nama, kapasitas) VALUES ($1,$2,$3) RETURNING id`, [`D-${100 + i}`, `Ruang ${100 + i}`, 8 + (i % 4) * 4]);
      ruangIds.push(r!.id);
    }
    bump('ruang', ruangIds.length);

    // --- buku (12 disetujui, 2 menunggu approval) ---
    for (const [i, [judul, penerbit, jual, beli, prog]] of BUKU.entries()) {
      const lv = pick(levelsOf(prog));
      await tx.query(
        `INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, program_id, level_id, hp_sales, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [judul, penerbit, jual, beli, 5 + Math.floor(rnd() * 40), pid[prog], lv.id, `08139${String(100000 + i * 137).slice(0, 6)}`, i >= BUKU.length - 2 ? 'pending' : 'approved']);
    }
    // buku per level: buku utama dan buku latihan, dipilih saat daftar atau ganti level. Placement Test tidak punya buku.
    let nBukuLevel = 0;
    const PENERBIT: Record<string, string> = { inggris: 'Pearson', bimbel: 'Erlangga', coding: 'Informatika' };
    for (const prog of Object.keys(pid)) {
      for (const [i, lv] of levelsOf(prog).filter((l) => l.nama !== 'Placement Test').entries()) {
        const jual = 70000 + i * 8000 + (prog === 'coding' ? 20000 : 0);
        for (const [judul, harga] of [[`Buku Utama ${lv.nama}`, jual], [`Latihan ${lv.nama}`, Math.round(jual * 0.6 / 1000) * 1000]] as const)
          await tx.query(
            `INSERT INTO buku (judul, penerbit, harga_jual, harga_beli, stok, program_id, level_id, status) VALUES ($1,$2,$3,$4,$5,$6,$7,'approved')`,
            [judul, PENERBIT[prog] ?? 'Gramedia', harga, Math.round(harga * 0.72 / 1000) * 1000, judul === 'Latihan Elementary' ? 3 : 10 + Math.floor(rnd() * 30), pid[prog], lv.id]);
        nBukuLevel += 2;
      }
    }
    bump('buku', BUKU.length + nBukuLevel);

    // --- jadwal: kombinasi (hari, slot) unik sehingga tidak bentrok ---
    const combos = [['inggris', 0], ['inggris', 2], ['inggris', 4], ['bimbel', 0], ['bimbel', 5], ['bimbel', 7], ['bimbel', 9], ['bimbel', 12], ['coding', 0], ['coding', 1], ['coding', 2]] as const;
    const jadwal: { id: string; program: string; level_id: string; hari: number }[] = [];
    for (let i = 0; i < 16; i++) {
      const [prog, li] = combos[i % combos.length]!;
      const lvl = levelsOf(prog)[Math.min(li + Math.floor(i / combos.length), levelsOf(prog).length - 1)]!;
      const hari = 1 + (i % 6), slot = SLOT[Math.floor(i / 6) % 4]!;
      const [j] = await tx.query<{ id: string }>(
        `INSERT INTO jadwal (program_id, level_id, guru_id, ruang_id, hari, jam_mulai, jam_selesai, tanggal_mulai, tanggal_selesai, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'2026-07-01','2027-06-30','approved') RETURNING id`,
        [pid[prog], lvl.id, guruIds[i % guruIds.length], ruangIds[i % ruangIds.length], hari, slot[0], slot[1]]);
      jadwal.push({ id: j!.id, program: prog, level_id: lvl.id, hari });
    }
    bump('jadwal', jadwal.length);
    await rapikanDummy(tx);

    // --- tarif course fee (tarif yang sudah ada tidak diubah) ---
    const harga: Record<string, [number, number, number]> = { inggris: [350000, 1250000, 1800000], bimbel: [400000, 1450000, 2100000], coding: [500000, 1800000, 2600000] };
    let nTarif = 0;
    for (const [kode, [b, p4, p6]] of Object.entries(harga)) for (const [tipe, hg] of [['bulanan', b], ['paket4', p4], ['paket6', p6]] as const) {
      const ins = await tx.query(`INSERT INTO tarif (program_id, level_id, tipe, harga) VALUES ($1,NULL,$2,$3) ON CONFLICT DO NOTHING RETURNING id`, [pid[kode], tipe, hg]);
      nTarif += ins.length;
    }
    bump('tarif', nTarif);
    if (opts.masterOnly) return;

    // --- siswa 30 orang (12 pertama punya akun login), enrollment di level yang ada jadwalnya ---
    const siswa: { id: string; jadwalIdx: number[] }[] = [];
    for (let i = 1; i <= 30; i++) {
      const nama = `${NAMA[i % NAMA.length]} ${pick(BELAKANG)}`;
      const lahir = `${2008 + (i % 12)}-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 27)).padStart(2, '0')}`;
      const minor = 2026 - Number(lahir.slice(0, 4)) < 18;
      let userId: string | null = null;
      if (i <= 12) {
        const [u] = await tx.query<{ id: string }>('INSERT INTO users (name, email, password_hash) VALUES ($1,$2,$3) RETURNING id', [nama, `siswa${String(i).padStart(2, '0')}${DUMMY_DOMAIN}`, hash]);
        userId = u!.id;
        await tx.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = 'Siswa'`, [userId]);
      }
      const [no] = await tx.query<{ n: string }>(`SELECT nextval('siswa_no_seq')::text AS n`);
      const [s] = await tx.query<{ id: string }>(
        `INSERT INTO siswa (no_induk, user_id, nama, tgl_lahir, jenis_kelamin, alamat, hp, email, sekolah, wali_nama, wali_hp, wali_hubungan, status, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'2026-09-15T03:00:00Z') RETURNING id`,
        [`ECC2026${no!.n.padStart(4, '0')}`, userId, nama, lahir, i % 2 ? 'L' : 'P', `Jl. Melati No. ${i}, Jakarta`, `0857${String(1000000 + i * 311).slice(0, 7)}`,
         `siswa${String(i).padStart(2, '0')}${DUMMY_DOMAIN}`, `SD/SMP/SMA Negeri ${1 + (i % 9)}`,
         minor ? `Wali ${nama.split(' ')[0]}` : null, minor ? `0813${String(2000000 + i * 97).slice(0, 7)}` : null, minor ? 'Orang tua' : null, i === 30 ? 'inactive' : 'active']);
      const idx = [i % jadwal.length];
      if (i % 5 === 0) idx.push((i + 3) % jadwal.length);
      const used = new Set<string>();
      const myJ: number[] = [];
      for (const k of idx) {
        const j = jadwal[k]!;
        if (used.has(j.program)) continue;
        used.add(j.program); myJ.push(k);
        await tx.query('INSERT INTO enrollment (siswa_id, program_id, level_id, gratis, mulai) VALUES ($1,$2,$3,$4,\'2026-09-15\')', [s!.id, pid[j.program], j.level_id, myJ.length > 1 && i % 10 === 0]);
      }
      siswa.push({ id: s!.id, jadwalIdx: myJ });
    }
    bump('siswa', siswa.length);
    bump('akun siswa', 12);

    // --- komponen nilai + nilai ---
    const levelIds = [...new Set(jadwal.map((j) => j.level_id))];
    for (const lv of levelIds) {
      const [has] = await tx.query('SELECT 1 FROM komponen_nilai WHERE level_id = $1 LIMIT 1', [lv]);
      if (has) continue;
      for (const [u, [nama, bobot]] of ([['Tugas', 30], ['UTS', 30], ['UAS', 40]] as [string, number][]).entries())
        await tx.query('INSERT INTO komponen_nilai (level_id, nama, bobot, urutan) VALUES ($1,$2,$3,$4)', [lv, nama, bobot, u + 1]);
    }
    const nilaiRows = await tx.query<{ siswa_id: string; komponen_id: string }>(
      `SELECT e.siswa_id, k.id AS komponen_id FROM enrollment e JOIN siswa s ON s.id = e.siswa_id AND s.email LIKE '%${DUMMY_DOMAIN}' JOIN komponen_nilai k ON k.level_id = e.level_id WHERE e.status = 'active'`);
    for (const r of nilaiRows) {
      if (rnd() < 0.15) continue; // sebagian belum dinilai
      await tx.query('INSERT INTO nilai (siswa_id, komponen_id, nilai) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [r.siswa_id, r.komponen_id, 55 + Math.floor(rnd() * 45)]);
    }
    bump('nilai', nilaiRows.length);

    // --- absensi: 4 pertemuan terakhir tiap jadwal (tanggal yang cocok hari jadwal) ---
    let abs = 0;
    for (const [k, j] of jadwal.entries()) {
      const peserta = siswa.filter((s) => s.jadwalIdx.includes(k));
      if (!peserta.length) continue;
      const tanggal = await tx.query<{ d: string }>(
        `SELECT d::date::text AS d FROM generate_series('2026-07-01'::date, (now() AT TIME ZONE 'Asia/Jakarta')::date - 1, '1 day') d WHERE extract(isodow FROM d) = $1 ORDER BY d DESC LIMIT 4`, [j.hari]);
      for (const { d } of tanggal)
        for (const s of peserta) {
          const x = rnd();
          await tx.query('INSERT INTO absensi (jadwal_id, siswa_id, tanggal, status) VALUES ($1,$2,$3,$4)', [j.id, s.id, d, x < 0.75 ? 'hadir' : x < 0.85 ? 'izin' : x < 0.93 ? 'sakit' : 'alpa']);
          abs++;
        }
    }
    // satu siswa Bahasa Inggris tidak masuk 3 kali terakhir, supaya alert dan Beranda koordinator ada isinya
    await tx.query(`UPDATE absensi a SET status = 'alpa' FROM (
        SELECT id FROM absensi WHERE siswa_id = (SELECT a.siswa_id FROM absensi a JOIN jadwal j ON j.id = a.jadwal_id JOIN siswa s ON s.id = a.siswa_id JOIN levels l ON l.id = j.level_id
          WHERE j.program_id = $1 AND l.nama <> 'Placement Test' GROUP BY a.siswa_id HAVING count(DISTINCT j.program_id) = 1 AND count(*) >= 4 ORDER BY min(l.urutan), min(s.email) LIMIT 1)
        ORDER BY tanggal DESC LIMIT 3) x WHERE a.id = x.id`, [pid.inggris]);
    bump('absensi', abs);

    // --- ujian & try out ---
    const ujian: [string, 'ujian' | 'tryout', string, number, string][] = [
      ['Ujian Akhir Semester Inggris', 'ujian', 'inggris', 0, '2026-12-15'], ['Ujian Simulasi TOEFL 1', 'ujian', 'inggris', 75000, '2027-01-20'],
      ['Try Out UTBK', 'tryout', 'bimbel', 100000, '2027-02-10'],
    ];
    for (let n = 1; n <= 6; n++) ujian.push([`Try Out Mingguan ${n}`, 'tryout', 'bimbel', 25000, `2027-04-${String(n * 4).padStart(2, '0')}`]);
    for (const [nama, jenis, prog, biaya, tgl] of ujian) {
      const [u] = await tx.query<{ id: string }>('INSERT INTO ujian (nama, jenis, program_id, tanggal, biaya, jam_mulai, jam_selesai, ruang_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id', [nama, jenis, pid[prog], tgl, biaya, '07:00', '08:30', ruangIds[0]]);
      const elig = await tx.query<{ siswa_id: string }>(
        `SELECT e.siswa_id FROM enrollment e JOIN siswa s ON s.id = e.siswa_id AND s.email LIKE '%${DUMMY_DOMAIN}' WHERE e.program_id = $1 AND e.status = 'active' LIMIT 12`, [pid[prog]]);
      for (const e of elig) await tx.query('INSERT INTO ujian_peserta (ujian_id, siswa_id, nilai) VALUES ($1,$2,$3)', [u!.id, e.siswa_id, tgl < '2026-12-21' ? 60 + Math.floor(rnd() * 40) : null]);
    }
    // ujian untuk satu kelas saja, 20 hari lagi; ruang dan pesertanya sengaja kosong
    const kelasUjian = jadwal.find((j) => j.program === 'inggris' && levels.find((l) => l.id === j.level_id)?.nama !== 'Placement Test')!;
    const [uk] = await tx.query<{ id: string }>(`INSERT INTO ujian (nama, jenis, program_id, level_id, tanggal, biaya, jam_mulai, jam_selesai) VALUES ('Ujian Kenaikan Level per Kelas','ujian',$1,$2,(now() AT TIME ZONE 'Asia/Jakarta')::date + 20,50000,'09:00','10:30') RETURNING id`, [pid.inggris, kelasUjian.level_id]);
    await tx.query('INSERT INTO ujian_jadwal (ujian_id, jadwal_id) VALUES ($1,$2)', [uk!.id, kelasUjian.id]);
    bump('ujian', ujian.length + 1);
    await lengkapiDummy(tx);

    // --- registrasi masuk: 10 menunggu (beberapa sudah bukti), 2 ditolak ---
    for (let i = 1; i <= 12; i++) {
      const nama = `${pick(NAMA)} ${pick(BELAKANG)}`;
      const prog = ['inggris', 'bimbel', 'coding'][i % 3]!;
      const lvl = pick(levelsOf(prog));
      const [r] = await tx.query<{ id: string }>(
        `INSERT INTO registrasi (kode, status, nama, tgl_lahir, jenis_kelamin, hp, email, wali_nama, wali_hp, biaya, bukti_nama, bukti_tipe, bukti_data, reason)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
        [`REG-DUMMY${String(i).padStart(4, '0')}`, i > 10 ? 'rejected' : 'pending', nama, `${2009 + (i % 8)}-0${1 + (i % 9)}-1${i % 9}`, i % 2 ? 'L' : 'P', `0858${String(3000000 + i * 211).slice(0, 7)}`,
         `calon${String(i).padStart(2, '0')}${DUMMY_DOMAIN}`, `Wali ${nama.split(' ')[0]}`, `0819${String(4000000 + i * 53).slice(0, 7)}`, 150000,
         i % 2 ? 'bukti.png' : null, i % 2 ? 'image/png' : null, i % 2 ? PNG : null, i > 10 ? 'Data tidak lengkap (dummy)' : null]);
      await tx.query('INSERT INTO registrasi_program (registrasi_id, program_id, level_id) VALUES ($1,$2,$3)', [r!.id, pid[prog], lvl.id]);
    }
    bump('registrasi', 12);

    // --- raport: draft untuk semua enrollment dummy; yang nilainya lengkap sebagian diterbitkan ---
    const renr = await tx.query<{ siswa_id: string; program_id: number; level_id: string }>(
      `SELECT e.siswa_id, e.program_id, e.level_id FROM enrollment e JOIN siswa s ON s.id = e.siswa_id AND s.email LIKE '%${DUMMY_DOMAIN}' WHERE e.status = 'active' ORDER BY s.email`);
    let nRaport = 0;
    for (const [i, e] of renr.entries()) {
      const { snapshot, rata } = await buildSnapshot(tx, e.siswa_id, e.program_id, e.level_id);
      const terbit = snapshot.lengkap && i % 5 !== 0;
      await tx.query(
        `INSERT INTO raport (siswa_id, program_id, level_id, periode, status, snapshot, rata_rata, catatan, diterbitkan_at) VALUES ($1,$2,$3,'Semester Ganjil 2026',$4,$5::jsonb,$6,$7,$8)`,
        [e.siswa_id, e.program_id, e.level_id, terbit ? 'terbit' : 'draft', JSON.stringify(snapshot), rata, terbit ? 'Perkembangan baik, pertahankan (dummy).' : null, terbit ? '2026-12-18T03:00:00Z' : null]);
      nRaport++;
    }
    bump('raport', nRaport);

    // --- pesan (dua terkirim ke inbox siswa, sisanya menunggu/ditolak) dan pengajuan ubah data ---
    const ds = await tx.query<{ id: string; nama: string }>(`SELECT id, nama FROM siswa WHERE email LIKE '%${DUMMY_DOMAIN}' ORDER BY email`);
    const kirim = async (jenis: 'umum' | 'tagihan', judul: string, isi: string) => {
      const [p] = await tx.query<{ id: string }>(
        `INSERT INTO pesan (jenis, judul, isi, kanal, target, status, decided_at, sent_at, jumlah_siswa) VALUES ($1,$2,$3,ARRAY['inapp'],'{"tipe":"semua"}'::jsonb,'terkirim',now(),now(),$4) RETURNING id`, [jenis, judul, isi, ds.length]);
      for (const x of ds) await tx.query(`INSERT INTO pesan_penerima (pesan_id, siswa_id, kanal, isi, status) VALUES ($1,$2,'inapp',$3,'terkirim')`, [p!.id, x.id, isi.replace('{nama}', x.nama)]);
    };
    await kirim('umum', 'Libur akhir tahun', 'Halo {nama}, kelas libur 24 Des 2026 sampai 2 Jan 2027. Sampai jumpa di tahun baru! (dummy)');
    await kirim('tagihan', 'Pengingat tagihan Desember', 'Halo {nama}, mohon cek tagihan biaya kursus Anda di menu Tagihan. Abaikan jika sudah membayar. (dummy)');
    for (const [st, judul, prog] of [['pending', 'Jadwal try out Januari', 'bimbel'], ['pending', 'Info buku baru', 'inggris'], ['rejected', 'Promo kilat', 'coding']] as const)
      await tx.query(`INSERT INTO pesan (jenis, judul, isi, kanal, target, status, reason, program_ids) VALUES ('umum',$1,'Isi pesan contoh untuk {nama}. (dummy)',ARRAY['inapp'],$4::jsonb,$2,$3,$5)`, [judul, st, st === 'rejected' ? 'Terlalu promosi (dummy)' : null, JSON.stringify({ tipe: 'program', program_id: pid[prog] }), [pid[prog]]]);
    bump('pesan', 5);
    for (const [i, x] of ds.slice(0, 2).entries())
      await tx.query(`INSERT INTO siswa_perubahan (siswa_id, payload) VALUES ($1,$2::jsonb)`, [x.id, JSON.stringify(i ? { sekolah: 'SMA Negeri 1 (dummy)' } : { alamat: 'Jl. Melati No. 12 (dummy)', hp: '081388889999' })]);
    bump('siswa_perubahan', 2);

    // --- keuangan: tagihan course fee (Okt-Des 2026), buku, ujian, dan pembayaran ---
    const enrs = await tx.query<any>(
      `SELECT e.id, e.siswa_id, e.program_id, e.level_id, e.gratis, p.name AS program, l.nama AS level
         FROM enrollment e JOIN siswa s ON s.id = e.siswa_id AND s.email LIKE '%${DUMMY_DOMAIN}' JOIN programs p ON p.id = e.program_id JOIN levels l ON l.id = e.level_id
        WHERE e.status = 'active' ORDER BY s.email, p.id`);
    const tagihanIds: string[] = [];
    for (const e of enrs) for (const per of ['2026-10', '2026-11', '2026-12']) {
      const id = await createCourseFee(tx, { enrollment: e, tipe: 'bulanan', periode: per, actor: null, skipIfCovered: true });
      if (!id) continue;
      // contoh tagihan bulan lalu: jatuh tempo tanggal 10 bulannya, supaya ada yang terlambat
      await tx.query('UPDATE tagihan SET jatuh_tempo = $2::date WHERE id = $1', [id, `${per}-10`]);
      tagihanIds.push(id);
    }
    const bukus = await tx.query<{ id: string; judul: string; harga_jual: number }>(`SELECT id, judul, harga_jual::float8 AS harga_jual FROM buku WHERE created_by IS NULL AND status = 'approved' LIMIT 6`);
    const dsiswa = await tx.query<{ id: string }>(`SELECT id FROM siswa WHERE email LIKE '%${DUMMY_DOMAIN}' ORDER BY email LIMIT 10`);
    for (const [i, sw] of dsiswa.entries()) {
      const bk = bukus[i % Math.max(bukus.length, 1)];
      if (!bk) break;
      const [row] = await tx.query<{ id: string }>(
        `INSERT INTO tagihan (nomor, siswa_id, jenis, buku_id, qty, deskripsi, jumlah_kotor, jumlah, jatuh_tempo)
         VALUES ($1,$2,'buku',$3,1,$4,$5,$5,'2026-12-20'::date + 7) RETURNING id`, [await nextNomor(tx), sw.id, bk.id, `Buku: ${bk.judul}`, bk.harga_jual]);
      tagihanIds.push(row!.id);
    }
    const peserta = await tx.query<{ siswa_id: string; ujian_id: string }>(
      `SELECT x.siswa_id, x.ujian_id FROM ujian_peserta x JOIN ujian u ON u.id = x.ujian_id AND u.created_by IS NULL AND u.biaya > 0 JOIN siswa s ON s.id = x.siswa_id AND s.email LIKE '%${DUMMY_DOMAIN}'`);
    for (const x of peserta) { const id = await createUjianTagihan(tx, x.siswa_id, x.ujian_id, null); if (id) tagihanIds.push(id); }
    // diskon contoh: beberapa tagihan course fee mendapat beasiswa
    await tx.query(`UPDATE tagihan SET diskon = 50000, diskon_alasan = 'Beasiswa prestasi (dummy)', jumlah = jumlah_kotor - 50000
                      WHERE id IN (SELECT id FROM tagihan WHERE jenis = 'course_fee' AND periode_bulan = 1 AND diskon = 0 AND jumlah_kotor > 50000 AND siswa_id IN (SELECT id FROM siswa WHERE email LIKE '%${DUMMY_DOMAIN}') ORDER BY nomor LIMIT 5)`);
    let nBayar = 0;
    for (const id of tagihanIds) {
      const [t] = await tx.query<{ jumlah: number }>('SELECT jumlah::float8 AS jumlah FROM tagihan WHERE id = $1', [id]);
      if (!t || t.jumlah <= 0) continue;
      const x = rnd();
      if (x >= 0.75) continue; // belum bayar
      const metode = (['transfer', 'qris', 'tunai'] as const)[Math.floor(rnd() * 3)];
      const jml = x < 0.5 ? t.jumlah : Math.round((t.jumlah * 0.4) / 1000) * 1000;
      if (jml <= 0) continue;
      await tx.query(`INSERT INTO pembayaran (tagihan_id, jumlah, metode, tanggal, catatan) VALUES ($1,$2,$3,CASE WHEN $4 THEN (now() AT TIME ZONE 'Asia/Jakarta')::date ELSE '2026-12-10'::date END,'Data dummy')`, [id, jml, metode, nBayar % 8 === 0]); // sebagian hari ini, supaya beranda ada isinya
      nBayar++;
    }
    bump('tagihan', tagihanIds.length);
    bump('pembayaran', nBayar);

    // pengaturan hanya diisi kalau masih kosong
    await tx.query(`UPDATE settings SET value = '150000' WHERE key = 'biaya_registrasi' AND value = '0'`);
    await tx.query(`UPDATE settings SET value = 'QRIS ECC atau transfer BCA 1234567890 a.n. ECC (contoh dummy)' WHERE key = 'info_pembayaran' AND value = ''`);
  });
  return { skipped: false as const, counts };
}
