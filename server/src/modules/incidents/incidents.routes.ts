import { Router, type RequestHandler } from 'express';
import type { CorrelationParams } from '../../lib/correlation';
import { requireRole } from '../../middleware/require-role';
import {
  ackIncidentController,
  addIncidentUpdateController,
  assignIncidentController,
  createRecomputeSuspectsController,
  getIncidentController,
  listIncidentsController,
  resolveIncidentController,
} from './incidents.controller';

export interface IncidentsRouterOptions {
  authenticate: RequestHandler;
  correlationParams?: Partial<CorrelationParams>;
}

export function createIncidentsRouter(options: IncidentsRouterOptions): Router {
  const router = Router();

  router.use(options.authenticate);
  router.get('/', requireRole('viewer'), listIncidentsController);
  router.get('/:idOrNumber', requireRole('viewer'), getIncidentController);

  router.post('/:id/ack', requireRole('member'), ackIncidentController);
  router.post('/:id/resolve', requireRole('member'), resolveIncidentController);
  router.post('/:id/updates', requireRole('member'), addIncidentUpdateController);
  router.patch('/:id/assignee', requireRole('member'), assignIncidentController);
  router.post(
    '/:id/suspects/recompute',
    requireRole('member'),
    createRecomputeSuspectsController(options.correlationParams ?? {}),
  );

  return router;
}
