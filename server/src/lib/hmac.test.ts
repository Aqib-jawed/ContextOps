import { describe, expect, it } from 'vitest';
import { signPayload, verifySignature } from './hmac';

const SECRET = 'whsec_test_secret_123456';
const TIMESTAMP = '1700000000';
const RAW_BODY = Buffer.from('{"eventId":"evt-1","version":"1.0.0"}', 'utf8');

describe('hmac helpers', () => {
  it('accepts a valid v1 HMAC-SHA256 signature', () => {
    const sig = signPayload(SECRET, TIMESTAMP, RAW_BODY);

    expect(verifySignature(SECRET, TIMESTAMP, RAW_BODY, `v1=${sig}`)).toBe(true);
  });

  it('rejects a tampered raw body', () => {
    const sig = signPayload(SECRET, TIMESTAMP, RAW_BODY);
    const tampered = Buffer.from('{"eventId":"evt-1","version":"1.0.1"}', 'utf8');

    expect(verifySignature(SECRET, TIMESTAMP, tampered, `v1=${sig}`)).toBe(false);
  });

  it('rejects a signature computed with the wrong secret', () => {
    const sig = signPayload('whsec_wrong_secret', TIMESTAMP, RAW_BODY);

    expect(verifySignature(SECRET, TIMESTAMP, RAW_BODY, `v1=${sig}`)).toBe(false);
  });

  it('rejects malformed headers, wrong lengths, and empty values without throwing', () => {
    const sig = signPayload(SECRET, TIMESTAMP, RAW_BODY);

    expect(verifySignature(SECRET, TIMESTAMP, RAW_BODY, undefined)).toBe(false);
    expect(verifySignature(SECRET, TIMESTAMP, RAW_BODY, '')).toBe(false);
    expect(verifySignature(SECRET, TIMESTAMP, RAW_BODY, sig)).toBe(false);
    expect(verifySignature(SECRET, TIMESTAMP, RAW_BODY, 'v2=' + sig)).toBe(false);
    expect(verifySignature(SECRET, TIMESTAMP, RAW_BODY, 'v1=short')).toBe(false);
    expect(verifySignature(SECRET, TIMESTAMP, RAW_BODY, `v1=${sig}00`)).toBe(false);
    expect(verifySignature(SECRET, TIMESTAMP, RAW_BODY, 'v1=' + 'z'.repeat(64))).toBe(false);
    expect(verifySignature('', TIMESTAMP, RAW_BODY, `v1=${sig}`)).toBe(false);
    expect(verifySignature(SECRET, '', RAW_BODY, `v1=${sig}`)).toBe(false);
  });

  it('rejects headers containing multiple signatures', () => {
    const sig = signPayload(SECRET, TIMESTAMP, RAW_BODY);

    expect(verifySignature(SECRET, TIMESTAMP, RAW_BODY, `v1=${sig},v1=${sig}`)).toBe(false);
    expect(verifySignature(SECRET, TIMESTAMP, RAW_BODY, `v1=${sig}, v1=${sig}`)).toBe(false);
  });
});
