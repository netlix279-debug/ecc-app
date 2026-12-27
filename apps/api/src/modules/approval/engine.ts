import { approverPerProgram, canCreateRequest, canDecide, can, isApprover, scopesOf, type Role, type Scope } from '@ecc/shared';
import { audit } from '../../core/audit';
import { alasanGagal, MAKS_MASSAL } from '../../core/massal';
import { likePattern, offsetOf, paged, type PageQuery } from '../../core/paging';
import type { Db } from '../../core/db';
import { AppError, conflict, forbidden, invalid } from '../../core/errors';
import type { AuthContext } from '../../core/rbac';
import { batas } from '../../core/scope';
import { ENTITIES, type Data, type EntityDef, type EntityKey } from './entities';

export type Actor = AuthContext;
const SEED_EXCLUDE = new Set(['id', 'status', 'created_by', 'created_at', 'user_id']);

const pick = (row: Data, cols: string[]): Data => Object.fromEntries(cols.map((c) => [c, row[c] ?? null]));

/** `boleh` = cakupan pelaku; data di luarnya dianggap tidak ada. Tanpa `boleh` tidak dibatasi (dipakai di dalam proses yang sudah memeriksa). */
export async function getEntity(db: Db, def: EntityDef, id: string, boleh?: { actor: Actor; scopes: readonly Scope[] }): Promise<Data> {
  const args: unknown[] = [id];
  const b = boleh ? batas(boleh.actor, boleh.scopes, args, def.batas) : null;
  const [row] = await db.query<Data>(`SELECT ${def.select} FROM ${def.table} t WHERE t.id = $1 ${b ? `AND ${b}` : ''}`, args);
  if (!row) throw new AppError(404, 'NOT_FOUND', `${def.label} tidak ditemukan.`);
  return row;
}
/** Data yang boleh dilihat pelaku. */
export const lihatEntity = (db: Db, def: EntityDef, actor: Actor, id: string) => getEntity(db, def, id, { actor, scopes: scopesOf(actor.roles, def.module, 'read') });
const tulisEntity = (db: Db, def: EntityDef, actor: Actor, id: string) => getEntity(db, def, id, { actor, scopes: scopesOf(actor.roles, def.module, 'update') });

const beda = (a: unknown, b: unknown) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);

/**
 * Pelaku yang hanya memegang sebagian program tidak boleh menaruh atau memindahkan data ke program lain.
 * Guru bisa mengajar di beberapa program, jadi yang diperiksa hanya program yang ditambah atau dilepas.
 */
function cekProgram(actor: Actor, def: EntityDef, sesudah: Data, sebelum?: Data) {
  const punya = new Set(actor.program_ids);
  const isian = def.type === 'guru' ? 'program_ids' : 'program_id';
  const kini = def.program(sesudah), lama = def.type === 'guru' && sebelum ? def.program(sebelum) : [];
  if (!sebelum && !kini.length) throw invalid('Pilih program.', isian);
  const berubah = [...kini.filter((x) => !lama.includes(x)), ...lama.filter((x) => !kini.includes(x))];
  if (berubah.some((x) => !punya.has(x)) || (def.type !== 'guru' && !kini.length)) throw invalid('Program ini di luar yang Anda pegang.', isian);
}
const terbatas = (actor: Actor, def: EntityDef) => !scopesOf(actor.roles, def.module, 'create').includes('all');

async function cekTulis(db: Db, def: EntityDef, actor: Actor, sesudah: Data, sebelum?: Data) {
  if (!terbatas(actor, def)) return;
  cekProgram(actor, def, sesudah, sebelum);
  if (def.type === 'jadwal' && beda(sesudah.guru_id, sebelum?.guru_id))
    await lihatEntity(db, ENTITIES.guru, actor, sesudah.guru_id as string).catch(() => { throw invalid('Guru ini tidak mengajar di program yang Anda pegang.', 'guru_id'); });
}

/** SA boleh membuat (override); peran lain harus lolos matriks DAN aturan approval. */
export function mayWrite(roles: readonly Role[], def: EntityDef): boolean {
  if (roles.includes('SA')) return true;
  return can(roles, def.module, 'create') !== null && canCreateRequest(roles, def.type);
}

const HARGA = ['harga_jual', 'harga_beli'];
const bolehHarga = (roles: readonly Role[]) => can(roles, 'harga_buku', 'update') !== null;
/** Data pribadi guru: siapa yang melihat apa. Selain ini hanya nama dan program. Guru selalu melihat miliknya sendiri lengkap. */
const LIHAT_GURU: Record<'alamat' | 'email' | 'hp', readonly Role[]> = {
  alamat: ['SA', 'Admin', 'HRKeuangan'],
  email: ['SA', 'Admin', 'HRKeuangan', 'Principal', 'KoorProgram', 'Staff'],
  hp: ['SA', 'Admin', 'HRKeuangan', 'Principal', 'KoorProgram', 'KoorLevel', 'FrontOffice', 'Staff'],
};
const guruTersembunyi = (roles: readonly Role[]) => (Object.keys(LIHAT_GURU) as (keyof typeof LIHAT_GURU)[]).filter((k) => !roles.some((r) => LIHAT_GURU[k].includes(r)));
/** Kolom buku dan guru yang tidak boleh dilihat pengguna ini. */
function tersembunyi(def: EntityDef, { roles, userId }: Pick<Actor, 'roles' | 'userId'>, row: Data): string[] {
  if (def.type === 'guru') return row.user_id === userId ? [] : guruTersembunyi(roles);
  if (def.type !== 'buku' || roles.includes('SA') || roles.includes('Admin')) return [];
  const penyetuju = isApprover(roles, 'buku');
  return [...(can(roles, 'harga_buku', 'read') ? [] : ['harga_jual']), ...(bolehHarga(roles) || penyetuju ? [] : ['harga_beli']), ...(mayWrite(roles, def) || penyetuju ? [] : ['hp_sales'])];
}
export function sanitize<T extends Data | null>(def: EntityDef, actor: Pick<Actor, 'roles' | 'userId'>, row: T): T {
  const hidden = row ? tersembunyi(def, actor, row) : [];
  return row && hidden.length ? Object.fromEntries(Object.entries(row).filter(([k]) => !hidden.includes(k))) as T : row;
}
/** Harga buku hanya diisi peran yang boleh mengubah harga; kiriman peran lain diabaikan. */
function buangHarga(def: EntityDef, roles: readonly Role[], input: unknown): unknown {
  if (def.type !== 'buku' || bolehHarga(roles) || !input || typeof input !== 'object') return input;
  return Object.fromEntries(Object.entries(input).filter(([k]) => !HARGA.includes(k)));
}

/** Daftar entitas dengan pencarian + paging. Peran yang tidak menulis atau menyetujui hanya melihat yang sudah disetujui. Barisnya dibatasi menurut cakupan peran. */
export async function listEntities(db: Db, def: EntityDef, actor: Actor, pq: PageQuery) {
  const seeAll = mayWrite(actor.roles, def) || isApprover(actor.roles, def.type);
  const where: string[] = [];
  const params: unknown[] = [];
  if (!seeAll) where.push(`t.status = 'approved'`);
  const b = batas(actor, scopesOf(actor.roles, def.module, 'read'), params, def.batas);
  if (b) where.push(b);
  if (pq.q) {
    params.push(likePattern(pq.q));
    // pencarian tidak boleh menebak email atau HP guru yang tidak ditampilkan
    where.push(`${def.type === 'guru' && guruTersembunyi(actor.roles).includes('email') ? 't.nama' : 't._s'} ILIKE $${params.length}`);
  }
  const from = `FROM (SELECT ${def.select}, created_at AS _c, (${def.search}) AS _s FROM ${def.table}${def.tampil ? ` WHERE ${def.tampil}` : ''}) t ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`;
  const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n ${from}`, params);
  const rows = await db.query<Data>(
    `SELECT t.*, EXISTS (SELECT 1 FROM approval_requests a WHERE a.entity_type = '${def.type}' AND a.entity_id = t.id AND a.status = 'pending') AS has_pending
       ${from} ORDER BY ${def.order ? `${def.order}, ` : ''}t._c, t.id LIMIT ${pq.pageSize} OFFSET ${offsetOf(pq)}`,
    params,
  );
  return paged(rows.map((r) => { const { _c, _s, ...rest } = r as Data; return sanitize(def, actor, rest); }), n!, pq);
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
  input = buangHarga(def, actor.roles, input);
  const data = def.schema.parse(input) as Data;
  const extra = (def.createExtra?.parse(input) ?? {}) as Data;
  def.wajib?.(data);
  if (def.type === 'buku' && bolehHarga(actor.roles)) for (const k of HARGA) if (data[k] == null) throw invalid('Wajib diisi', k);
  await cekTulis(db, def, actor, data);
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
  const e = await tulisEntity(db, def, actor, id);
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
  const e = await tulisEntity(db, def, actor, id);
  patch = buangHarga(def, actor.roles, patch) as Data;
  const merged = { ...pick(e, def.columns), ...patch };
  const data = def.schema.parse(merged) as Data;
  const changed = Object.fromEntries(def.columns.filter((c) => c in patch && beda(data[c], e[c])).map((c) => [c, data[c] ?? null]));
  if (!Object.keys(changed).length) throw new AppError(400, 'VALIDATION', 'Tidak ada perubahan.');
  if (def.type === 'buku' && e.status === 'approved' && 'stok' in changed) throw invalid('Stok diubah lewat tab Stock opname atau Pembelian.', 'stok');
  def.wajib?.(data);
  // harga yang belum diisi boleh dibiarkan kosong, tetapi harga yang sudah ada tidak boleh dikosongkan
  if (def.type === 'buku' && e.status === 'approved') for (const k of HARGA) if (k in changed && data[k] == null) throw invalid('Wajib diisi', k);
  await cekTulis(db, def, actor, data, e);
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
  const e = await tulisEntity(db, def, actor, id);
  // menonaktifkan guru yang juga mengajar di program lain memengaruhi koordinator lain
  if (def.type === 'guru' && terbatas(actor, def) && def.program(e).some((x) => !actor.program_ids.includes(x))) throw forbidden('Guru ini juga mengajar di program lain. Minta Admin atau SA mengubah statusnya.');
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

const TIPE_APPROVAL = Object.keys(ENTITIES) as EntityKey[];
const penyetujuData = (roles: readonly Role[]) => TIPE_APPROVAL.some((t) => isApprover(roles, t));
/** Perubahan stok saja, dari sebelum ada stock opname; kini stok tidak diajukan lewat sini lagi. Pekerjaan harian yang boleh disetujui Koordinator Program walau buatannya sendiri. */
const hanyaStok = (r: Pick<RequestRow, 'entity_type' | 'action' | 'payload_after'>) => r.entity_type === 'buku' && r.action === 'update' && Object.keys(r.payload_after ?? {}).every((k) => k === 'stok');

/** Pengajuan `a` untuk data di program yang dipegang, atau null bila penyetuju untuk semua program. */
function batasPengajuan(actor: Actor, args: unknown[]): string | null {
  if (!TIPE_APPROVAL.some((t) => approverPerProgram(actor.roles, t))) return null;
  return `(${TIPE_APPROVAL.map((t) => `(a.entity_type = '${t}' AND EXISTS (SELECT 1 FROM ${ENTITIES[t].table} t WHERE t.id = a.entity_id AND ${batas(actor, ['program'], args, ENTITIES[t].batas)}))`).join(' OR ')})`;
}

export async function listRequests(db: Db, actor: Actor, view: 'pending' | 'mine' | 'history', pq: PageQuery, jenis?: EntityKey) {
  if (view !== 'mine' && !penyetujuData(actor.roles)) throw forbidden();
  const params: unknown[] = [];
  const where: string[] = [];
  if (view === 'pending') where.push(`a.status = 'pending'`);
  else if (view === 'history') where.push(`a.status <> 'pending'`);
  else { params.push(actor.userId); where.push(`a.requested_by = $1`); }
  const b = view === 'mine' ? null : batasPengajuan(actor, params);
  if (b) where.push(b);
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
  const rujukan = await namaRujukan(db, items);
  return {
    ...paged(items.map((r) => ({ ...r, payload_before: sanitize(ENTITIES[r.entity_type], actor, r.payload_before), payload_after: sanitize(ENTITIES[r.entity_type], actor, r.payload_after),
      boleh: r.status === 'pending' && canDecide({ id: actor.userId, roles: actor.roles }, r.entity_type, r.requested_by ?? '', hanyaStok(r)).allowed })), n!, pq),
    rujukan, jumlah,
  };
}

const RUJUKAN = { program_id: ['programs', 'name'], program_ids: ['programs', 'name'], level_id: ['levels', 'nama'], guru_id: ['guru', 'nama'], ruang_id: ['ruang', 'kode'] } as const;
/** Nama untuk id di payload, termasuk data yang kini nonaktif: { guru_id: { '<id>': 'Pak Budi' } }. */
async function namaRujukan(db: Db, items: RequestRow[]) {
  const out: Record<string, Record<string, string>> = {};
  for (const [kolom, [tabel, nama]] of Object.entries(RUJUKAN)) {
    const ids = [...new Set(items.flatMap((i) => [i.payload_before?.[kolom], i.payload_after?.[kolom]]).flat().filter((v) => v != null).map(String))];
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

/** Buku yang diinput Staff belum punya harga. Penyetuju mengisinya, karena tanpa harga buku tidak bisa ditagihkan. */
async function lengkapiHarga(tx: Db, actor: Actor, entity: Data, harga?: { harga_jual?: number; harga_beli?: number }) {
  for (const k of HARGA as ('harga_jual' | 'harga_beli')[]) {
    if (entity[k] == null && harga?.[k] !== undefined && bolehHarga(actor.roles)) {
      await tx.query(`UPDATE buku SET ${k} = $2 WHERE id = $1`, [entity.id, harga[k]]);
      entity[k] = harga[k];
    }
    if (entity[k] == null) throw invalid(`${k === 'harga_jual' ? 'Harga jual' : 'Harga beli'} belum diisi. Buka pengajuannya dan isi harganya sebelum menyetujui.`, k);
  }
}

export async function decide(
  db: Db, actor: Actor, requestId: string,
  decision: 'approve' | 'reject' | 'revise', reason: string | undefined, ip?: string, harga?: { harga_jual?: number; harga_beli?: number },
) {
  if (decision !== 'approve' && !reason?.trim()) throw new AppError(400, 'VALIDATION', 'Alasan wajib diisi untuk penolakan atau permintaan revisi.');
  await db.transaction(async (tx) => {
    const req = await lockRequest(tx, requestId);
    const def = ENTITIES[req.entity_type];
    const perProgram = approverPerProgram(actor.roles, def.type);
    const entity = await getEntity(tx, def, req.entity_id, perProgram ? { actor, scopes: ['program'] } : undefined);
    const check = canDecide({ id: actor.userId, roles: actor.roles }, def.type, req.requested_by ?? '', hanyaStok(req));
    if (!check.allowed)
      throw forbidden(check.reason === 'SELF_APPROVAL' ? 'Anda tidak boleh menyetujui pengajuan buatan sendiri.' : 'Peran Anda tidak berwenang memutuskan pengajuan ini.');
    if (perProgram && decision === 'approve' && req.action === 'update') cekProgram(actor, def, { ...entity, ...req.payload_after }, entity);
    let newRequestStatus: 'approved' | 'rejected' | 'needs_revision' = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'needs_revision';

    if (decision === 'approve') {
      if (def.type === 'buku' && req.action !== 'update') await lengkapiHarga(tx, actor, entity, harga);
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
        await def.onApproveUpdate?.(tx, req.entity_id, cols, actor.roles);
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

/** Pengajuan menunggu yang boleh disetujui pengguna ini (tanpa buatan sendiri, kecuali SA). Dipakai popup "Setujui semua" agar yang disetujui persis yang ditampilkan. */
export async function listApprovable(db: Db, actor: Actor, jenis?: EntityKey) {
  if (!penyetujuData(actor.roles)) throw forbidden();
  const args: unknown[] = [jenis ?? null];
  const b = batasPengajuan(actor, args);
  const rows = await db.query<Pick<RequestRow, 'id' | 'entity_type' | 'action' | 'summary' | 'requested_by' | 'payload_after'>>(
    `SELECT a.id, a.entity_type, a.action, a.summary, a.requested_by, a.payload_after FROM approval_requests a WHERE a.status = 'pending' AND ($1::text IS NULL OR a.entity_type = $1) ${b ? `AND ${b}` : ''} ORDER BY a.created_at, a.id`, args);
  const boleh = rows.filter((r) => canDecide({ id: actor.userId, roles: actor.roles }, r.entity_type, r.requested_by ?? '', hanyaStok(r)).allowed);
  return { items: boleh.slice(0, MAKS_MASSAL).map(({ requested_by: _, payload_after: _p, ...r }) => r), total: boleh.length, dilewati: rows.length - boleh.length };
}

const URUTAN: EntityKey[] = ['level', 'guru', 'buku', 'jadwal'];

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
