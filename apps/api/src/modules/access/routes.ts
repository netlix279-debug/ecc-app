import { APPROVAL_RULES, MATRIX, ROLES, type Role } from '@ecc/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { authenticate } from '../../core/authenticate';
import type { Db } from '../../core/db';
import { h } from '../../core/http';
import { pageQuery } from '../../core/paging';
import { authorize } from '../../core/rbac';
import { createUser, deleteUser, listUsers, setRoles, updateUser } from './service';

const roleCodes = ROLES.filter((r) => r !== 'Publik') as [Role, ...Role[]];
const rolesSchema = z.array(z.enum(roleCodes)).min(1).max(roleCodes.length);
const idSchema = z.string().uuid();

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().email().max(200),
  password: z.string().min(8).max(72),
  roles: rolesSchema,
});
const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    status: z.enum(['active', 'inactive']).optional(),
    password: z.string().min(8).max(72).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Minimal satu field harus diisi.');

export function accessRoutes(db: Db) {
  const r = Router();
  r.use(authenticate(db));
  const actor = (req: Request) => req.auth!;

  r.get('/matrix', authorize('access', 'read'), (_req, res) => {
    res.json({ roles: ROLES, matrix: MATRIX, approvalRules: APPROVAL_RULES });
  });
  r.get('/users', authorize('access', 'read'), h(async (req, res) => {
    res.json(await listUsers(db, pageQuery.parse(req.query)));
  }));
  r.post('/users', authorize('access', 'create'), h(async (req, res) => {
    const id = await createUser(db, actor(req), createSchema.parse(req.body), req.ip);
    res.status(201).json({ id });
  }));
  r.patch('/users/:id', authorize('access', 'update'), h(async (req, res) => {
    await updateUser(db, actor(req), idSchema.parse(req.params.id), patchSchema.parse(req.body), req.ip);
    res.status(204).end();
  }));
  r.put('/users/:id/roles', authorize('access', 'create'), h(async (req, res) => {
    const { roles } = z.object({ roles: rolesSchema }).parse(req.body);
    await setRoles(db, actor(req), idSchema.parse(req.params.id), roles, req.ip);
    res.status(204).end();
  }));
  r.delete('/users/:id', authorize('access', 'delete'), h(async (req, res) => {
    await deleteUser(db, actor(req), idSchema.parse(req.params.id), req.ip);
    res.status(204).end();
  }));
  return r;
}
