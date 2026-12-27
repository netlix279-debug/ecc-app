import { z } from 'zod';
import { checkPassword, PASSWORD_MIN_PORTAL } from '@ecc/shared';
import { emailId, namaOrang, passwordBaru, phoneId, tanggalId } from '../../core/validators';
import type { ApprovalObject, Module, Role } from '@ecc/shared';
import type { Db } from '../../core/db';
import { conflict, invalid } from '../../core/errors';
import type { Kolom } from '../../core/scope';
import { guruSibuk } from '../pertemuan/service';
import { activateGuruAccount, attachGuruAccount, cekEmailAkun, setGuruAccountActive, syncGuruAccount, syncPendingGuruAccount } from './guru-account';

/** Level itu diajar guru dengan akun `p`. */
const diajar = (level: string) => (p: string) => `EXISTS (SELECT 1 FROM jadwal jk JOIN guru gk ON gk.id = jk.guru_id WHERE jk.level_id = ${level} AND jk.status = 'approved' AND gk.user_id = ${p})`;
const TODAY = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;
/** Pertemuan pengganti yang sudah lewat tidak menahan penonaktifan level, guru, atau ruang. */
export const BUKAN_PENGGANTI_LAMA = `(pengganti_jadwal IS NULL OR tanggal_selesai >= ${TODAY})`;

export type EntityStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'inactive';
export type Data = Record<string, unknown>;

export interface EntityDef {
  type: ApprovalObject & ('level' | 'buku' | 'guru' | 'jadwal');
  table: string;
  module: Module;
  label: string;
  /** kolom yang boleh ditulis lewat API (dan masuk payload approval) */
  columns: string[];
  /** ekspresi SELECT yang menormalkan tipe (bigint/date/time -> number/text) */
  select: string;
  /** syarat SQL baris yang masuk daftar; bawaan: semua */
  tampil?: string;
  /** ekspresi SQL teks yang dicari oleh kolom pencarian (boleh memakai kolom tabel) */
  search: string;
  /** urutan daftar dan dropdown (kolom dari `select`); bawaan: yang dibuat lebih dulu di atas */
  order?: string;
  schema: z.ZodObject<z.ZodRawShape>;
  /** batas data per cakupan, dengan `t` = baris entitas */
  batas: Kolom;
  /** program yang disentuh data ini; pelaku yang hanya memegang sebagian program harus memegang semuanya */
  program(d: Data): number[];
  /** isian yang wajib saat pengguna menyimpan. Terpisah dari `schema` supaya data dan pengajuan lama tetap bisa diputuskan */
  wajib?(d: Data): void;
  summary(d: Data): string;
  /** validasi aturan bisnis lintas tabel (dipanggil saat simpan, ajukan, dan setujui) */
  validate?(db: Db, d: Data, selfId?: string): Promise<void>;
  /** alasan penonaktifan ditolak, atau null jika boleh */
  blockDeactivate?(db: Db, id: string): Promise<string | null>;
  /** isian tambahan saat membuat (tidak disimpan di tabel maupun payload approval) */
  createExtra?: z.ZodObject<z.ZodRawShape>;
  /** efek samping dalam transaksi yang sama */
  onCreate?(tx: Db, id: string, d: Data, extra: Data): Promise<void>;
  onDraftUpdate?(tx: Db, id: string): Promise<void>;
  onApproveCreate?(tx: Db, id: string): Promise<void>;
  onApproveUpdate?(tx: Db, id: string, kolom: string[], penyetuju: readonly Role[]): Promise<void>;
  onToggle?(tx: Db, id: string, active: boolean): Promise<void>;
  /** kolom angka yang juga berubah di luar approval: persetujuan menerapkan selisihnya, bukan menimpa nilai akhir */
  selisih?: string[];
}

const money = z.number().int().min(0).max(2_000_000_000);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format jam HH:MM');
const date = tanggalId;
const phone = phoneId;
const HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

export const levelDef: EntityDef = {
  type: 'level', table: 'levels', module: 'level', label: 'Level',
  columns: ['program_id', 'nama', 'urutan', 'dapat_coding', 'pertemuan_gratis'],
  select: 'id, program_id, nama, urutan, dapat_coding, pertemuan_gratis, privat, status, created_by, created_at',
  order: 't.program_id, t.urutan, t.nama',
  schema: z.object({ program_id: z.number().int().positive(), nama: z.string().trim().min(1).max(80), urutan: z.number().int().min(0).max(999).default(0),
    /** siswa level ini mendapat pertemuan gratis di level program lain yang `pertemuan_gratis`-nya terisi */
    dapat_coding: z.boolean().default(false), pertemuan_gratis: z.number().int().min(0).max(100).default(0) }),
  search: `nama || ' ' || (SELECT name FROM programs p WHERE p.id = program_id)`,
  batas: { program: 't.program_id', level: 't.id', kelas: diajar('t.id') },
  program: (d) => [d.program_id as number],
  summary: (d) => `Level ${d.nama}`,
  async validate(db, d) {
    if (!/^placement test$/i.test(d.nama as string)) return;
    const [p] = await db.query<{ code: string }>('SELECT code FROM programs WHERE id = $1', [d.program_id]);
    if (p?.code !== 'inggris') throw invalid('Placement Test hanya untuk program Bahasa Inggris.', 'nama');
  },
  async blockDeactivate(db, id) {
    const [r] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM jadwal WHERE level_id = $1 AND status IN ('approved','pending') AND ${BUKAN_PENGGANTI_LAMA}`, [id]);
    return r!.n > 0 ? 'Level masih dipakai jadwal aktif.' : null;
  },
};

export const bukuDef: EntityDef = {
  type: 'buku', table: 'buku', module: 'buku', label: 'Buku',
  selisih: ['stok'],
  columns: ['judul', 'penerbit', 'harga_jual', 'harga_beli', 'stok', 'program_id', 'level_id', 'hp_sales'],
  select: 'id, judul, penerbit, harga_jual::float8 AS harga_jual, harga_beli::float8 AS harga_beli, stok, program_id, level_id, (SELECT l.nama FROM levels l WHERE l.id = level_id) AS level_nama, hp_sales, status, created_by, created_at',
  schema: z.object({
    judul: z.string().trim().min(2, 'Minimal 2 karakter').max(200),
    penerbit: z.string().trim().min(2, 'Minimal 2 karakter').max(120),
    /** null = belum diisi: Staff menginput buku tanpa harga, dan harganya dilengkapi sebelum disetujui */
    harga_jual: money.nullable().default(null),
    harga_beli: money.nullable().default(null),
    stok: z.number().int().min(0).max(1_000_000),
    program_id: z.number().int().positive().nullable().default(null),
    level_id: z.guid().nullable().default(null),
    hp_sales: phone.nullable().default(null),
    /** tidak dipakai lagi; diterima agar pengajuan lama yang memuatnya tetap bisa diputuskan */
    wajib: z.boolean().optional(),
  }),
  order: "(t.status = 'inactive'), t.program_id, (SELECT l.urutan FROM levels l WHERE l.id = t.level_id), lower(t.judul)",
  search: `judul || ' ' || penerbit || ' ' || coalesce((SELECT name FROM programs p WHERE p.id = program_id), '')`,
  batas: { program: 't.program_id', level: 't.level_id', kelas: diajar('t.level_id') },
  program: (d) => (d.program_id == null ? [] : [d.program_id as number]),
  wajib(d) {
    if (d.program_id == null) throw invalid('Pilih program.', 'program_id');
    if (!d.level_id) throw invalid('Pilih level. Setiap buku menempel pada satu level.', 'level_id');
  },
  summary: (d) => `Buku ${d.judul}`,
  async validate(db, d) {
    if (d.level_id) {
      const [l] = await db.query<{ program_id: number; status: string }>('SELECT program_id, status FROM levels WHERE id = $1', [d.level_id]);
      if (!l || l.status !== 'approved') throw conflict('Level terkait harus sudah disetujui.', 'level_id');
      if (d.program_id && l.program_id !== d.program_id) throw conflict('Level tidak termasuk program yang dipilih.', 'level_id');
    }
  },
};

export const guruDef: EntityDef = {
  type: 'guru', table: 'guru', module: 'guru', label: 'Guru',
  columns: ['nama', 'email', 'hp', 'alamat', 'program_ids'],
  select: 'id, nama, email, hp, alamat, program_ids, user_id, status, created_by, created_at',
  order: "(t.status = 'inactive'), lower(t.nama)",
  schema: z.object({
    nama: namaOrang(),
    email: emailId,
    hp: phone.nullable().default(null),
    alamat: z.string().trim().max(300).nullable().default(null),
    program_ids: z.array(z.number().int().positive()).max(20).default([]).transform((x) => [...new Set(x)].sort((a, b) => a - b)),
  }),
  batas: {
    program: (p) => `(t.program_ids::int[] && ${p} OR EXISTS (SELECT 1 FROM jadwal jx WHERE jx.guru_id = t.id AND jx.program_id = ANY(${p})))`,
    level: (p) => `EXISTS (SELECT 1 FROM jadwal jx WHERE jx.guru_id = t.id AND jx.level_id = ANY(${p}))`,
    kelas: (p) => `t.user_id = ${p}`,
  },
  program: (d) => d.program_ids as number[],
  createExtra: z.object({ password: passwordBaru.superRefine((v, ctx) => { const m = checkPassword(v, PASSWORD_MIN_PORTAL); if (m) ctx.addIssue({ code: 'custom', message: m }); }) }),
  onCreate: (tx, id, d, extra) => attachGuruAccount(tx, id, { nama: d.nama as string, email: d.email as string, password: extra.password as string }),
  onDraftUpdate: syncPendingGuruAccount,
  onApproveCreate: activateGuruAccount,
  onApproveUpdate: syncGuruAccount,
  onToggle: setGuruAccountActive,
  search: `nama || ' ' || email || ' ' || coalesce(hp, '')`,
  summary: (d) => `Guru ${d.nama}`,
  async validate(db, d, selfId) {
    const rows = await db.query(`SELECT 1 FROM guru WHERE lower(email) = lower($1) AND ($2::uuid IS NULL OR id <> $2)`, [d.email, selfId ?? null]);
    if (rows.length) throw conflict('Email guru sudah terdaftar.', 'email');
    if (selfId) await cekEmailAkun(db, selfId, d.email as string);
    const ids = d.program_ids as number[];
    if ((await db.query('SELECT 1 FROM programs WHERE id = ANY($1::int[])', [ids])).length !== ids.length) throw invalid('Program tidak ditemukan.', 'program_ids');
  },
  async blockDeactivate(db, id) {
    const [r] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM jadwal WHERE guru_id = $1 AND status IN ('approved','pending') AND ${BUKAN_PENGGANTI_LAMA}`, [id]);
    if (r!.n > 0) return 'Guru masih punya jadwal aktif. Ganti gurunya dulu.';
    const [p] = await db.query(`SELECT 1 FROM pertemuan WHERE guru_pengganti_id = $1 AND tanggal >= ${TODAY} LIMIT 1`, [id]);
    return p ? 'Guru masih ditunjuk sebagai guru pengganti. Ganti penunjukannya dulu di Kalender.' : null;
  },
};

export const jadwalDef: EntityDef = {
  type: 'jadwal', table: 'jadwal', module: 'jadwal', label: 'Jadwal',
  order: 't.hari, t.jam_mulai, t.jam_selesai',
  columns: ['program_id', 'level_id', 'guru_id', 'ruang_id', 'hari', 'jam_mulai', 'jam_selesai', 'tanggal_mulai', 'tanggal_selesai', 'catatan', 'privat'],
  select: `id, program_id, level_id, guru_id, ruang_id, hari, left(jam_mulai::text, 5) AS jam_mulai, left(jam_selesai::text, 5) AS jam_selesai,
           tanggal_mulai::text AS tanggal_mulai, tanggal_selesai::text AS tanggal_selesai, catatan, privat, status, created_by, created_at`,
  // satu pertemuan pengganti kelas privat diatur di Kalender
  tampil: 'pengganti_jadwal IS NULL',
  schema: z.object({
    program_id: z.number().int().positive(),
    level_id: z.guid(),
    guru_id: z.guid(),
    ruang_id: z.guid(),
    hari: z.number().int().min(1).max(7),
    jam_mulai: time,
    jam_selesai: time,
    tanggal_mulai: date,
    tanggal_selesai: date,
    catatan: z.string().trim().max(300).nullable().default(null),
    /** kelas 1-2 siswa yang dibayar per paket pertemuan. Mengikuti levelnya (trigger di migrasi 036); di level biasa hanya tersisa dari jadwal lama */
    privat: z.boolean().default(false),
  }).refine((v) => v.jam_selesai > v.jam_mulai, { message: 'Jam selesai harus setelah jam mulai.', path: ['jam_selesai'] })
    .refine((v) => v.tanggal_selesai >= v.tanggal_mulai, { message: 'Tanggal selesai tidak boleh sebelum tanggal mulai.', path: ['tanggal_selesai'] }) as unknown as z.ZodObject<z.ZodRawShape>,
  batas: { program: 't.program_id', level: 't.level_id', own: (p) => `t.guru_id IN (SELECT id FROM guru WHERE user_id = ${p})` },
  program: (d) => [d.program_id as number],
  search: `(SELECT nama FROM guru g WHERE g.id = guru_id) || ' ' || (SELECT nama FROM levels l WHERE l.id = level_id) || ' ' || (SELECT name FROM programs p WHERE p.id = program_id) || ' ' || (SELECT kode FROM ruang r WHERE r.id = ruang_id) || CASE WHEN privat THEN ' privat' ELSE '' END`,
  summary: (d) => `Jadwal ${d.privat ? 'privat ' : ''}${HARI[d.hari as number]} ${d.jam_mulai}-${d.jam_selesai}`,
  async validate(db, d, selfId) {
    const [lvl] = await db.query<{ program_id: number; status: string; privat: boolean }>('SELECT program_id, status, privat FROM levels WHERE id = $1', [d.level_id]);
    if (!lvl || lvl.status !== 'approved') throw conflict('Level harus sudah disetujui.');
    if (lvl.program_id !== d.program_id) throw conflict('Level tidak termasuk program yang dipilih.', 'level_id');
    const [g] = await db.query<{ status: string }>('SELECT status FROM guru WHERE id = $1', [d.guru_id]);
    if (!g || g.status !== 'approved') throw conflict('Guru harus sudah disetujui.');
    const [r] = await db.query<{ aktif: boolean }>('SELECT aktif FROM ruang WHERE id = $1', [d.ruang_id]);
    if (!r || !r.aktif) throw conflict('Ruang tidak ditemukan atau tidak aktif.');
    const [lama] = selfId ? await db.query<{ privat: boolean; level: boolean; dipakai: boolean }>(
      `SELECT j.privat, l.privat AS level, EXISTS (SELECT 1 FROM enrollment_jadwal ej JOIN enrollment e ON e.id = ej.enrollment_id WHERE ej.jadwal_id = j.id AND e.status = 'active') AS dipakai
         FROM jadwal j JOIN levels l ON l.id = j.level_id WHERE j.id = $1`, [selfId]) : [];
    if (d.privat && !lvl.privat && !lama?.privat) throw invalid('Kelas privat memakai level privat. Pilih level itu.', 'level_id');
    const privat = lvl.privat || (!!d.privat && !lama?.level);
    if (lama?.dipakai && lama.privat !== privat) throw conflict('Jadwal ini sudah dipilih siswa. Pindahkan siswanya dulu sebelum mengubah kelas biasa menjadi privat atau sebaliknya.', 'level_id');
    const clash = await db.query<{ guru_id: string; ruang_id: string }>(
      `SELECT guru_id, ruang_id FROM jadwal
        WHERE status IN ('approved','pending') AND ($1::uuid IS NULL OR id <> $1::uuid)
          AND (guru_id = $2::uuid OR ruang_id = $3::uuid)
          AND hari = $4::smallint AND jam_mulai < $6::time AND jam_selesai > $5::time
          AND tanggal_mulai <= $8::date AND tanggal_selesai >= $7::date`,
      [selfId ?? null, d.guru_id, d.ruang_id, d.hari, d.jam_mulai, d.jam_selesai, d.tanggal_mulai, d.tanggal_selesai],
    );
    if (clash.some((c) => c.guru_id === d.guru_id)) throw conflict('Bentrok: guru sudah punya jadwal pada hari, jam, dan periode tersebut.', 'guru_id');
    if (clash.length) throw conflict('Bentrok: ruang sudah dipakai pada hari, jam, dan periode tersebut.', 'ruang_id');
    // guru ini sudah ditunjuk sebagai pengganti di kelas lain pada jam yang sama
    const [ganti] = await db.query<{ tanggal: string }>(
      `SELECT to_char(p.tanggal, 'DD/MM/YYYY') AS tanggal FROM pertemuan p JOIN jadwal j ON j.id = p.jadwal_id
        WHERE p.guru_pengganti_id = $2::uuid AND ($1::uuid IS NULL OR j.id <> $1::uuid) AND j.status = 'approved' AND p.tanggal >= ${TODAY} AND p.tanggal BETWEEN $6::date AND $7::date
          AND j.hari = $3::smallint AND extract(isodow FROM p.tanggal) = $3::smallint AND j.jam_mulai < $5::time AND j.jam_selesai > $4::time ORDER BY p.tanggal LIMIT 1`,
      [selfId ?? null, d.guru_id, d.hari, d.jam_mulai, d.jam_selesai, d.tanggal_mulai, d.tanggal_selesai]);
    if (ganti) throw conflict(`Bentrok: guru ini menjadi guru pengganti di kelas lain pada ${ganti.tanggal}.`, 'guru_id');
    // jam atau guru jadwal ini berubah: pengganti yang sudah ditunjuk harus tetap bisa
    if (selfId) {
      const atur = await db.query<{ tanggal: string; guru_id: string }>(
        `SELECT tanggal::text AS tanggal, guru_pengganti_id AS guru_id FROM pertemuan WHERE jadwal_id = $1 AND guru_pengganti_id IS NOT NULL AND tanggal >= ${TODAY} AND extract(isodow FROM tanggal) = $2::smallint`, [selfId, d.hari]);
      for (const p of atur) {
        if (p.guru_id === d.guru_id) throw conflict('Guru ini sedang menjadi guru pengganti di kelas ini. Kembalikan dulu pertemuannya di Kalender.', 'guru_id');
        if ((await guruSibuk(db, { tanggal: p.tanggal, mulai: d.jam_mulai as string, selesai: d.jam_selesai as string, kecuali: selfId, guruId: p.guru_id })).size)
          throw conflict(`Bentrok: guru pengganti pada ${p.tanggal.split('-').reverse().join('/')} sudah mengajar di jam baru.`, 'jam_mulai');
      }
    }
  },
};

export const ENTITIES = { level: levelDef, buku: bukuDef, guru: guruDef, jadwal: jadwalDef } as const;
export type EntityKey = keyof typeof ENTITIES;
