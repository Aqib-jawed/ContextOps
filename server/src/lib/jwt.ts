// HS256 JWT signing and verification helpers for access tokens.
// Pure module with no Express or Mongoose dependencies.

import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';
import { ROLES, type Role } from './roles';

export interface AccessTokenPayload {
  sub: string;
  role: Role;
}

const JWT_ALGORITHM = 'HS256' as const;

function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function signAccessToken(
  payload: AccessTokenPayload,
  secret: string,
  expiresIn: SignOptions['expiresIn'],
): string {
  return jwt.sign({ sub: payload.sub, role: payload.role }, secret, {
    algorithm: JWT_ALGORITHM,
    expiresIn,
  });
}

export function verifyAccessToken(token: string, secret: string): AccessTokenPayload | null {
  try {
    const decoded = jwt.verify(token, secret, {
      algorithms: [JWT_ALGORITHM],
    });
    if (typeof decoded !== 'object' || decoded === null) {
      return null;
    }
    const payload = decoded as JwtPayload;
    if (typeof payload.sub !== 'string' || !isRole(payload.role)) {
      return null;
    }
    return { sub: payload.sub, role: payload.role };
  } catch {
    return null;
  }
}
