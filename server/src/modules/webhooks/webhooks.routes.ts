import express, { Router, type RequestHandler } from 'express';
import type { Severity } from '../../lib/severity';
import { JSON_BODY_LIMIT } from '../../middleware/security';
import { createVerifyWebhook } from '../../middleware/verify-webhook';
import { createAlertWebhookController } from '../alerts/alerts.controller';
import { deploymentWebhookController } from '../deployments/deployments.controller';

export interface WebhooksRouterOptions {
  encryptionKey: string;
  toleranceSeconds: number;
  incidentMinSeverity: Severity;
  webhookLimiter: RequestHandler;
  getNowSeconds?: () => number;
}

export function createWebhooksRouter(options: WebhooksRouterOptions): Router {
  const router = Router();
  const rawJson = express.raw({ type: 'application/json', limit: JSON_BODY_LIMIT });
  const verifyWebhook = createVerifyWebhook({
    encryptionKey: options.encryptionKey,
    toleranceSeconds: options.toleranceSeconds,
    getNowSeconds: options.getNowSeconds,
  });

  router.use(options.webhookLimiter);
  router.post('/:slug/deployments', rawJson, verifyWebhook, deploymentWebhookController);
  router.post(
    '/:slug/alerts',
    rawJson,
    verifyWebhook,
    createAlertWebhookController(options.incidentMinSeverity),
  );

  return router;
}
