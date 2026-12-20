import type { Db } from './db';

export interface AuditEvent {
  actorId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  meta?: Record<string, unknown>;
  ip?: string;
}

export async function audit(db: Db, e: AuditEvent) {
  await db.query(
    'INSERT INTO audit_logs (actor_id, action, entity, entity_id, meta, ip) VALUES ($1, $2, $3, $4, $5::jsonb, $6)',
    [e.actorId ?? null, e.action, e.entity, e.entityId ?? null, JSON.stringify(e.meta ?? {}), e.ip ?? null],
  );
}
