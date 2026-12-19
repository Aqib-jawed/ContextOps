import type { Server } from 'node:http';
import { createApp } from './app';
import { connectDb, disconnectDb } from './config/db';
import { env } from './config/env';
import { startScheduler, stopScheduler } from './jobs/scheduler';
import { createLogger } from './lib/logger';

const SHUTDOWN_TIMEOUT_MS = 10_000;
const logger = createLogger({ level: env.LOG_LEVEL, nodeEnv: env.NODE_ENV });

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
}

function registerShutdownHandlers(server: Server): void {
  let shuttingDown = false;

  const shutdown = (signal: string): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info({ signal }, 'Graceful shutdown started');

    const forceTimer = setTimeout(() => {
      logger.error('Shutdown timed out; forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    void (async () => {
      try {
        stopScheduler(logger);
        await closeServer(server);
        await disconnectDb();
        logger.info('Graceful shutdown completed');
        process.exit(0);
      } catch (err) {
        logger.error({ err }, 'Error during graceful shutdown');
        process.exit(1);
      }
    })();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

async function start(): Promise<void> {
  await connectDb(env.MONGODB_URI);
  logger.info('Connected to MongoDB');

  const app = createApp({ config: env, logger });
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'ContextOps server listening');
  });

  // Guard against slowloris and hanging sockets in production.
  server.requestTimeout = 30_000;
  server.headersTimeout = 35_000;
  server.keepAliveTimeout = 5_000;

  startScheduler({
    tickSeconds: env.ESCALATION_TICK_SECONDS,
    enabled: env.SCHEDULER_ENABLED,
    logger,
  });

  registerShutdownHandlers(server);
}

void start().catch((err: unknown) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
