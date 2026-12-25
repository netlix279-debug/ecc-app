import { ALERT_JENIS, JENIS_ALERT, peranAlert, PORTAL_ROLES, type Role } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../core/audit';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { AppError, forbidden, invalid } from '../../core/errors';
import { h } from '../../core/http';
import { authorize } from '../../core/rbac';
import { getSetting } from '../siswa/service';
import { alertUntuk } from './service';

const idSchema = z.string().uuid();
const actorOf = (req: Request) => req.auth!;

/** Angka yang dipakai dashboard koordinator. `awal` berlaku selama belum diatur. */
export const ANGKA_DASHBOARD = {
  absen_beruntun: { awal: 3, min: 2, maks: 30 },
  nilai_turun: { awal: 1, min: 1, maks: 50 },
} as const;
export type AngkaDashboard = Record<keyof typeof ANGKA_DASHBOARD, number>;
export async function angkaDashboard(db: Db): Promise<AngkaDashboard> {
  const baca = async (k: keyof AngkaDashboard) => Number(await getSetting(db, k)) || ANGKA_DASHBOARD[k].awal;
  return { absen_beruntun: await baca('absen_beruntun'), nilai_turun: await baca('nilai_turun') };
}

const schema = z.object({
  jenis: z.enum(JENIS_ALERT), aktif: z.boolean().default(true),
  batas: z.number().int().nullable().default(null), batas2: z.number().int().nullable().default(null),
  peran: z.array(z.string()).min(1, 'Pilih minimal satu peran'),
});
/** Batas dan peran harus cocok dengan jenisnya. Angka yang tidak dipakai jenis itu dikosongkan. */
function periksa(d: z.infer<typeof schema>) {
  const j = ALERT_JENIS[d.jenis];
  for (const k of ['batas', 'batas2'] as const) {
    const a = j[k];
    if (!a) d[k] = null;
    else if (d[k] === null || d[k]! < 1 || d[k]! > a.maks) throw invalid(`Isi angka 1 sampai ${a.maks}.`, k);
  }
  const boleh = peranAlert(d.jenis);
  const asing = d.peran.find((x) => !boleh.includes(x as Role));
  if (asing) throw invalid('Ada peran yang tidak boleh melihat data untuk alert ini.', 'peran');
  return { ...d, peran: [...new Set(d.peran)] };
}

export function alertRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));

  r.get('/', h(async (req, res) => {
    if (!actorOf(req).roles.some((x) => PORTAL_ROLES.includes(x))) throw forbidden();
    res.json({ items: await alertUntuk(db, actorOf(req)) });
  }));

  r.get('/aturan', authorize('alert', 'read'), h(async (_req, res) => {
    res.json({
      items: await db.query(`SELECT a.id, a.jenis, a.aktif, a.batas, a.batas2, a.peran, a.updated_at, u.name AS diubah_oleh FROM alert_aturan a LEFT JOIN users u ON u.id = a.updated_by ORDER BY a.created_at, array_position($1::text[], a.jenis), a.id`, [JENIS_ALERT]),
      angka: await angkaDashboard(db),
    });
  }));
  r.post('/aturan', authorize('alert', 'create'), h(async (req, res) => {
    const d = periksa(schema.parse(req.body));
    const [x] = await db.query<{ id: string }>('INSERT INTO alert_aturan (jenis, aktif, batas, batas2, peran, updated_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [d.jenis, d.aktif, d.batas, d.batas2, d.peran, actorOf(req).userId]);
    await audit(db, { actorId: actorOf(req).userId, action: 'alert_buat', entity: 'alert', entityId: x!.id, meta: d, ip: req.ip });
    res.status(201).json({ id: x!.id });
  }));
  /** Jenisnya tetap; untuk jenis lain dibuat aturan baru. */
  r.patch('/aturan/:id', authorize('alert', 'update'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const [cur] = await db.query<Record<string, unknown>>('SELECT jenis, aktif, batas, batas2, peran FROM alert_aturan WHERE id = $1', [id]);
    if (!cur) throw new AppError(404, 'NOT_FOUND', 'Alert tidak ditemukan.');
    const d = periksa(schema.parse({ ...cur, ...z.object({}).passthrough().parse(req.body), jenis: cur.jenis }));
    await db.query('UPDATE alert_aturan SET aktif = $2, batas = $3, batas2 = $4, peran = $5, updated_by = $6, updated_at = now() WHERE id = $1', [id, d.aktif, d.batas, d.batas2, d.peran, actorOf(req).userId]);
    await audit(db, { actorId: actorOf(req).userId, action: 'alert_ubah', entity: 'alert', entityId: id, meta: d, ip: req.ip });
    res.status(204).end();
  }));
  r.delete('/aturan/:id', authorize('alert', 'delete'), h(async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const [x] = await db.query<{ jenis: string }>('DELETE FROM alert_aturan WHERE id = $1 RETURNING jenis', [id]);
    if (!x) throw new AppError(404, 'NOT_FOUND', 'Alert tidak ditemukan.');
    await audit(db, { actorId: actorOf(req).userId, action: 'alert_hapus', entity: 'alert', entityId: id, meta: { jenis: x.jenis }, ip: req.ip });
    res.status(204).end();
  }));

  r.put('/angka', authorize('alert', 'update'), h(async (req, res) => {
    const angka = (k: keyof AngkaDashboard) => z.number().int().min(ANGKA_DASHBOARD[k].min, `Minimal ${ANGKA_DASHBOARD[k].min}`).max(ANGKA_DASHBOARD[k].maks, `Maksimal ${ANGKA_DASHBOARD[k].maks}`);
    const b = z.object({ absen_beruntun: angka('absen_beruntun'), nilai_turun: angka('nilai_turun') }).parse(req.body);
    for (const [k, v] of Object.entries(b))
      await db.query(`INSERT INTO settings (key, value, updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now(), updated_by = $3`, [k, String(v), actorOf(req).userId]);
    await audit(db, { actorId: actorOf(req).userId, action: 'settings_update', entity: 'settings', meta: { ...b }, ip: req.ip });
    res.status(204).end();
  }));
  return r;
}
