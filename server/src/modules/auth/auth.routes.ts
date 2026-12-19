import { Router, type RequestHandler } from 'express';
import type { Env } from '../../config/env';
import { createLoginController, createRegisterController, meController } from './auth.controller';

export interface AuthRouterOptions {
  config: Pick<Env, 'JWT_SECRET' | 'JWT_EXPIRES_IN' | 'BCRYPT_ROUNDS'>;
  authenticate: RequestHandler;
  authLimiter: RequestHandler;
}

export function createAuthRouter(options: AuthRouterOptions): Router {
  const router = Router();

  router.post('/register', options.authLimiter, createRegisterController(options.config));
  router.post('/login', options.authLimiter, createLoginController(options.config));
  router.get('/me', options.authenticate, meController);

  return router;
}
