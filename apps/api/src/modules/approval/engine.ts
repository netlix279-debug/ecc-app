import { canCreateRequest, canDecide, can, type Role } from '@ecc/shared';
import { ZodError } from 'zod';
import { audit } from '../../core/audit';
import { likePattern, offsetOf, paged, type PageQuery } from '../../core/paging';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden } from '../../core/errors';
import { ENTITIES, type Data, type EntityDef, type EntityKey } from './entities';

export interface Actor { userId: string; roles: Role[] }
const SEED_EXCLUDE = new Set(['id', 'status', 'created_by', 'created_at', 'user_id']);

const pick = (row: Data, cols: string[]): Data => Object.fromEntries(cols.map((c) => [c, row[c] ?? null]));

export async function getEntity(db: Db, def: EntityDef, id: string): Promise<Data> {
  const [row] = await db.query<Data>(`SELECT ${def.select} FROM ${def.table} WHERE id = $1`, [id]);
  if (!row) throw new AppError(404, 'NOT_FOUND', `${def.label} tidak ditemukan.`);
  return row;
}

/** SA boleh membuat (override) dan menyetujui buatannya sendiri; peran lain harus lolos matriks DAN aturan approval. */
export function mayWrite(roles: readonly Role[], def: EntityDef): boolean {
  if (roles.includes('SA')) return true;
  return can(roles, def.module, 'create') !== null && canCreateRequest(roles, def.type);
}

/** Field sensitif disembunyikan dari peran yang tidak mengelola data. */
const HIDDEN: Partial<Record<EntityKey, string[]>> = { buku: ['harga_beli', 'hp_sales'] };
export function sanitize(def: EntityDef, roles: readonly Role[], row: Data): Data {
  const hidden = HIDDEN[def.type as EntityKey];
  if (!hidden || mayWrite(roles, def) || roles.includes('Admin')) return row;
  const copy = { ...row };
  for (const k of hidden) delete copy[k];
  return copy;
}

/** Daftar entitas dengan pencarian + paging. Peran tanpa hak menulis hanya melihat yang sudah disetujui. Jadwal ber-scope own hanya milik guru tersebut. */
export async function listEntities(db: Db, def: EntityDef, actor: Actor, pq: PageQuery) {
  const seeAll = mayWrite(actor.roles, def) || actor.roles.includes('Admin');
  const where: string[] = [];
  const params: unknown[] = [];
  if (!seeAll) where.push(`t.status = 'approved'`);
  if (def.type === 'jadwal' && can(actor.roles, 'jadwal', 'read') === 'own') {
    params.push(actor.userId);
    where.push(`t.guru_id IN (SELECT id FROM guru WHERE user_id = $${params.length})`);
  }
  if (pq.q) {
    params.push(likePattern(pq.q));
    where.push(`t._s ILIKE $${params.length}`);
  }
  const from = `FROM (SELECT ${def.select}, created_at AS _c, (${def.search}) AS _s FROM ${def.table}) t ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`;
  const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, params);
  const rows = await db.query<Data>(
    `SELECT t.*, EXISTS (SELECT 1 FROM approval_requests a WHERE a.entity_type = '${def.type}' AND a.entity_id = t.id AND a.status = 'pending') AS has_pending
       ${from} ORDER BY ${def.order ? `${def.order}, ` : ''}t._c, t.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`,
    params,
  );
  return paged(rows.map((r) => { const { _c, _s, ...rest } = r as Data; return sanitize(def, actor.roles, rest); }), n!, pq);
}

function assertCreator(actor: Actor, def: EntityDef) {
  if (!mayWrite(actor.roles, def))
    throw forbidden(`Peran Anda tidak boleh membuat atau mengubah ${def.label.toLowerCase()}.`);
}

async function insertRequest(db: Db, def: EntityDef, actor: Actor, entityId: string, action: string, before: Data | null, after: Data | null, summary: string) {
  try {
    await db.query(
      `INSERT INTO approval_requests (entity_type, entity_id, action, summary, payload_before, payload_after, requested_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)`,
      [def.type, entityId, action, summary, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, actor.userId],
    );
  } catch (e: any) {
    if (e?.code === '23505') throw conflict('Masih ada pengajuan yang menunggu keputusan untuk data ini.');
    throw e;
  }
}

export async function createEntity(db: Db, def: EntityDef, actor: Actor, input: unknown, submit: boolean, ip?: string) {
  assertCreator(actor, def);
  const data = def.schema.parse(input) as Data;
  const extra = (def.createExtra?.parse(input) ?? {}) as Data;
  await def.validate?.(db, data, undefined);
  return db.transaction(async (tx) => {
    const cols = def.columns;
    const [row] = await tx.query<{ id: string }>(
      `INSERT INTO ${def.table} (${cols.join(', ')}, created_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}) RETURNING id`,
      [...cols.map((c) => data[c] ?? null), actor.userId],
    );
    const id = row!.id;
    await def.onCreate?.(tx, id, data, extra);
    await audit(tx, { actorId: actor.userId, action: `${def.type}_create`, entity: def.type, entityId: id, ip });
    if (submit) await submitEntity(tx, def, actor, id, ip);
    return id;
  });
}

export async function submitEntity(db: Db, def: EntityDef, actor: Actor, id: string, ip?: string) {
  assertCreator(actor, def);
  const e = await getEntity(db, def, id);
  if (e.status !== 'draft' && e.status !== 'rejected') throw conflict('Hanya data berstatus draft atau ditolak yang bisa diajukan.');
  await def.validate?.(db, pick(e, def.columns), id);
  await db.transaction(async (tx) => {
    await insertRequest(tx, def, actor, id, 'create', null, pick(e, def.columns), def.summary(e));
    await tx.query(`UPDATE ${def.table} SET status = 'pending', updated_at = now() WHERE id = $1`, [id]);
    await audit(tx, { actorId: actor.userId, action: `${def.type}_submit`, entity: def.type, entityId: id, ip });
  });
}

/** Draft/ditolak: ubah langsung. Disetujui: buat pengajuan perubahan (data lama tetap berlaku sampai disetujui). */
export async function updateEntity(db: Db, def: EntityDef, actor: Actor, id: string, patch: Data, ip?: string): Promise<'updated' | 'change_requested'> {
  assertCreator(actor, def);
  const e = await getEntity(db, def, id);
  const merged = { ...pick(e, def.columns), ...patch };
  const data = def.schema.parse(merged) as Data;
  const changed = Object.fromEntries(def.columns.filter((c) => c in patch && (data[c] ?? null) !== (e[c] ?? null)).map((c) => [c, data[c] ?? null]));
  if (!Object.keys(changed).length) throw new AppError(400, 'VALIDATION', 'Tidak ada perubahan.');
  await def.validate?.(db, data, id);
  if (e.status === 'draft' || e.status === 'rejected') {
    const cols = Object.keys(changed);
    await db.transaction(async (tx) => {
      await tx.query(`UPDATE ${def.table} SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`, [id, ...cols.map((c) => changed[c])]);
      await def.onDraftUpdate?.(tx, id);
      await audit(tx, { actorId: actor.userId, action: `${def.type}_update`, entity: def.type, entityId: id, meta: { fields: cols }, ip });
    });
    return 'updated';
  }
  if (e.status !== 'approved') throw conflict('Data yang sedang menunggu persetujuan atau nonaktif tidak bisa diubah.');
  const before = Object.fromEntries(Object.keys(changed).map((c) => [c, e[c] ?? null]));
  await insertRequest(db, def, actor, id, 'update', before, changed, def.summary(e));
  await audit(db, { actorId: actor.userId, action: `${def.type}_change_request`, entity: def.type, entityId: id, meta: { fields: Object.keys(changed) }, ip });
  return 'change_requested';
}

export async function toggleActive(db: Db, def: EntityDef, actor: Actor, id: string, action: 'deactivate' | 'activate', ip?: string) {
  assertCreator(actor, def);
  const e = await getEntity(db, def, id);
  if (action === 'deactivate') {
    if (e.status !== 'approved') throw conflict('Hanya data yang sudah disetujui yang bisa dinonaktifkan.');
    const why = await def.blockDeactivate?.(db, id);
    if (why) throw conflict(why);
  } else {
    if (e.status !== 'inactive') throw conflict('Hanya data nonaktif yang bisa diaktifkan kembali.');
    await def.validate?.(db, pick(e, def.columns), id);
  }
  await insertRequest(db, def, actor, id, action, null, null, def.summary(e));
  await audit(db, { actorId: actor.userId, action: `${def.type}_${action}_request`, entity: def.type, entityId: id, ip });
}

/* ---------- keputusan ---------- */
export interface RequestRow {
  id: string; entity_type: EntityKey; entity_id: string; action: string; summary: string;
  payload_before: Data | null; payload_after: Data | null; status: string;
  requested_by: string | null; decided_by: string | null; reason: string | null; created_at: string; decided_at: string | null;
}

export async function listRequests(db: Db, actor: Actor, view: 'pending' | 'mine' | 'history', pq: PageQuery, jenis?: EntityKey) {
  const isApprover = actor.roles.some((r) => r === 'SA' || r === 'Admin');
  if (view !== 'mine' && !isApprover) throw forbidden();
  const params: unknown[] = [];
  const where: string[] = [];
  if (view === 'pending') where.push(`a.status = 'pending'`);
  else if (view === 'history') where.push(`a.status <> 'pending'`);
  else { params.push(actor.userId); where.push(`a.requested_by = $1`); }
  // angka di tiap tab jenis: menurut tampilan yang dibuka, sebelum disaring jenis dan pencarian
  const jumlah = Object.fromEntries((await db.query<{ t: string; n: number }>(`SELECT a.entity_type AS t, count(*)::int AS n FROM approval_requests a WHERE ${where.join(' AND ')} GROUP BY 1`, params)).map((r) => [r.t, r.n]));
  if (jenis) { params.push(jenis); where.push(`a.entity_type = $${params.length}`); }
  if (pq.q) { params.push(likePattern(pq.q)); where.push(`(a.summary ILIKE $${params.length} OR a.entity_type ILIKE $${params.length} OR ru.name ILIKE $${params.length})`); }
  const from = `FROM approval_requests a LEFT JOIN users ru ON ru.id = a.requested_by LEFT JOIN users du ON du.id = a.decided_by WHERE ${where.join(' AND ')}`;
  const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, params);
  const order = view === 'pending' ? 'a.created_at' : view === 'history' ? 'a.decided_at DESC NULLS LAST, a.created_at DESC' : 'a.created_at DESC';
  const items = await db.query<RequestRow>(
    `SELECT a.id, a.entity_type, a.entity_id, a.action, a.summary, a.payload_before, a.payload_after, a.status, a.requested_by,
            a.decided_by, a.reason, a.created_at, a.decided_at, ru.name AS requested_by_name, du.name AS decided_by_name
       ${from} ORDER BY ${order} LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`, params);
  return { ...paged(items, n!, pq), rujukan: await namaRujukan(db, items), jumlah };
}

const RUJUKAN = { program_id: ['programs', 'name'], level_id: ['levels', 'nama'], guru_id: ['guru', 'nama'], ruang_id: ['ruang', 'kode'] } as const;
/** Nama untuk id di payload, termasuk data yang kini nonaktif: { guru_id: { '<id>': 'Pak Budi' } }. */
async function namaRujukan(db: Db, items: RequestRow[]) {
  const out: Record<string, Record<string, string>> = {};
  for (const [kolom, [tabel, nama]] of Object.entries(RUJUKAN)) {
    const ids = [...new Set(items.flatMap((i) => [i.payload_before?.[kolom], i.payload_after?.[kolom]]).filter((v) => v != null).map(String))];
    if (ids.length) out[kolom] = Object.fromEntries((await db.query<{ id: string; n: string }>(`SELECT id::text AS id, ${nama} AS n FROM ${tabel} WHERE id::text = ANY($1::text[])`, [ids])).map((r) => [r.id, r.n]));
  }
  return out;
}

async function lockRequest(tx: Db, id: string): Promise<RequestRow> {
  // dikunci agar dua keputusan bersamaan (mis. "Setujui semua" oleh dua Admin) tidak diterapkan dua kali
  const [r] = await tx.query<RequestRow>('SELECT * FROM approval_requests WHERE id = $1 FOR UPDATE', [id]);
  if (!r) throw new AppError(404, 'NOT_FOUND', 'Pengajuan tidak ditemukan.');
  if (r.status !== 'pending') throw conflict('Pengajuan ini sudah diputuskan atau dibatalkan.');
  return r;
}

export async function decide(
  db: Db, actor: Actor, requestId: string,
  decision: 'approve' | 'reject' | 'revise', reason: string | undefined, ip?: string,
) {
  if (decision !== 'approve' && !reason?.trim()) throw new AppError(400, 'VALIDATION', 'Alasan wajib diisi untuk penolakan atau permintaan revisi.');
  await db.transaction(async (tx) => {
    const req = await lockRequest(tx, requestId);
    const def = ENTITIES[req.entity_type];
    const check = canDecide({ id: actor.userId, roles: actor.roles }, def.type, req.requested_by ?? '');
    if (!check.allowed)
      throw forbidden(check.reason === 'SELF_APPROVAL' ? 'Anda tidak boleh menyetujui pengajuan buatan sendiri.' : 'Peran Anda tidak berwenang memutuskan pengajuan ini.');
    const entity = await getEntity(tx, def, req.entity_id);
    let newRequestStatus: 'approved' | 'rejected' | 'needs_revision' = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'needs_revision';

    if (decision === 'approve') {
      if (req.action === 'create') {
        await def.validate?.(tx, pick(entity, def.columns), req.entity_id);
        await tx.query(`UPDATE ${def.table} SET status = 'approved', updated_at = now() WHERE id = $1`, [req.entity_id]);
        await def.onApproveCreate?.(tx, req.entity_id);
      } else if (req.action === 'update') {
        const after: Data = { ...(req.payload_after ?? {}) };
        const beda = new Map<string, number>();
        for (const c of def.selisih ?? []) if (c in after) {
          const d = Number(after[c]) - Number(req.payload_before?.[c] ?? 0);
          beda.set(c, d);
          after[c] = Number(entity[c]) + d;
          if (Number(after[c]) < 0) throw conflict(`Pengurangan ${c} (${-d}) melebihi ${c} sekarang (${entity[c]}). Tolak pengajuan ini, lalu ajukan angka baru.`);
        }
        const data = def.schema.parse({ ...pick(entity, def.columns), ...after }) as Data;
        await def.validate?.(tx, data, req.entity_id);
        const cols = Object.keys(after);
        // ditambahkan di SQL (bukan nilai hasil hitungan di atas) agar penjualan yang bersamaan tidak hilang
        const [ok] = await tx.query(
          `UPDATE ${def.table} SET ${cols.map((c, i) => (beda.has(c) ? `${c} = ${c} + $${i + 2}` : `${c} = $${i + 2}`)).join(', ')}, updated_at = now()
            WHERE id = $1${[...beda.keys()].map((c) => ` AND ${c} + $${cols.indexOf(c) + 2} >= 0`).join('')} RETURNING id`,
          [req.entity_id, ...cols.map((c) => beda.get(c) ?? data[c] ?? null)]);
        if (!ok) throw conflict('Data baru saja berubah. Muat ulang, lalu coba lagi.');
      } else if (req.action === 'deactivate') {
        const why = await def.blockDeactivate?.(tx, req.entity_id);
        if (why) throw conflict(why);
        await tx.query(`UPDATE ${def.table} SET status = 'inactive', updated_at = now() WHERE id = $1`, [req.entity_id]);
        await def.onToggle?.(tx, req.entity_id, false);
      } else {
        await def.validate?.(tx, pick(entity, def.columns), req.entity_id);
        await tx.query(`UPDATE ${def.table} SET status = 'approved', updated_at = now() WHERE id = $1`, [req.entity_id]);
        await def.onToggle?.(tx, req.entity_id, true);
      }
    } else if (req.action === 'create') {
      // pengajuan pembuatan ditolak / perlu revisi: kembali ke pemilik untuk diperbaiki
      await tx.query(`UPDATE ${def.table} SET status = $2, updated_at = now() WHERE id = $1`, [req.entity_id, decision === 'reject' ? 'rejected' : 'draft']);
    }
    await tx.query(`UPDATE approval_requests SET status = $2, decided_by = $3, reason = $4, decided_at = now() WHERE id = $1`, [requestId, newRequestStatus, actor.userId, reason?.trim() ?? null]);
    await audit(tx, { actorId: actor.userId, action: `approval_${newRequestStatus}`, entity: def.type, entityId: req.entity_id, meta: { requestId, action: req.action }, ip });
  });
}

export const MAKS_MASSAL = 200;

/** Pengajuan menunggu yang boleh disetujui pengguna ini (tanpa buatan sendiri, kecuali SA). Dipakai popup "Setujui semua" agar yang disetujui persis yang ditampilkan. */
export async function listApprovable(db: Db, actor: Actor, jenis?: EntityKey) {
  if (!actor.roles.some((r) => r === 'SA' || r === 'Admin')) throw forbidden();
  const rows = await db.query<Pick<RequestRow, 'id' | 'entity_type' | 'action' | 'summary' | 'requested_by'>>(
    `SELECT id, entity_type, action, summary, requested_by FROM approval_requests WHERE status = 'pending' AND ($1::text IS NULL OR entity_type = $1) ORDER BY created_at, id`, [jenis ?? null]);
  const boleh = rows.filter((r) => canDecide({ id: actor.userId, roles: actor.roles }, r.entity_type, r.requested_by ?? '').allowed);
  return { items: boleh.slice(0, MAKS_MASSAL).map(({ requested_by: _, ...r }) => r), total: boleh.length, dilewati: rows.length - boleh.length };
}

const URUTAN: EntityKey[] = ['level', 'guru', 'buku', 'jadwal'];
const alasanGagal = (e: unknown) => {
  if (e instanceof AppError) return e.message;
  if (e instanceof ZodError) return e.issues[0]?.message ?? 'Isian tidak valid.';
  if ((e as { code?: string })?.code === '23505') return 'Data sudah ada.';
  console.error(e);
  return 'Terjadi kesalahan pada server.';
};

/**
 * Menyetujui beberapa pengajuan. Tiap pengajuan punya transaksi sendiri, jadi satu yang gagal tidak membatalkan yang lain.
 * Pengajuan bisa saling bergantung (jadwal baru butuh gurunya disetujui dulu; guru nonaktif butuh jadwalnya nonaktif dulu),
 * maka yang gagal dicoba lagi selama putaran sebelumnya masih menyetujui sesuatu.
 */
export async function approveMany(db: Db, actor: Actor, ids: string[], ip?: string) {
  const rows = await db.query<Pick<RequestRow, 'id' | 'entity_type' | 'summary'>>('SELECT id, entity_type, summary FROM approval_requests WHERE id = ANY($1::uuid[]) ORDER BY created_at, id', [ids]);
  let sisa = rows.sort((a, b) => URUTAN.indexOf(a.entity_type) - URUTAN.indexOf(b.entity_type));
  let disetujui = 0;
  let gagal: { id: string; entity_type: EntityKey; summary: string; alasan: string }[] = [];
  while (sisa.length) {
    gagal = [];
    for (const r of sisa) {
      try { await decide(db, actor, r.id, 'approve', undefined, ip); disetujui++; }
      catch (e) { gagal.push({ ...r, alasan: alasanGagal(e) }); }
    }
    if (gagal.length === sisa.length) break;
    const ulang = new Set(gagal.map((g) => g.id));
    sisa = sisa.filter((r) => ulang.has(r.id));
  }
  return { disetujui, gagal };
}

export async function cancelRequest(db: Db, actor: Actor, requestId: string, ip?: string) {
  await db.transaction(async (tx) => {
    const req = await lockRequest(tx, requestId);
    if (req.requested_by !== actor.userId) throw forbidden('Hanya pembuat pengajuan yang bisa membatalkannya.');
    const def = ENTITIES[req.entity_type];
    if (req.action === 'create') await tx.query(`UPDATE ${def.table} SET status = 'draft', updated_at = now() WHERE id = $1`, [req.entity_id]);
    await tx.query(`UPDATE approval_requests SET status = 'cancelled', decided_at = now() WHERE id = $1`, [requestId]);
    await audit(tx, { actorId: actor.userId, action: 'approval_cancelled', entity: def.type, entityId: req.entity_id, meta: { requestId }, ip });
  });
}
