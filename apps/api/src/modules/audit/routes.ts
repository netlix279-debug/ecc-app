import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { h } from '../../core/http';
import { authorize } from '../../core/rbac';

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/** SA melihat semua log; Admin hanya log aksi miliknya sendiri (batasan "terbatas" di matriks). */
export function auditRoutes(db: Db) {
  const r = Router();
  r.get('/', authenticate(db), authorize('audit', 'read'), h(async (req, res) => {
    const { limit, offset } = querySchema.parse(req.query);
    const own = !req.auth!.roles.includes('SA');
    const rows = await db.query(
      `SELECT id, actor_id, action, entity, entity_id, meta, ip, created_at FROM audit_logs
        ${own ? 'WHERE actor_id = $3' : ''} ORDER BY id DESC LIMIT $1 OFFSET $2`,
      own ? [limit, offset, req.auth!.userId] : [limit, offset],
    );
    res.json({ logs: rows });
  }));
  return r;
}
