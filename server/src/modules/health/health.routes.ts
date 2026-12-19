import { Router } from 'express';
import { isDbReady } from '../../config/db';
import { AppError, ERROR_CODES } from '../../lib/errors';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.status(200).json({ data: { status: 'ok' } });
});

healthRouter.get('/ready', (_req, res) => {
  if (!isDbReady()) {
    throw new AppError(ERROR_CODES.INTERNAL, 503, 'Database is not ready');
  }
  res.status(200).json({ data: { status: 'ok', db: 'connected' } });
});
