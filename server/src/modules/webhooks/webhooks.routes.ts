import express, { Router, type RequestHandler } from 'express';
import { JSON_BODY_LIMIT } from '../../middleware/security';
import { createVerifyWebhook } from '../../middleware/verify-webhook';
import { deploymentWebhookController } from '../deployments/deployments.controller';

export interface WebhooksRouterOptions {
  encryptionKey: string;
  toleranceSeconds: number;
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

  return router;
}
