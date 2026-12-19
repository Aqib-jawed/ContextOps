import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { AppError, ERROR_CODES } from '../lib/errors';

const GLOBAL_WINDOW_MS = 60 * 1000;
const GLOBAL_MAX_REQUESTS = 300;
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_REQUESTS = 10;
const WEBHOOK_WINDOW_MS = 60 * 1000;
const WEBHOOK_MAX_REQUESTS = 120;
const DEMO_WINDOW_MS = 60 * 1000;
const DEMO_MAX_REQUESTS = 20;

const noopMiddleware: RequestHandler = (_req: Request, _res: Response, next: NextFunction) => {
  next();
};

function createLimiter(
  windowMs: number,
  limit: number,
  keyGenerator?: (req: Request) => string,
): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: (_req, _res, next) => {
      next(new AppError(ERROR_CODES.RATE_LIMITED, 429, 'Too many requests, please try again'));
    },
  });
}

export interface RateLimiters {
  globalLimiter: RequestHandler;
  authLimiter: RequestHandler;
  webhookLimiter: RequestHandler;
  demoLimiter: RequestHandler;
}

export function createRateLimiters(enabled: boolean): RateLimiters {
  if (!enabled) {
    return {
      globalLimiter: noopMiddleware,
      authLimiter: noopMiddleware,
      webhookLimiter: noopMiddleware,
      demoLimiter: noopMiddleware,
    };
  }

  return {
    globalLimiter: createLimiter(GLOBAL_WINDOW_MS, GLOBAL_MAX_REQUESTS),
    authLimiter: createLimiter(AUTH_WINDOW_MS, AUTH_MAX_REQUESTS),
    webhookLimiter: createLimiter(WEBHOOK_WINDOW_MS, WEBHOOK_MAX_REQUESTS),
    demoLimiter: createLimiter(
      DEMO_WINDOW_MS,
      DEMO_MAX_REQUESTS,
      (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? '127.0.0.1'),
    ),
  };
}
