import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError, ERROR_CODES } from '../lib/errors';
import { hasRequiredRole, type Role } from '../lib/roles';

export function requireRole(minRole: Role): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      throw new AppError(ERROR_CODES.UNAUTHENTICATED, 401, 'Authentication required');
    }
    if (!hasRequiredRole(req.user.role, minRole)) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 403, 'Insufficient permissions');
    }
    next();
  };
}
