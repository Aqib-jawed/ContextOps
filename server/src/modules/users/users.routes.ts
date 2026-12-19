import { Router, type RequestHandler } from 'express';
import { requireRole } from '../../middleware/require-role';
import { listUsersController, updateUserRoleController } from './users.controller';

export function createUsersRouter(authenticate: RequestHandler): Router {
  const router = Router();

  router.use(authenticate, requireRole('admin'));
  router.get('/', listUsersController);
  router.patch('/:id/role', updateUserRoleController);

  return router;
}
