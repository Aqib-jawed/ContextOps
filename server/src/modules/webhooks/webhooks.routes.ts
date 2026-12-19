import express, { Router, type RequestHandler } from 'express';
import type { Logger } from 'pino';
import type { CorrelationParams } from '../../lib/correlation';
import type { Severity } from '../../lib/severity';
import { JSON_BODY_LIMIT } from '../../middleware/security';
import { createVerifyWebhook } from '../../middleware/verify-webhook';
import { createAlertWebhookController } from '../alerts/alerts.controller';
import { deploymentWebhookController } from '../deployments/deployments.controller';

export interface WebhooksRouterOptions {
  encryptionKey: string;
  toleranceSeconds: number;
  incidentMinSeverity: Severity;
  correlationParams?: Partial<CorrelationParams>;
  logger?: Logger;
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
    createAlertWebhookController({
      minSeverity: options.incidentMinSeverity,
      correlationParams: options.correlationParams,
      logger: options.logger,
    }),
  );

  return router;
}
