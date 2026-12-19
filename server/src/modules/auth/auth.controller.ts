import type { Request, RequestHandler, Response } from 'express';
import type { Env } from '../../config/env';
import { AppError, ERROR_CODES } from '../../lib/errors';
import { loginSchema, registerSchema } from './auth.schemas';
import { loginUser, registerUser } from './auth.service';

type AuthConfig = Pick<Env, 'JWT_SECRET' | 'JWT_EXPIRES_IN' | 'BCRYPT_ROUNDS'>;

export function createRegisterController(config: AuthConfig): RequestHandler {
  return async (req: Request, res: Response): Promise<void> => {
    const input = registerSchema.parse(req.body);
    const result = await registerUser(input, config);
    res.status(201).json({ data: result });
  };
}

export function createLoginController(config: AuthConfig): RequestHandler {
  return async (req: Request, res: Response): Promise<void> => {
    const input = loginSchema.parse(req.body);
    const result = await loginUser(input, config);
    res.status(200).json({ data: result });
  };
}

export function meController(req: Request, res: Response): void {
  if (!req.user) {
    throw new AppError(ERROR_CODES.UNAUTHENTICATED, 401, 'Authentication required');
  }
  res.status(200).json({ data: req.user });
}
