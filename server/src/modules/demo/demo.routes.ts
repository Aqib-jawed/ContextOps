import { Router, type RequestHandler } from 'express';
import { requireRole } from '../../middleware/require-role';
import { createDemoControllers } from './demo.controller';
import type { DemoRuntimeOptions } from './demo.service';

export interface DemoRouterOptions extends DemoRuntimeOptions {
  authenticate: RequestHandler;
  demoLimiter: RequestHandler;
}

export function createDemoRouter(options: DemoRouterOptions): Router {
  const router = Router();
  const controllers = createDemoControllers(options);

  router.use(options.authenticate);
  router.use(options.demoLimiter);

  router.post('/scenarios/bad-deploy', requireRole('member'), controllers.badDeploy);
  router.post('/scenarios/alert-storm', requireRole('member'), controllers.alertStorm);
  router.post('/scenarios/full-cascade', requireRole('member'), controllers.fullCascade);
  router.post('/scenarios/resolve-all', requireRole('member'), controllers.resolveAll);
  router.post('/reset', requireRole('admin'), controllers.reset);

  return router;
}
