import type { Role } from '../lib/roles';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VerifiedWebhookContext {
  serviceId: string;
  slug: string;
  rawBody: Buffer;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      webhook?: VerifiedWebhookContext;
    }
  }
}

export {};
