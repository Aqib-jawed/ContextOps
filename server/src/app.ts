import express, { type Express } from 'express';
import type { Logger } from 'pino';
import { env, type Env } from './config/env';
import { createLogger } from './lib/logger';
import { createAuthenticate } from './middleware/authenticate';
import { createErrorHandler } from './middleware/error-handler';
import { notFoundHandler } from './middleware/not-found';
import { createRateLimiters } from './middleware/rate-limit';
import { createHttpLogger, requestIdMiddleware } from './middleware/request-id';
import { createJsonParser, createSecurityMiddleware } from './middleware/security';
import { createAlertsRouter } from './modules/alerts/alerts.routes';
import { createAuthRouter } from './modules/auth/auth.routes';
import { createDemoRouter } from './modules/demo/demo.routes';
import { createDeploymentsRouter } from './modules/deployments/deployments.routes';
import { createDocsRouter } from './modules/docs/docs.routes';
import { healthRouter } from './modules/health/health.routes';
import { createIncidentsRouter } from './modules/incidents/incidents.routes';
import { createDashboardRouter } from './modules/insights/insights.routes';
import { createEcosystemRouter, createPublicRouter } from './modules/public/public.routes';
import { createGraphRouter, createServicesRouter } from './modules/services/services.routes';
import { createUsersRouter } from './modules/users/users.routes';
import { createWebhooksRouter } from './modules/webhooks/webhooks.routes';

export interface CreateAppOptions {
  config?: Env;
  logger?: Logger;
  configureRoutes?: (app: Express) => void;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const config = options.config ?? env;
  const logger =
    options.logger ?? createLogger({ level: config.LOG_LEVEL, nodeEnv: config.NODE_ENV });

  const { globalLimiter, authLimiter, webhookLimiter, demoLimiter } = createRateLimiters(
    config.RATE_LIMIT_ENABLED,
  );
  const authenticate = createAuthenticate(config.JWT_SECRET);
  const correlationParams = {
    lookbackMinutes: config.CORRELATION_LOOKBACK_MINUTES,
    tauMinutes: config.CORRELATION_TAU_MINUTES,
  };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);

  app.use(requestIdMiddleware);
  app.use(createHttpLogger(logger));
  app.use(createSecurityMiddleware(config.CORS_ORIGINS));
  app.use(globalLimiter);

  // Mount webhooks BEFORE global express.json() so HMAC runs on the exact raw bytes.
  app.use(
    '/api/v1/webhooks',
    createWebhooksRouter({
      encryptionKey: config.SECRETS_ENCRYPTION_KEY,
      toleranceSeconds: config.WEBHOOK_TOLERANCE_SECONDS,
      incidentMinSeverity: config.INCIDENT_MIN_SEVERITY,
      correlationParams,
      logger,
      webhookLimiter,
    }),
  );

  app.use(createJsonParser());

  app.use('/api/v1', healthRouter);
  app.use('/api/v1', createDocsRouter());
  app.use('/api/v1/auth', createAuthRouter({ config, authenticate, authLimiter }));
  app.use('/api/v1/users', createUsersRouter(authenticate));
  app.use(
    '/api/v1/services',
    createServicesRouter({ authenticate, encryptionKey: config.SECRETS_ENCRYPTION_KEY }),
  );
  app.use('/api/v1/graph', createGraphRouter(authenticate));
  app.use('/api/v1/deployments', createDeploymentsRouter(authenticate));
  app.use('/api/v1/alerts', createAlertsRouter(authenticate));
  app.use('/api/v1/incidents', createIncidentsRouter({ authenticate, correlationParams }));
  app.use('/api/v1/dashboard', createDashboardRouter(authenticate));
  app.use('/api/v1/public', createPublicRouter());
  app.use('/api/v1/ecosystem', createEcosystemRouter());

  if (config.DEMO_MODE) {
    app.use(
      '/api/v1/demo',
      createDemoRouter({
        authenticate,
        demoLimiter,
        minSeverity: config.INCIDENT_MIN_SEVERITY,
        correlationParams,
        logger,
        config,
      }),
    );
  }

  if (options.configureRoutes) {
    options.configureRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
