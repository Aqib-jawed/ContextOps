import { Router, type RequestHandler } from 'express';
import { requireRole } from '../../middleware/require-role';
import {
  createRotateSecretController,
  createServiceController,
  deleteServiceController,
  getGraphController,
  getServiceController,
  getServiceImpactController,
  getServiceTimelineController,
  listServicesController,
  updateEscalationPolicyController,
  updateServiceController,
} from './services.controller';

export interface ServicesRouterOptions {
  authenticate: RequestHandler;
  encryptionKey: string;
}

export function createServicesRouter(options: ServicesRouterOptions): Router {
  const router = Router();

  router.use(options.authenticate);

  router.get('/', requireRole('viewer'), listServicesController);
  router.get('/:id/timeline', requireRole('viewer'), getServiceTimelineController);
  router.get('/:id/impact', requireRole('viewer'), getServiceImpactController);
  router.get('/:idOrSlug', requireRole('viewer'), getServiceController);

  router.post('/', requireRole('admin'), createServiceController(options.encryptionKey));
  router.patch('/:id', requireRole('admin'), updateServiceController);
  router.delete('/:id', requireRole('admin'), deleteServiceController);
  router.post(
    '/:id/rotate-secret',
    requireRole('admin'),
    createRotateSecretController(options.encryptionKey),
  );
  router.put('/:id/escalation-policy', requireRole('admin'), updateEscalationPolicyController);

  return router;
}

export function createGraphRouter(authenticate: RequestHandler): Router {
  const router = Router();

  router.get('/', authenticate, requireRole('viewer'), getGraphController);

  return router;
}
