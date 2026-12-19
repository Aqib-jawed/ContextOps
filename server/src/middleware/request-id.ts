import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Logger } from 'pino';
import pinoHttp from 'pino-http';

const REQUEST_ID_HEADER = 'x-request-id';
const RESPONSE_REQUEST_ID_HEADER = 'X-Request-Id';
const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;

export function resolveRequestId(headerValue: string | string[] | undefined): string {
  const candidate = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (typeof candidate === 'string' && SAFE_REQUEST_ID_RE.test(candidate)) {
    return candidate;
  }
  return randomUUID();
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const requestId = resolveRequestId(req.headers[REQUEST_ID_HEADER]);
  res.locals.requestId = requestId;
  res.setHeader(RESPONSE_REQUEST_ID_HEADER, requestId);
  next();
}

export function createHttpLogger(logger: Logger): RequestHandler {
  return pinoHttp({
    logger,
    genReqId: (req, res) => {
      const locals = (res as Response).locals;
      if (typeof locals?.requestId === 'string') {
        return locals.requestId;
      }
      return resolveRequestId(req.headers[REQUEST_ID_HEADER]);
    },
    customAttributeKeys: {
      reqId: 'requestId',
    },
  });
}

export function getRequestId(res: Response): string {
  if (typeof res.locals.requestId === 'string') {
    return res.locals.requestId;
  }
  return 'unknown';
}
