import type { NextFunction, Request, Response } from 'express';
import { AppError, ERROR_CODES } from '../lib/errors';

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(ERROR_CODES.NOT_FOUND, 404, `Route not found: ${req.method} ${req.path}`));
}
