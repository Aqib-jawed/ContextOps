import express, { type Express } from 'express';
import type { Logger } from 'pino';
import { env, type Env } from './config/env';
import { createLogger } from './lib/logger';
import { createErrorHandler } from './middleware/error-handler';
import { notFoundHandler } from './middleware/not-found';
import { createHttpLogger, requestIdMiddleware } from './middleware/request-id';
import { createSecurityMiddleware } from './middleware/security';
import { healthRouter } from './modules/health/health.routes';

export interface CreateAppOptions {
  config?: Env;
  logger?: Logger;
  configureRoutes?: (app: Express) => void;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const config = options.config ?? env;
  const logger =
    options.logger ?? createLogger({ level: config.LOG_LEVEL, nodeEnv: config.NODE_ENV });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);

  app.use(requestIdMiddleware);
  app.use(createHttpLogger(logger));
  app.use(createSecurityMiddleware(config.CORS_ORIGINS));

  app.use('/api/v1', healthRouter);

  if (options.configureRoutes) {
    options.configureRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
