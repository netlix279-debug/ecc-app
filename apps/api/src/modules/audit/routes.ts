import { aksiRiwayat, isApprover } from '@ecc/shared';
import { Router } from 'express';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { h } from '../../core/http';
import { likePattern, offsetOf, paged, pageQuery } from '../../core/paging';
import { authorize } from '../../core/rbac';
import { denganObjek } from './objek';

/** SA dan Principal melihat semua log. Catatan payroll dan slip tidak tampil bagi yang lain, juga bukan bagi Admin (keputusan pemilik). */
export function auditRoutes(db: Db) {
  const r = Router();
  r.get('/', authenticate(db), authorize('audit', 'read'), h(async (req, res) => {
    const pq = pageQuery.parse(req.query);
    const args: unknown[] = [];
    const w: string[] = isApprover(req.auth!.roles, 'payroll') ? [] : [`l.entity <> 'payroll'`];
    if (pq.q) { args.push(likePattern(pq.q), aksiRiwayat(pq.q)); const p = `$${args.length - 1}`; w.push(`(l.action ILIKE ${p} OR l.entity ILIKE ${p} OR coalesce(u.name, '') ILIKE ${p} OR l.action = ANY($${args.length}::text[]))`); }
    const from = `FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''}`;
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, args);
    const rows = await db.query<any>(
      `SELECT l.id, l.actor_id, u.name AS actor_name, l.action, l.entity, l.entity_id, l.meta, l.ip, l.created_at ${from} ORDER BY l.id DESC LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, args);
    res.json(paged(await denganObjek(db, rows), n!, pq));
  }));
  return r;
}
