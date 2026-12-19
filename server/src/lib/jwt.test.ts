import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { signAccessToken, verifyAccessToken } from './jwt';

const SECRET = 'unit-test-secret-that-is-at-least-32-chars-long';

describe('jwt helpers', () => {
  it('signs and verifies a valid HS256 access token', () => {
    const token = signAccessToken({ sub: 'user-123', role: 'member' }, SECRET, '1h');
    expect(verifyAccessToken(token, SECRET)).toEqual({ sub: 'user-123', role: 'member' });
  });

  it('rejects tokens signed with a different secret or malformed string', () => {
    const token = signAccessToken({ sub: 'user-123', role: 'viewer' }, SECRET, '1h');
    expect(verifyAccessToken(token, 'another-secret-that-is-at-least-32-chars-long')).toBeNull();
    expect(verifyAccessToken('not-a-jwt', SECRET)).toBeNull();
  });

  it('rejects tokens with missing sub, invalid role, or non-object payload', () => {
    const missingSub = jwt.sign({ role: 'admin' }, SECRET, { algorithm: 'HS256' });
    const badRole = jwt.sign({ sub: 'u-1', role: 'superadmin' }, SECRET, { algorithm: 'HS256' });
    const stringPayload = jwt.sign('plain-string-payload', SECRET, { algorithm: 'HS256' });

    expect(verifyAccessToken(missingSub, SECRET)).toBeNull();
    expect(verifyAccessToken(badRole, SECRET)).toBeNull();
    expect(verifyAccessToken(stringPayload, SECRET)).toBeNull();
  });
});
