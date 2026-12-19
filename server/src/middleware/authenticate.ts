import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError, ERROR_CODES } from '../lib/errors';
import { verifyAccessToken } from '../lib/jwt';
import { findUserById } from '../modules/users/users.service';

const BEARER_PREFIX = 'Bearer ';

function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue || !headerValue.startsWith(BEARER_PREFIX)) {
    return null;
  }
  const token = headerValue.slice(BEARER_PREFIX.length).trim();
  if (token.length === 0 || token.includes(' ')) {
    return null;
  }
  return token;
}

export function createAuthenticate(jwtSecret: string): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      throw new AppError(ERROR_CODES.UNAUTHENTICATED, 401, 'Authentication required');
    }

    const payload = verifyAccessToken(token, jwtSecret);
    if (!payload) {
      throw new AppError(ERROR_CODES.UNAUTHENTICATED, 401, 'Invalid or expired token');
    }

    // Load the user on every request so role changes and deletions take effect immediately.
    const user = await findUserById(payload.sub);
    if (!user) {
      throw new AppError(ERROR_CODES.UNAUTHENTICATED, 401, 'Invalid or expired token');
    }

    req.user = user;
    next();
  };
}
