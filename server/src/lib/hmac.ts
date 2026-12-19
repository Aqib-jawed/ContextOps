// HMAC-SHA256 signing and constant-time verification for webhook payloads.
// Pure module with no Express or Mongoose dependencies.

import { createHmac, timingSafeEqual } from 'node:crypto';

const SIGNATURE_PREFIX = 'v1=';
const HEX_64_RE = /^[0-9a-f]{64}$/i;

export function signPayload(
  secret: string,
  timestamp: string | number,
  rawBody: Buffer | string,
): string {
  const hmac = createHmac('sha256', secret);
  hmac.update(`${timestamp}.`, 'utf8');
  hmac.update(rawBody);
  return hmac.digest('hex');
}

export function verifySignature(
  secret: string,
  timestamp: string | number,
  rawBody: Buffer | string,
  headerValue: string | undefined,
): boolean {
  if (!secret || typeof headerValue !== 'string') {
    return false;
  }

  const tsString = String(timestamp);
  if (tsString.length === 0 || !headerValue.startsWith(SIGNATURE_PREFIX)) {
    return false;
  }

  // Strictly accept a single v1=<64-hex> signature (reject commas / multiple signatures).
  const providedHex = headerValue.slice(SIGNATURE_PREFIX.length);
  if (!HEX_64_RE.test(providedHex)) {
    return false;
  }

  const expectedHex = signPayload(secret, tsString, rawBody);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(providedHex, 'hex');

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, providedBuf);
}
