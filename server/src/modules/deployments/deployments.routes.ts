import { Router, type RequestHandler } from 'express';
import { requireRole } from '../../middleware/require-role';
import { getDeploymentController, listDeploymentsController } from './deployments.controller';

export function createDeploymentsRouter(authenticate: RequestHandler): Router {
  const router = Router();

  router.use(authenticate);
  router.get('/', requireRole('viewer'), listDeploymentsController);
  router.get('/:id', requireRole('viewer'), getDeploymentController);

  return router;
}
