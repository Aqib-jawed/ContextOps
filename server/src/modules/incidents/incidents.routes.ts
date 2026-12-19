import { Router, type RequestHandler } from 'express';
import { requireRole } from '../../middleware/require-role';
import {
  ackIncidentController,
  addIncidentUpdateController,
  assignIncidentController,
  getIncidentController,
  listIncidentsController,
  resolveIncidentController,
} from './incidents.controller';

export function createIncidentsRouter(authenticate: RequestHandler): Router {
  const router = Router();

  router.use(authenticate);
  router.get('/', requireRole('viewer'), listIncidentsController);
  router.get('/:idOrNumber', requireRole('viewer'), getIncidentController);

  router.post('/:id/ack', requireRole('member'), ackIncidentController);
  router.post('/:id/resolve', requireRole('member'), resolveIncidentController);
  router.post('/:id/updates', requireRole('member'), addIncidentUpdateController);
  router.patch('/:id/assignee', requireRole('member'), assignIncidentController);

  return router;
}
