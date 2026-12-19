import express, { type Express } from 'express';
import type { Logger } from 'pino';
import { env, type Env } from './config/env';
import { createLogger } from './lib/logger';
import { createAuthenticate } from './middleware/authenticate';
import { createErrorHandler } from './middleware/error-handler';
import { notFoundHandler } from './middleware/not-found';
import { createRateLimiters } from './middleware/rate-limit';
import { createHttpLogger, requestIdMiddleware } from './middleware/request-id';
import { createSecurityMiddleware } from './middleware/security';
import { createAuthRouter } from './modules/auth/auth.routes';
import { healthRouter } from './modules/health/health.routes';
import { createGraphRouter, createServicesRouter } from './modules/services/services.routes';
import { createUsersRouter } from './modules/users/users.routes';

export interface CreateAppOptions {
  config?: Env;
  logger?: Logger;
  configureRoutes?: (app: Express) => void;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const config = options.config ?? env;
  const logger =
    options.logger ?? createLogger({ level: config.LOG_LEVEL, nodeEnv: config.NODE_ENV });

  const { globalLimiter, authLimiter } = createRateLimiters(config.RATE_LIMIT_ENABLED);
  const authenticate = createAuthenticate(config.JWT_SECRET);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);

  app.use(requestIdMiddleware);
  app.use(createHttpLogger(logger));
  app.use(createSecurityMiddleware(config.CORS_ORIGINS));
  app.use(globalLimiter);

  app.use('/api/v1', healthRouter);
  app.use('/api/v1/auth', createAuthRouter({ config, authenticate, authLimiter }));
  app.use('/api/v1/users', createUsersRouter(authenticate));
  app.use(
    '/api/v1/services',
    createServicesRouter({ authenticate, encryptionKey: config.SECRETS_ENCRYPTION_KEY }),
  );
  app.use('/api/v1/graph', createGraphRouter(authenticate));

  if (options.configureRoutes) {
    options.configureRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
