import type { Request, Response } from 'express';
import { listUsersQuerySchema, updateUserRoleSchema, userIdParamsSchema } from './users.schemas';
import { listUsers, updateUserRole } from './users.service';

export async function listUsersController(req: Request, res: Response): Promise<void> {
  const query = listUsersQuerySchema.parse(req.query);
  const result = await listUsers(query);
  res.status(200).json({
    data: result.items,
    meta: { nextCursor: result.nextCursor },
  });
}

export async function updateUserRoleController(req: Request, res: Response): Promise<void> {
  const { id } = userIdParamsSchema.parse(req.params);
  const { role } = updateUserRoleSchema.parse(req.body);
  const user = await updateUserRole(id, role);
  res.status(200).json({ data: user });
}
