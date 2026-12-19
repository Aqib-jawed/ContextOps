import { Router, type RequestHandler } from 'express';
import { requireRole } from '../../middleware/require-role';
import { dashboardSummaryController } from './insights.controller';

export function createDashboardRouter(authenticate: RequestHandler): Router {
  const router = Router();
  router.get('/summary', authenticate, requireRole('viewer'), dashboardSummaryController);
  return router;
}
