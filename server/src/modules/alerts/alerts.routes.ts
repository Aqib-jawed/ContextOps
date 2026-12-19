import { Router, type RequestHandler } from 'express';
import { requireRole } from '../../middleware/require-role';
import {
  getAlertController,
  listAlertsController,
  resolveAlertController,
} from './alerts.controller';

export function createAlertsRouter(authenticate: RequestHandler): Router {
  const router = Router();

  router.use(authenticate);
  router.get('/', requireRole('viewer'), listAlertsController);
  router.get('/:id', requireRole('viewer'), getAlertController);
  router.post('/:id/resolve', requireRole('member'), resolveAlertController);

  return router;
}
