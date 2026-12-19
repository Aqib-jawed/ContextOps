import { Router } from 'express';
import { ecosystemController, publicStatusController } from './public.controller';

export function createPublicRouter(): Router {
  const router = Router();
  router.get('/status', publicStatusController);
  return router;
}

export function createEcosystemRouter(): Router {
  const router = Router();
  router.get('/', ecosystemController);
  return router;
}
