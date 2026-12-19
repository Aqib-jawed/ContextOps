import { z } from 'zod';
import { paginationQuerySchema } from '../../lib/pagination';
import { ROLES } from '../../lib/roles';

export const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

export const listUsersQuerySchema = paginationQuerySchema;

export const userIdParamsSchema = z
  .object({
    id: z.string().regex(OBJECT_ID_RE, 'must be a valid user id'),
  })
  .strict();

export const updateUserRoleSchema = z
  .object({
    role: z.enum(ROLES),
  })
  .strict();
